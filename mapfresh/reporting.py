"""Rebuild dependent California reporting keys from full completion records."""
import base64
import collections
import json
import math
import re
import zlib

from changes import unpack
import injection
from version import encode

CUTOFF = 202608
QUARTER = (202606, 202607, 202608)


def assignment(path):
    return json.loads(path.read_bytes().split(b'=', 1)[1].strip().rstrip(b';'))


def keys(w):
    if not w or w[34] is None:
        return set()
    names = {k + ':' + s.strip() for k, s in [('county', w[4]), ('field', w[8])] if s.strip()}
    # A missing bottom neither changes a type nor establishes a vertical well.
    if w[12] == 'N' and len(w[13].split()) == 3 and 'horizontal' not in w[6].lower():
        names.add('town:' + w[13])
        if w[14].strip():
            names.add('section:' + w[13] + ' ' + w[14].strip())
    return names


def index(batch):
    raw = batch.file('archive/index.js').read_bytes().split(b'"')[3]
    return json.loads(zlib.decompress(base64.b64decode(raw, validate=True)))


def history(batch, ix, wanted):
    by_shard = collections.defaultdict(lambda: collections.defaultdict(list))
    for api, _, _, p, i in ix['apis']:
        if api[2:10] in wanted and p + i:
            by_shard[int(api[7:10]) % 256][api[2:10]].append((api, p, i))
    for shard, group in sorted(by_shard.items()):
        raw = batch.file(f'archive/{shard:03}.js').read_bytes()
        entries = json.loads(raw[raw.index(b'{'):raw.rindex(b'}')+1])
        for key, subset in group.items():
            records = []
            for api, prod, inj in subset:
                data = zlib.decompress(base64.b64decode(entries[api], validate=True))
                current = [line.decode('ascii').split(',') for line in data.splitlines()
                           if line.split(b',', 7)[6] >= b'2020']
                if (len(current) != prod + inj or sum(len(r) == 19 for r in current) != prod
                        or any(r[1] != api or len(r) not in (16, 19) for r in current)):
                    raise ValueError('Monthly archive / full API mismatch')
                records.extend(current)
            yield key, records


def add(vector, values):
    for i, v in enumerate(values):
        if v is not None:
            vector[i] = (vector[i] or 0) + v


def compact(x, n=5):
    if x is None:
        return None
    v = round(x, n)
    return int(v) if v == int(v) else v


def month(row):
    return int(row[6][:7].replace('-', ''))


def monthly(rows, labels):
    all_months = {}
    pools = collections.defaultdict(dict)
    for r in rows:
        m, inj, est = month(r), len(r) == 16, r[-1] != 'Reported'
        obs = all_months.setdefault(m, [None] * 5 + [0])
        amounts = [float(r[j]) if r[j] else None for j in ((9, 8) if inj else (14, 16, 17))]
        add(obs, [None] * 3 + amounts if inj else amounts)
        obs[5] |= int(est) << int(inj)
        if not inj:
            name = labels.get(tuple(r[2:5]))
            if name:
                x = pools[name].setdefault(m, [None, None, 0])
                add(x, amounts[:2])
                x[2] |= int(est)
    return all_months, pools


def metrics(series, totals=None):
    out = [None, None, 1, 0, None, None, 0]
    for i, at in enumerate((0, 4)):
        if totals is not None:
            out[at] = totals[i]
        else:
            vals = [v[i] for v in series.values() if v[i] is not None]
            if vals:
                out[at] = math.fsum(vals)
        if all(m in series and not (series[m][-1] & 1) and series[m][i] is not None for m in QUARTER):
            out[at+1] = math.fsum(series[m][i] for m in QUARTER)
            out[3 if i == 0 else 6] = 1
    return out


def write_areas(batch, affected, areas, members, grid, agg, cells):
    shards = {}
    for key in sorted(affected):
        old = areas.get(key)
        shard = old[4] if old else '999'
        path = 'areas/' + shard + '.js'
        if path not in shards:
            if old or path in batch.view.baseline or path in batch.view.meta['routes']:
                text = batch.file(path).read_bytes()
                shards[path] = json.loads(text.split(b'{},', 1)[1].strip()[:-2])
            else:
                shards[path] = {}
        rows = members[key]
        def total(i, n):
            vals = [w[i] for w in rows if w[i] is not None]
            return compact(math.fsum(vals), n) if vals else None
        areas[key] = [total(26, 3), total(31, 4), len(rows), sum(w[31] is not None for w in rows), shard]
        shards[path][key] = [[m, *[compact(v) for v in a]] for m, a in sorted(agg[key].items())]
        if key.startswith(('section:', 'town:')):
            for scope in list(grid):
                grid[scope].pop(key, None)
                if not grid[scope]:
                    del grid[scope]
    for (scope, key), vals in sorted(cells.items()):
        grid.setdefault(scope, {})[key] = [compact(x, 6 if i in (1, 5) else 3) for i, x in enumerate(vals)]
    for key in affected:
        if key.startswith(('section:', 'town:')) and members[key]:
            v = grid['|'][key]
            if v[0] != areas[key][0] or v[2:4] != areas[key][2:4]:
                raise ValueError('Grid cohort or volume does not reconcile: ' + key)
    for name, data in shards.items():
        payload = json.dumps(data, separators=(',', ':'), allow_nan=False)
        batch.save(name, ('Object.assign(window.CA_AREAS ||= {},' + payload + ');\n').encode())
    batch.layer('areas', areas)
    batch.save('grid-pools.js', ('window.CAGridPools=' + encode(grid) + ';\n').encode())
    batch.rebuilt.update(areaKeys=sorted(affected), areaShards=sorted(shards), gridCells=len(cells))


def rebuild(batch, wells, meta, edits, observations, sources, changed):
    view = batch.view
    ix = index(batch)
    monthly_changes = {k for k in changed if k.startswith('wellstar-')}
    updated = set()
    if monthly_changes or any(w is None or w[6] != wells[k][6] for k, w in edits.items()):
        import monthly_import
        updated = monthly_import.refresh(batch, ix, wells, edits, observations, sources, monthly_changes)
    injection.refresh(batch, ix, wells, edits, CUTOFF)
    meta['absent'] = sorted({r[0][2:10] for r in ix['apis'] if r[3]+r[4] and r[0][2:10] not in wells})
    affected = set()
    for key, prior in edits.items():
        if key in updated or keys(prior) != keys(wells[key]) or prior and prior[4] != wells[key][4]:
            affected.update(keys(prior) | keys(wells[key]) if key in updated or prior and prior[4] != wells[key][4]
                            else keys(prior) ^ keys(wells[key]))
    members = collections.defaultdict(list)
    targets = collections.defaultdict(set)
    for key, row in wells.items():
        for area in keys(row) & affected:
            members[area].append(row)
            targets[key].add(area)
    roles = {}
    candidates = {k for k, r in wells.items() if r[5] in ('Idle', 'Active') and (r[33] or 0) > 3
                  and r[42] and not re.search('disposal|inject|flood|pressure maintenance|cyclic steam', r[6], re.I)}
    catalog = unpack(batch.file('analysis/catalog.js'), 'analysis/catalog')
    labels = {tuple(v[:3]): v[3] for v in catalog['ids'] if v}
    areas = unpack(view / 'data/areas.js', 'areas')
    grid = assignment(view / 'grid-pools.js')
    cells, agg = {}, collections.defaultdict(dict)
    seen = set()
    for key, records in history(batch, ix, targets.keys() | candidates):
        seen.add(key)
        if key in candidates:
            inj = [r for r in records if len(r) == 16 and r[-1] == 'Reported']
            positive = {r[1] for r in inj if month(r) < CUTOFF and (float(r[8] or 0) > 0 or float(r[9] or 0) > 0)}
            current = {r[5] for r in inj if month(r) == CUTOFF and r[1] in positive}
            if current and any(len(r) == 19 and month(r) == CUTOFF and r[-1] == 'Reported' for r in records):
                roles[key] = '|'.join(sorted(current))
        if key not in targets:
            continue
        w = wells[key]
        series, pools = monthly(records, labels)
        amounts = {'': metrics(series, w[26:28]), **{name: metrics(s) for name, s in pools.items()}}
        for area in targets[key]:
            for m, obs in series.items():
                dest = agg[area].setdefault(m, [None] * 5 + [0, 0])
                add(dest, obs[:5])
                dest[5] |= obs[5]
                dest[6] += 1
            if area.startswith(('section:', 'town:')):
                for name, values in amounts.items():
                    for county in {'', w[4].strip()}:
                        add(cells.setdefault((name + '|' + county, area), [None] * 7), values)
    if seen != targets.keys() | candidates:
        raise ValueError('Missing dependent reporting API')
    if affected:
        write_areas(batch, affected, areas, members, grid, agg, cells)
    if roles != assignment(view / 'data/idle-roles.js'):
        batch.save('data/idle-roles.js', ('window.CAIdleRoles=' + encode(roles) + ';\n').encode())
    batch.rebuilt.update(roleCandidates=len(candidates), currentDualRoles=len(roles),
                         reportingAPIs=len(seen), unmatched=len(ix['unmatched']))
    # Rejoin the reviewed case inputs by API. Preserve the adjudicated case files.
    cases = unpack(view / 'data/federal.js', 'federal')
    screen = assignment(view / 'data/holding-accuracy.js')
    if set(screen['cases']) != {r['id'] for r in cases}:
        raise ValueError('Missing federal case input')
    linked = {}
    for case in cases:
        ids = set(case.get('apis', [])) | set(case.get('reviewApis', []))
        ids.update(r[0][2:10] for r in screen['cases'][case['id']]['completions'])
        linked[case['id']] = [[k, *[wells[k][i] for i in (5, 6, 12, 41, 42)]] for k in sorted(ids) if k in wells]
    batch.rebuilt['verdictInputs'] = linked
    batch.rebuilt['verdictCases'] = len(linked)
