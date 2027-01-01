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
import tempfile
from urllib import request
from urllib.parse import urlsplit

import arcgis
import pull_store
import incremental
import key_index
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
    if kind != 'file' or not source['id'].startswith('wellstar-'):
        raise NotImplementedError('No approved partition importer')
    receipt, headers = pull_store.transfer(request.Request(url, headers=HEADERS), 65)
    if urlsplit(receipt['finalUrl']).scheme != 'https' or receipt['code'] != 200:
        raise ValueError('Invalid agency transfer')
    if 'text/html' in headers.get('Content-Type', '').lower():
        raise arcgis.ArcUnavailable('Agency returned HTML instead of data')
    path = Path(tempfile.mkdtemp(dir=physical_stage(stage))) / 'download'
    os.link(pull_store.object_path(receipt), path)
    with path.open('rb') as inp:
        count = sum(b.count(b'\n') for b in iter(lambda: inp.read(1024**2), b'')) - 1
        inp.seek(-1, 2)
        if count <= 0 or inp.read() != b'\n':
            raise ValueError('Incomplete agency table')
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
        reason = result.get('flag')
        receipt = event.finish('flagged' if reason else 'observed', result, reason)
        result['transferBytes'] = receipt['transferBytes']
        return result
    finally:
        pull_store.CURRENT.reset(token)


def strategy(source):
    if source['id'] in incremental.PROBE:
        return 'projection'
    if source['kind'] == 'file' and source['id'].startswith('wellstar-'):
        return 'partition'
    if key_index.supports(source):
        return 'index'
    return 'unavailable'


def unavailable(source):
    limit = source.get('reason') or 'Whole-file reference with no verified change signal.'
    return dict(flag='No record count/IDs query. ' + limit, checked=now())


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
        rows, observed, changed = result['rows'], {}, set()

        def publish():
            if progress:
                progress(json.loads(encode(result)))

        def record(k, status, reason, counts=None):
            o = observed.get(k, {})
            evidence = {key: o[key] for key in ('sha256', 'idsSha256', 'fullReads', 'count',
                        'bytes', 'modified', 'transferBytes', 'scope', 'validatorOnly') if o.get(key) is not None}
            pin = pins.get(k, sources[k]) if status == 'UPDATED' else view.meta['pins'].get(k, sources[k])
            row = dict(status=status, flagged=status == 'FLAGGED', reason=reason,
                       vintage=pin.get('vintage') or pin.get('retrieved'), checked=o.get('checked') or now(),
                       requested=o.get('requested'), strategy=strategy(sources[k]), signal=evidence,
                       counts=counts or dict(added=0, backfills=0, corrections=0))
            if o.get('index'):
                row['index'] = o['index']
            rows[k] = row

        def request_source(s):
            k = s['id']
            method = strategy(s)

            def acquire(source, dest):
                if method == 'unavailable':
                    return unavailable(source)
                if method == 'index':
                    return key_index.check(source, dest, view, full)
                if observe:
                    return observe(source, dest)
                if full:
                    return collect(source, dest)
                if method == 'projection':
                    return incremental.spatial(source, dest, view)
                return incremental.partition(source, dest, pins.get(k, source), collect, HEADERS)

            o = recorded(s, stage, run, ('replay-' if observe else '') + result['mode'], acquire)
            if o.get('flag'):
                return o
            if o.get('validatorOnly'):
                if o.get('etag') != pins.get(k, s).get('etag') or o['sha256'] != pins.get(k, s)['sha256']:
                    raise ValueError('Unverified partition baseline')
                return o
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
              futures.ThreadPoolExecutor(max_workers=2) as indexes,
              futures.ThreadPoolExecutor(max_workers=3) as files):
            jobs = {}
            for k, s in sources.items():
                pool = {'projection': spatial, 'index': indexes}.get(strategy(s), files)
                jobs[pool.submit(request_source, s)] = k
            for task in futures.as_completed(jobs):
                k = jobs[task]
                s = sources[k]
                try:
                    obs = observed[k] = task.result()
                    prior = pins.get(k, s)
                    checks = ('sha256', 'idsSha256', 'count') if s['kind'] == 'arcgis' else ('sha256',)
                    if obs.get('flag'):
                        record(k, 'FLAGGED', obs['flag'])
                    elif obs.get('limited') and obs.get('noDelta'):
                        record(k, 'FLAGGED', 'No additions or corrections in projected fields. '
                               'Other fields require full reconciliation.')
                    elif obs.get('validatorOnly'):
                        record(k, 'FLAGGED', 'No change. Strong ETag and length match the stored partition.')
                    elif not obs.get('limited') and all(prior.get(field) == obs[field] for field in checks):
                        record(k, 'FLAGGED', 'No change. The verified source matches the stored revision.')
                    elif k in facilities.SERVICES or k in california.SERVICES or strategy(s) == 'partition':
                        changed.add(k)
                        record(k, 'Checking', 'Validating the merged edition.')
                    else:
                        record(k, 'FLAGGED', 'Reviewed reference layer retained.')
                except Exception as error:
                    receipt = audit / k / 'receipt.json'
                    if receipt.exists():
                        failed = json.loads(receipt.read_bytes())
                        observed[k] = {name: failed[name] for name in
                                       ('requested', 'transferBytes', 'index') if name in failed}
                    record(k, 'FLAGGED', 'Pull failed. ' + short(error))
                if strategy(s) != 'unavailable':
                    publish()

        def merge(group):
            # Rebuild from the installed edition, never from a rejected attempt.
            batch = changes.Batch(view, stage)
            if group.intersection(facilities.SERVICES):
                facilities.verify({k: observed[k] for k in group}, sources, batch)
            if group.difference(facilities.SERVICES):
                california.verify(observed, sources, batch, group)
            if batch.revisions.keys() != group:
                raise ValueError('Missing source comparison')
            return batch

        def validated(group):
            try:
                return merge(group)
            except Exception:
                if len(group) == 1:
                    raise
            # Isolate a bad input without blocking valid, independent changes.
            # Any cross-source conflict must still fail the combined rebuild.
            for k in sorted(group):
                try:
                    merge({k})
                except Exception as error:
                    group.remove(k)
                    record(k, 'FLAGGED', 'Validation failed. ' + short(error))
            return merge(group)

        outputs = {}
        try:
            if set(rows) != set(sources):
                raise ValueError('Missing source outcome')
            if changed:
                if not apply:
                    raise ValueError('Observation only')
                batch = validated(changed)
                counts = {k: changes.counts(v) for k, v in batch.revisions.items()}
                pull_store.write(audit / 'comparison.json', batch.revisions)
                meaningful = {k for k, n in counts.items() if n['added'] or n['backfills'] or n['corrections']}
                if meaningful:
                    if meaningful != changed:
                        batch = merge(meaningful)
                    batch.finish()
                    outputs = batch.outputs
                for k in sorted(changed):
                    obs = observed[k]
                    if k not in meaningful:
                        record(k, 'FLAGGED', 'No substantive change. Locator moves and omissions '
                               'retained in the private pull history.', counts[k])
                        continue
                    pins[k] = {f: obs[f] for f in ('sha256', 'count', 'idsSha256', 'bytes', 'etag', 'limited')
                               if obs.get(f) is not None}
                    pins[k].update(retrieved=obs['checked'], vintage=obs.get('modified') or
                                   'Verified revision ' + obs['sha256'][:12])
                    record(k, 'UPDATED', ('Selected keys verified. Other records were not reverified.'
                           if obs.get('limited') else 'Validated union and dependent layers rebuilt.'), counts[k])
        except Exception as error:
            for k in changed:
                record(k, 'FLAGGED', 'No changes applied. ' + short(error))
            result['commitError'] = short(error)
            outputs, pins = {}, view.meta['pins']
        try:
            if apply:
                view.commit(outputs, pins, stage, result, published)
            else:
                result.update(complete=True, completed=now(), edition=view.meta)
        except Exception as error:
            for k in changed:
                record(k, 'FLAGGED', 'No changes applied. ' + short(error))
            result.update(complete=True, completed=now(), active=view.meta['id'],
                          edition=view.meta, commitError=short(error))
        pull_store.write(audit / 'outcome.json', result)
        publish()
        return result
