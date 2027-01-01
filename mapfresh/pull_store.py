"""Private, append-only agency receipts on physical C:. Never under the public map."""
from contextvars import ContextVar
import datetime as dt
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
from urllib import request, error

CURRENT = ContextVar('agency_event', default=None)


def stamp():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='microseconds')


def write(path, record):
    with path.open('xb') as stream:
        stream.write(json.dumps(record, ensure_ascii=False, allow_nan=False, indent=1).encode())
        stream.flush()
        os.fsync(stream.fileno())


def checksum(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


class Event:
    def __init__(self, spool, run, source, scope, requested=None):
        from arcgis import physical_stage
        self.store = physical_stage(spool / 'pulls')
        self.folder = physical_stage(self.store / 'events' / run / source['id'])
        self.info = dict(source=source['id'], url=source['url'], requested=requested or stamp(),
                         baselineVintage=source.get('vintage'), period=source.get('period'),
                         where=source.get('where'), scope=scope)
        write(self.folder / 'requested.json', self.info)

    def put(self, path):
        from arcgis import physical_stage
        if not path:
            return None
        sha = checksum(path)
        dest = physical_stage(self.store / 'objects' / sha[:2]) / sha
        try:
            os.link(path, dest)
        except FileExistsError:
            if checksum(dest) != sha:
                raise ValueError('Private content store verification failed')
        return sha

    def finish(self, status, obs=None, reason=None):
        obs = obs or {}
        attempts = [json.loads(p.read_bytes()) for p in self.folder.glob('http-*.json')]
        detail = dict(self.info, checked=obs.get('checked', stamp()), status=status,
                      vintage=obs.get('modified') or obs.get('sourceVintage'),
                      checksum=obs.get('sha256'), count=obs.get('count'), bytes=obs.get('bytes'),
                      requests=len(attempts), transferBytes=sum(r['bytes'] for r in attempts),
                      reason=reason)
        for field in ('path', 'idPath'):
            if obs.get(field):
                detail[field + 'Object'] = self.put(Path(obs[field]))
        if obs.get('scope'):
            detail['projection'] = obs['scope']
        if not detail['vintage'] and obs.get('sha256'):
            detail['vintage'] = 'Revision SHA-256 ' + obs['sha256']
        if not detail['checksum'] and attempts:
            detail['checksum'] = sorted(r['sha256'] for r in attempts if r['sha256'])
        write(self.folder / 'receipt.json', detail)
        return detail


def transfer(req, timeout, limit=256 * 1024**2):
    """Keep response bytes before decompression, including partial transfers and retries."""
    event = CURRENT.get()
    if event is None:
        raise RuntimeError('Network pull requires a private event')
    name = 'http-' + secrets.token_hex(12)
    part = event.folder / (name + '.part')
    row = dict(url=req.full_url, method=req.get_method(), requested=stamp(), bytes=0,
               sha256=None, status='failed', code=None)
    try:
        try:
            response = request.urlopen(req, timeout=timeout)
        except error.HTTPError as exc:
            response = exc
        with response as reply, part.open('xb') as dst:
            row.update(code=reply.status, finalUrl=reply.geturl(), headers={k: v for k, v in reply.headers.items() if k.lower() != 'set-cookie'})
            try:
                while block := reply.read(512 * 1024):
                    dst.write(block)
                    if dst.tell() > limit:
                        raise ValueError('Agency response too large')
            except http.client.IncompleteRead as exc:
                dst.write(exc.partial)
                raise
            if reply.status not in (200, 304):
                raise error.HTTPError(req.full_url, reply.status, str(reply.reason), reply.headers, None)
            if req.get_method() != 'HEAD' and reply.status == 200:
                if not dst.tell() or dst.tell() != int(reply.headers.get('Content-Length', dst.tell())):
                    raise ValueError('Partial agency response')
            row['status'] = 'received'
        return row, reply.headers
    except Exception as exc:
        row.update(reason=type(exc).__name__ + ': ' + str(exc)[:320])
        raise
    finally:
        if part.exists():
            row.update(bytes=part.stat().st_size, sha256=event.put(part))
            part.unlink()
        row['completed'] = stamp()
        write(event.folder / (name + '.json'), row)


def object_path(row):
    sha = row['sha256']
    return CURRENT.get().store / 'objects' / sha[:2] / sha


def history(spool):
    """Read the append-only receipts, including interrupted and rejected passes."""
    base = spool / 'pulls' / 'events'
    last_outcome = report = None
    for path in sorted(base.glob('*/*/requested.json')):
        folder = path.parent
        receipt = folder / 'receipt.json'
        row = json.loads((receipt if receipt.exists() else path).read_bytes())
        row.setdefault('status', 'interrupted or in progress')
        row['event'] = str(folder)
        if (folder / 'index.json').exists():
            row['indexPath'] = str(folder / 'index.json')
        # An interrupted listing may be completed from the same run's retained
        # HTTP pages. Its verified outcome is appended, never edited in place.
        outcome = folder.parent / 'verified-outcome.json'
        if not outcome.exists():
            outcome = folder.parent / 'outcome.json'
        if outcome != last_outcome:
            last_outcome = outcome
            report = json.loads(outcome.read_bytes()) if outcome.exists() else None
            if report and outcome.name == 'verified-outcome.json' and (
                    report.get('initialOutcomeSha256') != checksum(folder.parent / 'outcome.json')):
                raise ValueError('Initial pull outcome failed readback')
        if report:
            row['commitError'] = report.get('commitError')
            row['result'] = report['rows'].get(row['source'])
        supplemental = folder / 'verification.json'
        if supplemental.exists():
            row['verification'] = json.loads(supplemental.read_bytes())
            if row['verification'].get('completedIndex'):
                if row['verification'].get('initialReceiptSha256') != checksum(receipt):
                    raise ValueError('Initial source receipt failed readback')
                row['initialReceipt'] = str(receipt)
                row.update(row['verification']['completedIndex'])
        # Keep the acquisition status separate from the committed map decision.
        result = row.get('result') or {}
        if 'flagged' in result:
            row.update(acquisitionStatus=row['status'], status=result['status'],
                       flagged=result['flagged'], reason=result['reason'])
        yield row
