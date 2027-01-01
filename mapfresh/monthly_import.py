"""Merge changed WellSTAR annual partitions with the retained completion archive."""
import base64
import calendar
from collections import Counter, defaultdict
import csv
import datetime as dt
import json
import math
from pathlib import Path
import re
import tempfile
import zlib

from changes import merge, staged, unpack
from reporting import CUTOFF, QUARTER, compact, history, month, monthly
from version import encode


def roster(path):
    """Keep only public reporting identities, pool and annual operator for the join."""
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for r in csv.DictReader(stream, strict=True):
            if None in r or None in r.values() or not re.fullmatch('04[0-9]{10}', r['API']):
                raise ValueError('Incomplete annual WellSTAR identity')
            yield [r[k] for k in ('API', 'FieldCode', 'AreaCode', 'PoolCode', 'WellTypeCode',
                                  'PoolName', 'OperatorName')]


def unite(old, fresh, key, columns, log):
    """Cancel exact duplicates first. Never guess between two different old filings."""
    buckets = defaultdict(list)
    for i, row in enumerate(old):
        buckets[key(row)].append(i)
    unmatched = defaultdict(list)
    for row in fresh:
        group = key(row)
        match = next((i for i in buckets[group] if row == old[i]), None)
        if match is not None:
            buckets[group].remove(match)
        else:
            unmatched[group].append(row)
    result = old[:]
    for group, incoming in unmatched.items():
        candidates = buckets[group]
        if candidates and (len(candidates) > 1 or len(incoming) > 1):
            raise ValueError('Ambiguous duplicate monthly filing: ' + '|'.join(group))
        for row in incoming:
            k = '|'.join(group)
            if not candidates:
                result.append(row)
                log['added'].append(k)
            else:
                i = candidates.pop()
                obj = merge(k, dict(zip(columns, old[i], strict=True)),
                            dict(zip(columns, row, strict=True)), log, ())
                result[i] = [obj[c] for c in columns]
    log['absent'].extend('|'.join(k) for k, entries in buckets.items() for _ in entries)
    return result


def partition(batch, ix, source, obs, log):
    """Bound memory by splitting the changed file by the archive's own shard key."""
    name = source['url'].split('/')[-1]
    kind = int('Injection' in name)
    year = name[:4]
    header = ix['headers'][kind]
    work = Path(tempfile.mkdtemp(dir=batch.stage))
    files = {}
    months = set()
    try:
        with staged(obs, batch.stage).open('rb') as stream:
            if stream.readline().decode('utf-8-sig').strip().split(',') != header:
                raise ValueError('Monthly schema changed')
            count = 0
            for line in stream:
                row = line.decode('ascii').rstrip('\r\n').split(',')
                if (len(row) != len(header) or row[0] != ('OG110B' if kind else 'OG110')
                        or not re.fullmatch('04[0-9]{10}', row[1]) or row[6][:4] != year
                        or row[-1] not in ('Reported', 'Estimated') or not line.endswith(b'\n')):
                    raise ValueError('Invalid monthly filing')
                date = dt.date.fromisoformat(row[6][:10])
                if date.day != calendar.monthrange(date.year, date.month)[1]:
                    raise ValueError('Invalid reporting period')
                for j in ((8, 9) if kind else (14, 16, 17)):
                    if row[j] and not math.isfinite(float(row[j])):
                        raise ValueError('Non-finite volume')
                count += 1
                months.add(row[6][:7])
                shard = int(row[1][7:10]) % 256
                if shard not in files:
                    files[shard] = (work / str(shard)).open('xb')
                files[shard].write(line)
            if not count or count != obs['count']:
                raise ValueError('Unreconciled partition count')
    finally:
        for stream in files.values():
            stream.close()
    pos = next(i for i, f in enumerate(ix['files']) if f['name'] == name)
    updated = set()
    apis = {a[0]: a for a in ix['apis']}
    def identity(r):
        return (*r[1:5], r[6][:7])
    for shard in range(256):
        incoming = defaultdict(list)
        if shard in files:
            for line in Path(files[shard].name).read_bytes().splitlines():
                row = line.decode().split(',')
                incoming[row[1]].append(row)
        path = f'archive/{shard:03}.js'
        raw = batch.file(path).read_bytes()
        data = json.loads(raw[raw.index(b'{'):raw.rindex(b'}')+1])
        dirty = False
        for api in sorted(data.keys() | incoming.keys()):
            prev = zlib.decompress(base64.b64decode(data[api])) if api in data else b''
            old, kept = [], []
            for line in prev.splitlines(keepends=True):
                fields = line.split(b',', 7)
                if fields[6][:4].decode() == year and fields[0].decode() == ('OG110B' if kind else 'OG110'):
                    old.append(line.decode().strip().split(','))
                else:
                    kept.append(line)
            if not old and api not in incoming:
                continue
            merged = unite(old, incoming[api], identity, header, log)
            if merged == old:
                continue
            updated.add(api[2:10])
            a = apis.setdefault(api, [api, 0, 0, 0, 0])
            a[kind+3] += len(merged) - len(old)
            payload = b''.join(kept) + b''.join((','.join(r) + '\r\n').encode() for r in merged)
            data[api] = base64.b64encode(zlib.compress(payload)).decode()
            dirty = True
        if dirty:
            batch.save(path, (f'CAHist.receive("{shard:03}",' + encode(data) + ');\n').encode())
    if updated:
        ix['apis'] = sorted(apis.values())
        file = ix['files'][pos]
        file.update(checked=obs['checked'], vintage='WellSTAR, retained rows and revision ' + obs['sha256'][:12],
                    first=min(file['first'], min(months)), last=max(file['last'], max(months)))
        for m in months:
            ix['monthFiles'][kind][m] = pos
    return updated


def summarize(w, rows, labels):
    series, _ = monthly(rows, labels)
    def positive(a, start):
        return any((x or 0) > 0 for x in a[start:start+2])
    p = sorted(m for m, a in series.items() if positive(a, 0))
    i = sorted(m for m, a in series.items() if positive(a, 3))
    rep = [r for r in rows if r[-1] == 'Reported']
    def reported(inj):
        return max((month(r) for r in rep if (len(r) == 16) == inj and
                    any(float(r[k] or 0) > 0 for k in ((8, 9) if inj else (14, 16)))), default=None)
    def total(j):
        xs = [a[j] for a in series.values() if a[j] is not None]
        return compact(math.fsum(xs), 3) if xs else None
    oil3 = None
    if all(m in series and series[m][0] is not None and not series[m][5] & 1 for m in QUARTER):
        oil3 = compact(sum(series[m][0] for m in QUARTER)/92, 4)
    startup = end = None
    def serial(m):
        return m // 100 * 12 + m % 100
    valid = [m for m in sorted(series) if (series[m][0] or 0) > 0 and not series[m][5] & 1]
    for n in range(2, len(valid)):
        window = valid[n-2:n+1]
        if serial(window[-1]) - serial(window[0]) == 2:
            days = sum(calendar.monthrange(m//100, m%100)[1] for m in window)
            startup = compact(sum(series[m][0] for m in window)/days, 4)
            end = window[-1]
            break
    zero = 0
    if max(p+i, default=0) <= CUTOFF:
        for m in sorted((m for m in series if m <= CUTOFF), reverse=True):
            a = series[m]
            if serial(m) != serial(CUTOFF)-zero or a[5] or positive(a, 0) or positive(a, 3):
                break
            prod, inj = a[0] is not None, None not in a[3:5]
            if w[6] in ('Cyclic Steam', 'Gas Storage', 'Multi-Purpose'):
                ok = prod and inj
            elif w[6] in ('Oil & Gas', 'Dry Gas', 'Gas', 'Liquefied Gas'):
                ok = prod
            else:
                ok = inj and bool(re.search('disposal|inject|flood|pressure maintenance|EPA Well', w[6], re.I))
            if not ok:
                break
            zero += 1
    w[26:] = [*[total(j) for j in range(5)], oil3, startup, zero,
              sum(a[0] is not None for a in series.values()), sum(a[3] is not None for a in series.values()),
              p[0] if p else None, p[-1] if p else None, i[-1] if i else None,
              max(map(month, rep), default=None), sum(a[5] > 0 for a in series.values()),
              reported(False), reported(True), end]
    return [[m, *map(compact, a)] for m, a in sorted(series.items())]


def refresh(batch, ix, wells, edits, observations, sources, changed):
    """Rebuild only changed APIs and their reporting partitions, including unmatched rows."""
    recalc = {k for k, old in edits.items() if old is None or old[6] != wells[k][6]}
    touched = set()
    catalog = unpack(batch.view / 'analysis/catalog.js', 'analysis/catalog')
    years = sorted(k.split('-')[1][:4] for k in sources if k.endswith('GasWells-csv') and
                   sources[k]['kind'] == 'file')
    for source_id in sorted(changed):
        source, obs = sources[source_id], observations[source_id]
        log = batch.log(source, obs)
        if source_id.endswith('GasWells-csv'):
            name = 'rosters-' + source_id.split('-')[1][:4]
            old = unpack(batch.view / ('data/' + name + '.js'), name)
            incoming = list(roster(staged(obs, batch.stage)))
            if not incoming or len(incoming) != obs['count']:
                raise ValueError('Incomplete annual point coverage')
            fields = 'API FieldCode AreaCode PoolCode WellTypeCode PoolName OperatorName'.split()
            new = unite(old, incoming, lambda r: tuple(r[:5]), fields, log)
            if new != old:
                batch.layer(name, new)
                touched.update(k[2:10] for k in [*log['added'], *log['backfills'], *log['corrections']])
            del old, new, incoming
        else:
            touched.update(partition(batch, ix, source, obs, log))
        for item in catalog['sources']:
            if item[1] == source['url']:
                item[2] = obs['sha256']
    # The raw index stays keyed by all twelve digits. Surface matches never merge suffixes.
    ix['unmatched'] = [r[0] for r in ix['apis'] if r[0][2:10] not in wells]
    ix['checked'] = max([ix['checked']] + [observations[k]['checked'] for k in changed])
    payload = base64.b64encode(zlib.compress(encode(ix).encode()))
    batch.save('archive/index.js', b'CAHist.receive("index","' + payload + b'");\n')
    recalc |= touched & wells.keys()
    if not recalc:
        return set()
    # Rebuild unambiguous pool names across all retained annual reporting points.
    labels, operators, points = defaultdict(set), defaultdict(set), defaultdict(set)
    for yr in years:
        key = 'rosters-' + yr
        for r in unpack(batch.file('data/' + key + '.js'), key):
            if r[5]:
                labels[tuple(r[1:4])].add(r[5])
            api = r[0][2:10]
            if api in recalc:
                operators[(yr, *r[:4])].add(r[6])
                if yr == years[-1]:
                    points[api].add((*r[:4], r[5]))
    names = {k: next(iter(v)) for k, v in labels.items() if len(v) == 1}
    ids = {tuple(r): i for i, r in enumerate(catalog['ids']) if r}
    rank = unpack(batch.view / 'analysis/startup.js', 'analysis/startup')
    fits = unpack(batch.view / 'analysis/fits.js', 'analysis/fits')
    history_files, reports = {}, {}
    for key in recalc:
        edits.setdefault(key, wells[key][:])
        if points[key]:
            wells[key][25] = [list(r) for r in sorted(points[key])]
    for phase in ('oil', 'gas'):
        rank['rows'][phase] = [r for r in rank['rows'][phase] if r[0] not in recalc]
        for k in recalc:
            rank['issues'][phase].pop(k, None)
    for key, rows in history(batch, ix, recalc):
        w = wells[key]
        series = summarize(w, rows, names)
        path = 'history/' + key[-3:] + '.js'
        if path not in history_files:
            raw = batch.view / path
            history_files[path] = json.loads(raw.read_bytes().split(b'{},', 1)[1].strip()[:-2])
        history_files[path][key] = series
        # The browser uses the identical shipped fitWell implementation on these
        # new inputs, before admitting any rows into the ranking.
        fits['wells'].pop(key, None)
        fits['ext'].pop(key, None)
        fits.setdefault('recompute', {})[key] = series
        monthly_rows = []
        for r in rows:
            label = names.get(tuple(r[2:5]))
            points[key].add((*r[1:5], label))
            if len(r) != 19:
                continue
            op = operators.get((r[6][:4], *r[1:5]))
            idx = 0
            if op:
                identity = (*r[2:5], label, next(iter(op)) if len(op) == 1 else None)
                if identity not in ids:
                    ids[identity] = len(catalog['ids'])
                    catalog['ids'].append(list(identity))
                idx = ids[identity]
            m = month(r)
            monthly_rows.append([(m//100-2020)*12+m%100-1, int(r[1][-2:]), idx,
                                 int(r[15]) if r[15] else None, float(r[14]) if r[14] else None,
                                 float(r[16]) if r[16] else None, int(r[-1]=='Reported')])
        w[25] = [list(r) for r in sorted(points[key], key=str)] or None
        if not monthly_rows:
            continue
        monthly_rows.sort(key=lambda r: r[:3])
        lookup = catalog['lookup']
        shard = lookup.setdefault(key, max(lookup.values(), default=0))
        name = 'analysis/months-' + str(shard)
        if name not in reports:
            reports[name] = unpack(batch.view / (name + '.js'), name)
        reports[name][key] = monthly_rows
        appearances = Counter(r[0] for r in monthly_rows)
        for phase, i in [('oil', 4), ('gas', 5)]:
            first = next((r for r in monthly_rows if (r[i] or 0) > 0), None)
            if first:
                m, suffix, idx, days = first[:4]
                issue = (1 if appearances[m] != 1 else 2 if not first[6] else
                         3 if not days or not 0 < days <= calendar.monthrange(2020+m//12, m%12+1)[1]
                         else 4 if not idx else 0)
                if issue:
                    rank['issues'][phase][key] = [issue, m]
                else:
                    rank['rows'][phase].append([key, m, str(suffix).zfill(2), idx, days, first[i]])
    for path, data in history_files.items():
        batch.save(path, ('Object.assign(window.CA_HISTORY ||= {},' + encode(data) + ');\n').encode())
    for name, data in reports.items():
        batch.layer(name, data)
    for phase in rank['rows']:
        rank['rows'][phase].sort()
    batch.layer('analysis/startup', rank)
    batch.layer('analysis/catalog', catalog)
    batch.layer('analysis/fits', fits)
    batch.rebuilt['monthlyAPIs'] = len(touched)
    return recalc
