"""Run an independent check on each entry. No browser-supplied URL or path."""
import concurrent.futures as futures
from contextlib import contextmanager
import hashlib
import json
import msvcrt
import os
from pathlib import Path
import re
import secrets
import zipfile
import tempfile
from urllib import request
from urllib.error import URLError
from urllib.parse import urlsplit

import arcgis
import pull_store
import incremental
import changes
import state as california
import facilities
from version import PRIMARY, View, digest, encode, now, physical_stage, public_file, public_root

HEADERS = {'User-Agent': 'Mozilla/5.0 (compatible; California-Map/1.0)',
           'Cache-Control': 'no-cache, no-store', 'Accept-Encoding': 'identity'}


def short(error):
    msg = ' '.join(str(error).split()) or type(error).__name__
    return re.sub(r'[A-Za-z]:[\\/]\S+', 'local file', msg)[:320]


def registry():
    source = public_file('mapfresh/sources.js').read_text('utf8')
    entries = json.loads(source.split('=', 1)[1].strip().rstrip(';'))
    if not entries or len(entries) != len({s['id'] for s in entries}):
        raise ValueError('Empty source registry or duplicate keys')
    return entries


@contextmanager
def run_lock(spool):
    path = physical_stage(spool) / 'refresh.lock'
    with path.open('a+b') as f:
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        try:
            yield
        finally:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


def staging_area():
    key = hashlib.sha256(os.fsencode(os.path.normcase(PRIMARY))).hexdigest()
    return physical_stage(Path(os.environ['LOCALAPPDATA']) / 'CaliforniaPublic' / key)


def collect(source, stage):
    if source['id'].endswith(('-pdf', '-html')):
        raise NotImplementedError('Document outside the agency data refresh')
    kind = source['kind']
    if kind == 'arcgis':
        return arcgis.collect(source, stage)
    url = source['url']
    if urlsplit(url).scheme != 'https':
        raise ValueError('Expected an HTTPS source')
    if kind != 'file':
        raise NotImplementedError(source['reason'])
    receipt, headers = pull_store.transfer(request.Request(url, headers=HEADERS), 65)
    if urlsplit(receipt['finalUrl']).scheme != 'https' or receipt['code'] != 200:
        raise ValueError('Invalid agency transfer')
    if 'text/html' in headers.get('Content-Type', '').lower():
        raise arcgis.ArcUnavailable('Agency returned HTML instead of data')
    path = Path(tempfile.mkdtemp(dir=physical_stage(stage))) / 'download'
    os.link(pull_store.object_path(receipt), path)
    count = None
    if source['id'].startswith('wellstar-'):
        with path.open('rb') as inp:
            count = sum(b.count(b'\n') for b in iter(lambda: inp.read(1024**2), b'')) - 1
            inp.seek(-1, 2)
            if count <= 0 or inp.read() != b'\n':
                raise ValueError('Incomplete agency table')
    elif source['id'] in ('onrr-alwstate', 'onrr-saaname'):
        with zipfile.ZipFile(path) as table:
            count = len(re.findall(rb'<row[ >]', table.read('xl/worksheets/sheet1.xml'))) - 1
    elif source['id'] == 'onrr-xref':
        with path.open('rb') as inp:
            count = sum(1 for _ in inp) - 1
    else:
        count = len(json.loads(path.read_bytes())['features'])
    if not count or count < 0:
        raise ValueError('Empty agency partition')
    return dict(sha256=digest(path), bytes=path.stat().st_size, checked=now(), count=count,
                modified=headers.get('Last-Modified'), etag=headers.get('ETag'), path=str(path))


def recorded(s, stage, run, mode, observe=collect):
    event = pull_store.Event(staging_area(), run, s, mode)
    token = pull_store.CURRENT.set(event)
    try:
        result = observe(s, stage)
    except BaseException as exc:
        event.finish('incomplete', reason=short(exc))
        raise
    else:
        result.setdefault('requested', event.info['requested'])
        receipt = event.finish('observed', result)
        result['transferBytes'] = receipt['transferBytes']
        return result
    finally:
        pull_store.CURRENT.reset(token)


def eligible(source):
    return source['kind'] in ('arcgis', 'file') and not source['id'].endswith(('-pdf', '-html'))


def cycle(root=PRIMARY, observe=None, progress=None, apply=True, entries=None, published=False, full=False):
    """One transaction for the complete agency pass, including all California joins."""
    root = public_root(root)
    spool = staging_area()
    with run_lock(spool), tempfile.TemporaryDirectory(prefix='stage-', dir=spool) as tmp:
        stage = physical_stage(Path(tmp))
        view = View(root)
        if published and (entries is not None or 'mapfresh/local.js' in view.body or
                          (root / 'mapfresh/local.js').exists()):
            raise ValueError('Use a clean release for a hosted receipt')
        sources = {s['id']: s for s in registry()}
        if entries is not None and entries != list(sources.values()):
            raise ValueError('Incomplete California registry')
        pins = dict(view.meta['pins'])
        result = dict(schema=2 if published else 1, started=now(), base=view.meta['id'],
                      active=view.meta['id'], complete=False, rows={}, run=secrets.token_hex(10))
        result['mode'] = 'full' if full else 'incremental'
        run = result['run']
        audit = physical_stage(spool / 'pulls' / 'events' / run)
        pull_store.write(audit / 'started.json', result)
        rows, observed, changed, failures = result['rows'], {}, set(), []

        def publish():
            if progress:
                progress(json.loads(encode(result)))

        def record(k, status, reason, counts=None):
            o = observed.get(k, {})
            evidence = {key: o[key] for key in ('sha256', 'idsSha256', 'fullReads', 'count',
                                                'bytes', 'modified', 'transferBytes', 'scope', 'validatorOnly') if o.get(key) is not None}
            rows[k] = dict(status=status, reason=reason, checked=o.get('checked') or now(),
                           requested=o.get('requested'), signal=evidence, counts=counts or {})

        def request_source(s):
            requested = now()
            k = s['id']
            def acquire(source, dest):
                if full:
                    return collect(source, dest)
                if k in incremental.PROBE:
                    return incremental.spatial(source, dest, view)
                return incremental.partition(source, dest, pins.get(k, source), collect, HEADERS)
            o = recorded(s, stage, run, ('replay-' if observe else '') + result['mode'], observe or acquire)
            if o.get('validatorOnly'):
                if o.get('etag') != pins.get(k, s).get('etag') or o['sha256'] != pins.get(k, s)['sha256']:
                    raise ValueError('Unverified partition baseline')
                return o
            o.setdefault('requested', requested)
            path = changes.staged(o, stage)
            if s['kind'] == 'arcgis':
                changes.staged(o, stage, 'idPath', 'idsSha256')
                if o.get('fullReads') != 2 or o['count'] <= 0:
                    raise ValueError('No confirmed census')
            elif not o['bytes'] or path.stat().st_size != o['bytes']:
                raise ValueError('Incomplete data transfer')
            return o

        publish()
        view.check()
        with (futures.ThreadPoolExecutor(max_workers=2) as spatial,
              futures.ThreadPoolExecutor(max_workers=3) as files):
            jobs = {}
            for k, s in sources.items():
                if not eligible(s):
                    record(k, 'UNVERIFIABLE', s.get('reason') or 'Document excluded from direct data pulls.')
                    continue
                if not full and k not in incremental.PROBE and not k.startswith('wellstar-'):
                    record(k, 'UNVERIFIABLE', 'No reliable edit cursor. Covered by full reconciliation only.')
                    continue
                pool = spatial if s['kind'] == 'arcgis' else files
                jobs[pool.submit(request_source, s)] = k
            for task in futures.as_completed(jobs):
                k = jobs[task]
                s = sources[k]
                try:
                    obs = observed[k] = task.result()
                    prior = pins.get(k, s)
                    checks = ('sha256', 'idsSha256', 'count') if s['kind'] == 'arcgis' else ('sha256',)
                    if obs.get('limited') and obs.get('noDelta'):
                        record(k, 'UNVERIFIABLE', 'No additions or corrections in the projected fields. '
                               'Other fields require full reconciliation.', {'projected rows': obs['count']})
                    elif obs.get('validatorOnly'):
                        record(k, 'FRESH', 'Strong agency ETag and byte length match the verified partition.')
                    elif not obs.get('limited') and all(prior.get(field) == obs[field] for field in checks):
                        record(k, 'FRESH', 'Verified full source projection.' if s['kind'] == 'arcgis'
                               else 'SHA-256 matches the pinned agency table.')
                    elif k in facilities.SERVICES or k in california.SERVICES or k.startswith('wellstar-'):
                        changed.add(k)
                        record(k, 'Checking', 'Validating the merged edition.')
                    else:
                        record(k, 'STALE', 'Changed evidence. Retained the reviewed reference layer.')
                except Exception as error:
                    failures.append(k)
                    record(k, 'UNVERIFIABLE', short(error))
                publish()

        try:
            if failures or set(rows) != set(sources):
                raise ValueError('Incomplete agency pass: ' + ', '.join(sorted(failures)))
            outputs = {}
            if changed:
                if not apply:
                    raise ValueError('Observation only')
                batch = changes.Batch(view, stage)
                if changed.intersection(facilities.SERVICES):
                    facilities.verify(observed, sources, batch)
                if changed.difference(facilities.SERVICES):
                    california.verify(observed, sources, batch, changed)
                # Object IDs, ordering and omissions are audit events only.
                counts = {k: changes.counts(v) for k, v in batch.revisions.items()}
                pull_store.write(audit / 'comparison.json', batch.revisions)
                meaningful = {k for k, n in counts.items() if n['added'] or n['backfills'] or n['corrections']}
                if meaningful:
                    batch.finish()
                    outputs = batch.outputs
                for k in sorted(changed):
                    obs = observed[k]
                    if k not in meaningful:
                        record(k, 'UNVERIFIABLE', 'No substantive record change. Locator moves and omissions '
                               'retained in the private pull history.', counts[k])
                        continue
                    pins[k] = {f: obs[f] for f in ('sha256', 'count', 'idsSha256', 'bytes', 'etag', 'limited') if obs.get(f) is not None}
                    pins[k].update(retrieved=obs['checked'], vintage=obs.get('modified') or
                                   'Verified revision ' + obs['sha256'][:12])
                    record(k, 'UPDATED', ('Changed keys verified. Other fields require full reconciliation.'
                           if obs.get('limited') else 'Validated union and dependent layers rebuilt.'), counts[k])
            view.commit(outputs, pins, stage, result, published)
        except Exception as error:
            for k in changed:
                record(k, 'STALE', 'No changes applied. ' + short(error))
            result.update(complete=True, completed=now(), active=view.meta['id'],
                          edition=view.meta, commitError=short(error))
        pull_store.write(audit / 'outcome.json', result)
        publish()
        return result
