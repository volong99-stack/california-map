"""Refresh independent MLRS display attributes without changing geometry or joins."""
import base64
import datetime as dt
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import urllib.parse

from arcgis import _encode, physical_stage
from version import digest

# SHA-256 over [OBJECTID, exact CSE_NR, source geometry] in OBJECTID order.
# A source polygon may have needed repair for display. Reuse those verified
# rings only for a byte-equivalent geometry sequence, including nulls.
GEOMETRY = {
    "claims": "12bec0d7e14f4a3ddeb65c5b807b02927bbb67eb72ff05f32894ed0a5df02ff3",
    "row": "e06267c2acfc8bae18191e48c6acb303392c28994594e9b350e214d3d1d4b4c4",
    "materials": "169ef22f8b38a8e6967c50f91c10d7477c1b406d8f65c7098c67dc76b9ce559f",
    "nonenergy": "ec11bab9a494512e9c6aa42d706f615656c9059234fd7cd50b9f08ddd609c5f2",
    "acquisitions": "53f24a0b2302861959f14ef3c3dcb98c521268c390df8bc08eec2aa3d37c6238",
    "lua": "0dc64193e8309b85ba780095b66ca78341e659b8fd7adb06783bad9873d2585f",
    "plans": "0444ebbeb8645b9d2f9a2f07088238e01511e45be233b32c9ad660f04dedf2cb",
    "notices": "6c05ad05580e48e3b3a9d3469939720cb8e0586b987253307e440b399cc9c8d6"
}
SERVICES = {'mlrs-' + k: k for k in GEOMETRY}


def unpack(path, name):
    wrapper = rb'CAdata\("' + name.encode() + rb'","([A-Za-z0-9+/=]+)"\);\s*'
    match = re.fullmatch(wrapper, path.read_bytes())
    if not match:
        raise ValueError('Invalid MLRS map layer')
    return json.loads(gzip.decompress(base64.b64decode(match[1], validate=True)))


def text(value):
    return ' '.join(str(value or '').split())


def date(value):
    if value is None:
        return ''
    return (dt.date(1970, 1, 1) + dt.timedelta(milliseconds=value)).isoformat()


def project(feature, old, source):
    p = feature['properties']
    raw = p['CSE_NR']
    serial = text(raw)
    status = text(p['CSE_DISP'])
    acres = p['RCRD_ACRS']
    if not serial or serial != old['id'] or not status or status.lower() == 'closed':
        raise ValueError('Unmatched or closed MLRS case')
    if acres is not None and (type(acres) not in (float, int) or not math.isfinite(acres) or acres < 0):
        raise ValueError('Invalid recorded acres')
    query = urllib.parse.urlencode({'where': "CSE_NR='" + raw.replace("'", "''") + "'",
                                    'outFields': '*', 'returnGeometry': 'false', 'f': 'pjson'}, safe='*')
    url = source['url'] + '/query?' + query
    if url != old['url'] or bool(old['g']) != bool(feature['geometry']):
        raise ValueError('Case URL or polygon availability changed')
    for ring in old['g'] or ():
        if len(ring) < 4 or ring[0] != ring[-1] or not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in ring):
            raise ValueError('Invalid map polygon')
    row = dict(id=serial, name=text(p.get('CSE_NAME')) or text(p.get('BLM_PROD')) or serial,
               legacy=text(p.get('LEG_CSE_NR')), product=text(p.get('BLM_PROD')), status=status,
               acres=acres, operator=text(p.get('CUST_NM_SEC')), effective=date(p.get('EFF_DT')),
               end=date(p.get('EXP_DT')), url=url, g=old['g'])
    for name, value in [('commodity', text(p.get('CMMDTY'))), ('typeCode', text(p.get('CSE_TYPE_NR'))),
                        ('producing', text(p.get('PRDCNG'))), ('statusDate', date(p.get('CSE_DISP_DT')))]:
        if value:
            row[name] = value
    return row


def verify(obs, source, view, stage):
    stage = physical_stage(stage)
    name = SERVICES[source['id']]
    path = Path(obs['path'])
    if path.resolve(strict=True) != path or not path.is_relative_to(stage) or digest(path) != obs['sha256']:
        raise ValueError('Staged MLRS data failed readback')
    if obs['fullReads'] != 2 or obs['count'] != source['count'] or obs['idsSha256'] != source['idsSha256']:
        raise ValueError('MLRS membership changed. Rebuild the layer before replacing it.')
    original = unpack(view / ('data/' + name + '.js'), name)
    if len(original) != obs['count'] or len({r['id'] for r in original}) != len(original):
        raise ValueError('MLRS installed count or identity mismatch')
    records, geometry = [], hashlib.sha256()
    with path.open('rb') as handle:
        for line, old in zip(handle, original, strict=True):
            f = json.loads(line)
            p = f['properties']
            if f['type'] != 'Feature' or not set(source['fields'].split(',')) <= p.keys():
                raise ValueError('MLRS feature schema changed')
            geometry.update(_encode([p['OBJECTID'], p['CSE_NR'], f['geometry']]))
            records.append(project(f, old, source))
    if geometry.hexdigest() != GEOMETRY[name]:
        raise ValueError('MLRS geometry or case identity changed. Rebuild and verify the layer.')
    if records == original:
        raise ValueError('Source changed outside the display fields. Review the revision.')
    payload = json.dumps(records, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
    output = stage / (name + '.js')
    with output.open('xb') as out:
        out.write(b'CAdata("' + name.encode() + b'","' + base64.b64encode(gzip.compress(payload, mtime=0)) + b'");\n')
        out.flush()
        os.fsync(out.fileno())
    if unpack(output, name) != records:
        raise ValueError('MLRS display failed full readback')
    return output, {'Cases': len(records), 'Mapped': sum(bool(r['g']) for r in records)}
