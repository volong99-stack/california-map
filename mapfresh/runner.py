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
from urllib.error import URLError
from urllib.parse import urlsplit

import arcgis
import ancillary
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
    kind = source['kind']
    if kind == 'arcgis':
        return arcgis.collect(source, stage)
    url = source['url']
    if urlsplit(url).scheme != 'https':
        raise ValueError('Expected an HTTPS source')
    if kind != 'file':
        raise NotImplementedError(source['reason'])
    with request.urlopen(request.Request(url, headers=HEADERS), timeout=45) as response:
        if urlsplit(response.geturl()).scheme != 'https':
            raise ValueError('Insecure download redirect')
        if response.status != 200:
            raise ValueError('Unsupported or incomplete download')
        if not source.get('allowHtml') and 'text/html' in response.headers.get('Content-Type', '').lower():
            raise arcgis.ArcUnavailable('Agency returned a web page instead of the source file')
        path = Path(tempfile.mkdtemp(dir=physical_stage(stage))) / 'download'
        with path.open('xb') as out:
            while block := response.read(512 * 1024):
                out.write(block)
                if out.tell() > 256 * 1024**2:
                    raise ValueError('File exceeds the California staging limit')
            out.flush()
            os.fsync(out.fileno())
        size = path.stat().st_size
        if size == 0 or size != int(response.headers.get('Content-Length', size)):
            raise ValueError('Incomplete source file')
        return dict(sha256=digest(path), bytes=size, checked=now(),
                    modified=response.headers.get('Last-Modified'), path=str(path))


def cycle(root=PRIMARY, observe=collect, progress=None, apply=True, entries=None, published=False):
    root = public_root(root)
    spool = staging_area()
    with run_lock(spool), tempfile.TemporaryDirectory(prefix='stage-', dir=spool) as tmp:
        stage = physical_stage(Path(tmp))
        view = View(root)
        if published and (entries is not None or view.meta['routes'] or view.meta['pins']
                          or 'mapfresh/local.js' in view.body or (root / 'mapfresh/local.js').exists()):
            raise ValueError('Use the full registry and a clean release for publication')
        sources = registry() if entries is None else entries
        pins = dict(view.meta['pins'])
        state = dict(schema=1, started=now(), base=view.meta['id'], active=view.meta['id'],
                     complete=False, rows={}, run=secrets.token_hex(10))
        if published:
            state.update(schema=2, edition=view.meta)
        rows, observations = state['rows'], {}
        display = {s['id']: s for s in sources if s['id'] in ancillary.SERVICES}
        group = {s['id']: s for s in sources if s['id'] in facilities.SERVICES}

        def publish():
            if progress:
                progress(json.loads(encode(state)))

        def record(s, status, reason, counts=None):
            obs = observations.get(s['id'], {})
            evidence = {key: obs[key] for key in ('sha256', 'idsSha256', 'fullReads', 'count',
                                                   'bytes', 'modified') if obs.get(key) is not None}
            rows[s['id']] = dict(status=status, reason=reason, checked=obs.get('checked') or now(),
                                 signal=evidence, counts=counts or {})

        def finish():
            state.update(complete=True, completed=now())
            if published:
                if set(rows) != {s['id'] for s in sources}:
                    raise ValueError('Incomplete publication')
                view.publish(state)
            publish()
            return state

        publish()
        try:
            view.check()
        except Exception as error:
            for s in sources:
                record(s, 'STALE', short(error))
            return finish()

        # A reachable catalog entry or archive cannot certify a member.
        with (futures.ThreadPoolExecutor(max_workers=2) as spatial,
              futures.ThreadPoolExecutor(max_workers=3) as files):
            jobs = {}
            for s in sources:
                if s['kind'] in ('catalog', 'manual'):
                    record(s, 'UNVERIFIABLE', s['reason'])
                    continue
                else:
                    pool = spatial if s['kind'] == 'arcgis' else files
                    job = pool.submit(observe, s, stage)
                jobs.setdefault(job, []).append(s)
            for task in futures.as_completed(jobs):
                for s in jobs[task]:
                    key = s['id']
                    try:
                        obs = task.result()
                        observations[key] = obs
                        pin = pins.get(key, s)
                        if not pin.get('sha256'):
                            raise NotImplementedError('No installed revision digest')
                        if s['kind'] == 'arcgis' and obs.get('fullReads') != 2:
                            raise ValueError('Missing confirmation read')
                        checks = ('sha256', 'idsSha256', 'count') if s['kind'] == 'arcgis' else ('sha256',)
                        if all(pin[k] == obs[k] for k in checks):
                            record(s, 'FRESH', 'Ordered IDs and two full reads match the installed source projection.'
                                   if s['kind'] == 'arcgis' else 'SHA-256 matches the pinned source file.')
                        elif key not in group and key not in display:
                            record(s, 'STALE', 'Source digest changed. A coordinated rebuild of dependent data is required.')
                    except (arcgis.ArcUnavailable, URLError, TimeoutError, ConnectionError) as error:
                        record(s, 'UNVERIFIABLE' if published else 'UNAVAILABLE', short(error))
                    except NotImplementedError as error:
                        record(s, 'UNVERIFIABLE', s.get('reason') or short(error))
                    except Exception as error:
                        # A truncated file or invalid service response does not
                        # establish that the installed source actually changed.
                        record(s, 'UNVERIFIABLE' if published else 'STALE', short(error))
                publish()

        # Validate each independent projection first. A single manifest change
        # makes every accepted projection visible together on the next open.
        changed = (set(group) | set(display)) - set(rows)
        outputs, counts_by_id = {}, {}
        # Reject a failed input with its dependencies, independently of other
        # adapters. Commit all surviving candidates in one manifest or none.
        affected = changed.intersection(group)
        if affected:
            try:
                if set(group) != set(facilities.SERVICES) or not set(group) <= set(observations):
                    raise ValueError('Incomplete facility group. No partial update allowed.')
                if any(rows[k]['status'] != 'FRESH' for k in group if k in rows):
                    raise ValueError('One or more facility inputs failed validation.')
                output, counts = facilities.verify(observations, group, view, stage)
                outputs['data/facilities.js'] = output
                for key in affected:
                    counts_by_id[key] = counts
            except Exception as error:
                for key in affected:
                    record(group[key], 'STALE', 'Facility update refused. ' + short(error))
        for key in sorted(changed.intersection(display)):
            try:
                output, counts = ancillary.verify(observations[key], display[key], view, stage)
                outputs['data/' + ancillary.SERVICES[key] + '.js'] = output
                counts_by_id[key] = counts
            except Exception as error:
                record(display[key], 'STALE', 'Layer update refused. ' + short(error))
        changed = set(counts_by_id)
        try:
            if changed:
                if not apply:
                    raise ValueError('Observation-only pass. No update installed.')
                for key in changed:
                    obs = observations[key]
                    pins[key] = {k: obs[k] for k in ('sha256', 'idsSha256', 'count')}
                    pins[key].update(retrieved=obs['checked'], vintage='Verified revision ' + obs['sha256'][:12])
                if published:
                    state['edition'] = view.prepare(outputs, pins, stage)
                    state['active'] = state['edition']['id']
                else:
                    state['active'] = view.commit(outputs, pins, stage)
                for key in changed:
                    record((group | display)[key], 'UPDATED',
                           'Verified replacement for this release.' if published else
                           'Layer verified and committed. Reload to use it.', counts_by_id[key])
            else:
                view.check()
        except Exception as error:
            for key in changed:
                record((group | display)[key], 'STALE', 'Update refused. ' + short(error))
            state['commitError'] = short(error)
            try:
                view.check()
            except Exception as conflict:
                for s in sources:
                    record(s, 'STALE', short(conflict))
        return finish()
