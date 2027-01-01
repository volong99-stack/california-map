"""Authoritative ArcGIS observations for the California native refresh runner.

Each observation contains a sorted OBJECTID census and *all* returned attributes
and geometry in that exact order. A second full read must agree. No metadata
timestamp, row count, cached observation or partial page can certify freshness.
The caller reconciles these observations to installed, verified layer pins.
"""
from __future__ import annotations

import ctypes
import contextvars
import pull_store
import datetime as dt
import gzip
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from urllib import error, parse, request


class ArcUnavailable(RuntimeError):
    """No authoritative response could be retrieved."""


class ArcInvalid(RuntimeError):
    """A response is incomplete, inconsistent, or otherwise unsafe to use."""


def physical_stage(stage):
    """Check each path component before creating it; reject SUBST and junctions."""
    root = Path(stage)
    if (os.name != "nt" or not root.is_absolute() or root.drive.upper() != "C:"
            or ".." in root.parts or any(":" in s for s in root.parts[1:])):
        raise ArcInvalid("ArcGIS staging requires an absolute physical C: path")
    device = ctypes.create_unicode_buffer(1024)
    kernel = ctypes.windll.kernel32
    if (kernel.GetDriveTypeW(root.anchor) != 3
            or not kernel.QueryDosDeviceW(root.drive, device, len(device))
            or not device.value.lower().startswith("\\device\\harddiskvolume")):
        raise ArcInvalid("C: is not a fixed physical volume")
    part = Path(root.anchor)
    for name in root.parts[1:]:
        part = part / name
        part.mkdir(exist_ok=True)
        if part.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ArcInvalid("reparse point in staging path")
    if root.resolve(strict=True) != root:
        raise ArcInvalid("redirected staging path")
    return root


def _get(url, **params):
    req = request.Request(url + "?" + parse.urlencode({"f":"json", **params}),
                          headers={"User-Agent": "Mozilla/5.0 (compatible; California-Map/2.0)",
                                   "Cache-Control": "no-cache, no-store",
                                   "Pragma": "no-cache", "Accept-Encoding": "gzip"})
    for attempt in range(3):
        try:
            receipt, headers = pull_store.transfer(req, 55)
            if parse.urlsplit(receipt['finalUrl']).scheme != "https":
                raise ArcInvalid("ArcGIS redirected away from HTTPS")
            body = pull_store.object_path(receipt).read_bytes()
            if headers.get("Content-Encoding", "").lower() == "gzip":
                body = gzip.decompress(body)
            break
        except (OSError, http.client.HTTPException, EOFError) as exc:
            if attempt == 2 or (isinstance(exc, error.HTTPError)
                                and exc.code not in (408, 429, 500, 502, 503, 504)):
                raise ArcUnavailable(f"ArcGIS request failed: {exc}") from exc
            time.sleep(1 + 2 * attempt)
    try:
        result = json.loads(body)
    except ValueError as exc:
        raise ArcInvalid("ArcGIS response is not valid JSON") from exc
    if not isinstance(result, dict):
        raise ArcInvalid("ArcGIS response must be an object")
    if "error" in result:
        msg = result["error"]
        if not isinstance(msg, dict):
            raise ArcInvalid("malformed ArcGIS error")
        raise ArcUnavailable(f"ArcGIS {msg.get('code')}: {msg.get('message')}")
    return result


def _encode(obj):
    try:
        return (json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                           allow_nan=False) + "\n").encode("utf-8")
    except (ValueError, TypeError) as exc:
        raise ArcInvalid("non-finite or malformed ArcGIS content") from exc


def _filters(source):
    if source.get("reportingKeys"):
        # Short queries keep the full set of alternative reporting names
        # (including currently absent keys) within the service URL limit.
        return [{"where": clause} for clause in source["reportingKeys"]]
    if source.get("geometries"):
        # The packaged SMA source was selected with separate county envelopes.
        # Preserve that union, including features spanning both envelopes.
        return [_filters(dict(source, geometries=None, geometry=box))
                for box in source["geometries"]]
    args = {"where": source.get("where") or "1=1"}
    geometry = source.get("geometry")
    if geometry is not None:
        if isinstance(geometry, (list, tuple)):
            geometry = ",".join(map(str, geometry))
        elif isinstance(geometry, dict):
            geometry = json.dumps(geometry, separators=(",", ":"))
        args.update(geometry=geometry, geometryType=source.get("geometryType", "esriGeometryEnvelope"),
                    spatialRel=source.get("spatialRel", "esriSpatialRelIntersects"),
                    inSR=source.get("inSR", 4326))
    return args


def _census(query, filters, oid, *, allow_empty=False):
    if isinstance(filters, list):
        return sorted({i for one in filters for i in _census(query, one, oid, allow_empty=allow_empty)})
    # ArcGIS returnIdsOnly has no feature transfer cap. Independently check
    # returnCountOnly, then use the actual IDs (including gaps) to build pages.
    reply = _get(query, **filters, returnIdsOnly="true")
    ids = reply.get("objectIds")
    if (not isinstance(ids, list) or (not ids and not allow_empty) or reply.get("exceededTransferLimit")
            or any(type(i) is not int for i in ids) or len(set(ids)) != len(ids)):
        raise ArcInvalid("empty, truncated, duplicate or non-integer ArcGIS ID census")
    if str(reply.get("objectIdFieldName", oid)).casefold() != oid.casefold():
        raise ArcInvalid("ArcGIS ID field changed during scan")
    count = _get(query, **filters, returnCountOnly="true").get("count")
    if type(count) is not int or count != len(ids):
        raise ArcInvalid(f"ArcGIS ID census has {len(ids)} rows, source reports {count}")
    return sorted(ids)


def _page(query, filters, oid, ids, options, required):
    # Range predicates avoid large objectIds URLs (some servers cap these at
    # 1,000 IDs). Comparing the exact set also catches inserts in an ID gap.
    if isinstance(filters, list):
        where = filters[0]["where"] if "geometry" in filters[0] else "1=1"
        args = dict(where=where, objectIds=",".join(map(str, ids)))
    else:
        args = dict(filters)
        args["where"] = f"({filters['where']}) AND {oid} >= {ids[0]} AND {oid} <= {ids[-1]}"
    reply = _get(query, **args, **options)
    rows = reply.get("features")
    if not isinstance(rows, list):
        raise ArcInvalid(f"missing ArcGIS features at {oid} {ids[0]}")
    if reply.get("exceededTransferLimit") and len(rows) < len(ids) and len(ids) > 1:
        mid = len(ids) // 2
        return (_page(query, filters, oid, ids[:mid], options, required)
                + _page(query, filters, oid, ids[mid:], options, required))
    if len(rows) != len(ids):
        raise ArcInvalid(f"{oid} {ids[0]}..{ids[-1]} returned {len(rows)} of {len(ids)}")
    sr = reply.get("spatialReference") or {}
    # Attribute-only pages can advertise the native layer CRS even though
    # there are no coordinates to transform (e.g. MLRS serial listings).
    if options.get("returnGeometry") != "false" and sr.get("latestWkid", sr.get("wkid", 4326)) != 4326:
        raise ArcInvalid("unexpected coordinate system (expected WGS84)")
    ordered = {}
    for row in rows:
        if options.get("returnGeometry") == "false" and isinstance(row, dict) and row.get("geometry") is not None:
            raise ArcInvalid("unexpected geometry in attribute-only response")
        attrs = row.get("properties" if options["f"] == "geojson" else "attributes") if isinstance(row, dict) else None
        if not isinstance(attrs, dict) or type(attrs.get(oid)) is not int:
            raise ArcInvalid("missing ArcGIS object ID in feature")
        if not required.issubset(attrs):
            raise ArcInvalid(f"{oid} {attrs[oid]} missing fields: {sorted(required - attrs.keys())[:4]}")
        if attrs[oid] in ordered:
            raise ArcInvalid(f"duplicate {oid} {attrs[oid]} in page")
        ordered[attrs[oid]] = row
    if sorted(ordered) != ids:
        raise ArcInvalid(f"ArcGIS ID mismatch in {oid} {ids[0]}..{ids[-1]}")
    return b"".join(_encode(ordered[i]) for i in ids)


def _scan(query, filters, oid, ids, options, required, size, output=None):
    digest = hashlib.sha256()
    # Bound the number of queued pages as well as concurrent requests. A large
    # polygon page must not cause all following pages to accumulate in memory.
    with ThreadPoolExecutor(max_workers=2) as pool:
        for base in range(0, len(ids), size * 2):
            futures = [pool.submit(contextvars.copy_context().run, _page, query, filters, oid, ids[i:i + size], options, required)
                       for i in range(base, min(base + size * 2, len(ids)), size)]
            for future in futures:
                page = future.result()
                digest.update(page)
                if output is not None:
                    output.write(page)
    return digest.hexdigest()


def collect(source, stage):
    """Return a verified observation, never a decision about installed data."""
    root = physical_stage(stage)
    name = source["id"]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}", name):
        raise ArcInvalid("unsafe source id")
    url = source["url"].rstrip("/")
    if not re.fullmatch(r"https://[^?#]+/(?:FeatureServer|MapServer)/\d+", url, re.I):
        raise ArcInvalid("expected a pinned ArcGIS HTTPS layer endpoint")
    query = url + "/query"
    filters = _filters(source)
    metadata = _get(url)
    fields = metadata.get("fields") or []
    oid = (metadata.get("objectIdField") or metadata.get("objectIdFieldName")
           or next((f["name"] for f in fields if f["type"] == "esriFieldTypeOID"), ""))
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", oid):
        raise ArcInvalid("ArcGIS schema lacks a valid object ID field")
    required = {f["name"] for f in fields if f["type"] not in
                ("esriFieldTypeGeometry", "esriFieldTypeBlob", "esriFieldTypeRaster")}
    size = max(1, min(int(metadata.get("maxRecordCount") or 1000),
                      int(source.get("pageSize", 2000)), 6000))
    if isinstance(filters, list):
        size = min(size, 64)
    selection = source.get("fields", "*")
    if selection != "*":
        selected = set(selection.split(","))
        if not selected <= required or oid not in selected:
            raise ArcInvalid("A required layer field has changed")
        required = selected
    options = dict(outFields=selection, returnGeometry="false" if source.get("noGeometry") else "true", outSR=4326, f=source.get("format", "json"))
    if "geometryPrecision" in source:
        options["geometryPrecision"] = source["geometryPrecision"]
    for dim in ("M", "Z"):
        if metadata.get("has" + dim) and options["f"] != "geojson":
            options["return" + dim] = "true"
    if source.get("maxAllowableOffset") is not None:
        options["maxAllowableOffset"] = source["maxAllowableOffset"]
    ids = _census(query, filters, oid)
    folder = Path(tempfile.mkdtemp(prefix=name + "-", dir=root))
    id_file, rows_file = folder / "ids.json", folder / "features.jsonl"
    encoded = _encode(ids)
    with id_file.open("xb") as out:
        out.write(encoded)
        out.flush()
        os.fsync(out.fileno())
    scan = (query, filters, oid, ids, options, required, size)
    with rows_file.open("xb") as out:
        content = _scan(*scan, output=out)
        out.flush()
        os.fsync(out.fileno())
    if ids != _census(query, filters, oid):
        raise ArcInvalid("ArcGIS ID set changed during first full read")
    if _scan(*scan) != content:
        raise ArcInvalid("ArcGIS row content changed between full reads")
    if ids != _census(query, filters, oid):
        raise ArcInvalid("ArcGIS ID set changed during confirmation")
    with rows_file.open("rb") as inp:
        if hashlib.file_digest(inp, "sha256").hexdigest() != content:
            raise ArcInvalid("staged ArcGIS rows failed readback")
    if id_file.read_bytes() != encoded:
        raise ArcInvalid("staged ArcGIS IDs failed readback")
    return dict(idsSha256=hashlib.sha256(encoded).hexdigest(), sha256=content,
                path=str(rows_file), idPath=str(id_file), oidField=oid,
                count=len(ids), fullReads=2, pageSize=size,
                maxAllowableOffset=options.get("maxAllowableOffset"),
                checked=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"))
