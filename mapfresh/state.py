"""California survey and notice adapters. Surface API is distinct from completion API."""
import csv
import datetime as dt
from collections import Counter, defaultdict
import io
import hashlib
import json
import math
import re

from changes import features, merge, union, unpack
from version import encode
import reporting

SERVICES = {'calgem-wells', 'calgem-permits', 'calgem-fields'}
NOTICE_FIELDS = ('API OBJECTID NoticePermitNumber NoticeDated NoticeDateDetermination NoticeStatus '
                 'NoticeType WellDesignation LeaseName WellNumber WellType WellTypeLabel OperatorName '
                 'OperatorCode FieldName FieldCode AreaName AreaCode WellisConfidential District County '
                 'BaseMeridian Township Range Section').split()
WELL_FIELDS = ('WellDesignation CountyName WellStatus WellTypeLabel OperatorName FieldName AreaName '
               'SpudDate isDirectionallyDrilled BaseMeridian Township Range Section LeaseName WellNumber '
               'OperatorCode District isConfidential OBJECTID GISSource inHPZ Place').split()


def text(x):
    return '' if x is None else str(x)


def point(f):
    a, g = f['attributes'], f['geometry']
    x, y = g['x'], g['y']
    if (not re.fullmatch(r'04[0-9]{8}', a['API']) or not (-125 < x < -113 and 32 < y < 43)
            or type(a['OBJECTID']) is not int):
        raise ValueError('Invalid California surface API, locator or point')
    return a, a['API'][2:], round(x, 7), round(y, 7)


def notice(f):
    a, api, x, y = point(f)
    r = {k: text(a[k]) for k in NOTICE_FIELDS}
    if not re.fullmatch(r'[0-9]+(?:-[0-9]+)?', r['NoticePermitNumber']) or not r['NoticeStatus'].strip():
        raise ValueError('Invalid issued notice')
    for k in ('NoticeDated', 'NoticeDateDetermination'):
        if a[k] is not None:
            r[k] = (dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc) +
                    dt.timedelta(milliseconds=a[k])).date().isoformat()
    return dict(id=r['NoticePermitNumber'], name=r['WellDesignation'], y=y, x=x, API8=api, **r)


def surface(f):
    a, api, x, y = point(f)
    v = {k: text(a[k]) for k in WELL_FIELDS}
    spud = v['SpudDate']
    if spud:
        spud = dt.datetime.strptime(spud, '%m/%d/%Y').date().isoformat()
    if not v['WellStatus'].strip() or not v['WellTypeLabel'].strip():
        raise ValueError('Missing WellSTAR classification')
    town = ' '.join(v[k].strip() for k in ('BaseMeridian', 'Township', 'Range'))
    return [api, v['WellDesignation'], x, y, v['CountyName'], v['WellStatus'], v['WellTypeLabel'],
            v['OperatorName'], v['FieldName'], v['AreaName'], spud, '', v['isDirectionallyDrilled'],
            town, v['Section'], v['LeaseName'], v['WellNumber'], v['OperatorCode'], v['District'],
            v['isConfidential'], a['OBJECTID'], v['GISSource'], v['inHPZ'], v['Place']]


def oilfield(f):
    a, g = f['properties'], f['geometry']
    if g['type'] not in ('Polygon', 'MultiPolygon') or not a['NAME'] or not a['FIELD_CODE']:
        raise ValueError('Invalid CalGEM field')
    rings = g['coordinates'] if g['type'] == 'Polygon' else [r for p in g['coordinates'] for r in p]
    if not rings or any(len(r) < 4 or r[0] != r[-1] or
                        any(not (-125 < x < -113 and 32 < y < 43) for x, y in r) for r in rings):
        raise ValueError('Invalid CalGEM field geometry')
    return dict(id=str(a['OBJECTID']), name=a['NAME'], code=a['FIELD_CODE'],
                district=a['District'], acres=a['AREA_ACRE'], g=rings)


def assignment(path):
    return json.loads(path.read_bytes().split(b'=', 1)[1].strip().rstrip(b';'))


def csv_bytes(rows, newline):
    buf = io.StringIO(newline='')
    csv.writer(buf, lineterminator=newline).writerows(rows)
    return buf.getvalue().encode()


def indexes(batch, meta, wells, jurisdictions):
    cols = meta['columns']
    for k in ('county', 'field', 'type', 'status', 'directional'):
        i = cols.index(k)
        meta[k] = Counter(r[i] for r in wells)
    meta['pools'] = Counter(pt[-1] for r in wells for pt in r[25] or [] if pt[-1])
    meta['jurisdiction'] = Counter(jurisdictions.get(r[0], [None, 'Unresolved'])[1] for r in wells)
    meta.update(rows=len(wells), parts=math.ceil(len(wells) / 50000),
                history=sum(r[34] is not None for r in wells), startup=sum(bool(r[32]) for r in wells),
                idle=sum((r[33] or 0) > 3 and r[5] in ('Idle', 'Active') for r in wells))
    batch.save('data/meta.js', ('window.CA_META=' + encode(meta) + ';\n').encode())
    sub = assignment(batch.view / 'sublayers/inventory.js')
    sub.update(status=Counter('Cancelled' if r[5] == 'Canceled' else r[5] for r in wells),
               type=meta['type'], direction=Counter('H' if 'horizontal' in r[6].lower() else 'D' if r[12] == 'Y' else
                                                  r[12] or 'â€” not recorded â€”' for r in wells))
    batch.save('sublayers/inventory.js', ('window.NMSublayerInventory=' +
               json.dumps(sub, ensure_ascii=False, indent=1) + ';\n').encode())
    by_county = defaultdict(list)
    for row in wells:
        by_county[row[4]].append(row)
    header = (batch.view / 'counts-by-county.csv').read_text('utf8').splitlines()[0].split(',')
    header.extend(sorted(meta['status'].keys() - set(header[4:])))
    counts = [header]
    monthly = [(batch.view / 'monthly-by-county.csv').read_text('utf8').splitlines()[0].split(',')]
    for name, rows in [*sorted(by_county.items()), ('Total', wells)]:
        c = Counter(r[5] for r in rows)
        counts.append([name, len(rows), len(rows), 0, *[c[k] for k in header[4:]]])
        if name == 'Total':
            break
        def total(i):
            v = [r[i] for r in rows if r[i] is not None]
            return round(math.fsum(v), 3) if v else ''
        monthly.append([name, len(rows), sum(r[34] is not None for r in rows),
                        sum(bool(r[34]) for r in rows), sum(bool(r[35]) for r in rows),
                        *[sum(r[i] is not None for r in rows) for i in (41, 42, 32, 31)],
                        sum((r[33] or 0) > 0 for r in rows),
                        sum((r[33] or 0) >= 4 and r[5] in ('Active', 'Idle') for r in rows),
                        sum(bool(r[40]) for r in rows), *map(total, range(26, 31))])
    batch.save('counts-by-county.csv', csv_bytes(counts, '\r\n'))
    batch.save('monthly-by-county.csv', csv_bytes(monthly, '\n'))
    batch.rebuilt.update(wells=len(wells), idleGate=meta['idle'], history=meta['history'],
                         byCounty=len(by_county), wellParts=meta['parts'])


def contains(rings, x, y):
    inside = False
    for ring in rings:
        x0, y0 = ring[-1][:2]
        for point in ring:
            x1, y1 = point[:2]
            if (y1 > y) != (y0 > y) and x < (x0-x1)*(y-y1)/(y0-y1)+x1:
                inside = not inside
            x0, y0 = x1, y1
    return inside


def verify(observations, sources, batch, changed):
    view = batch.view
    def read(k):
        return features(observations[k], batch.stage)

    def revision(k):
        return batch.log(sources[k], observations[k])

    meta = assignment(view / 'data/meta.js')
    if 'calgem-fields' in changed:
        before = unpack(view / 'data/field.js', 'field')
        def business(r):
            return r['code'] + '|' + r['name']
        display = {business(r): r['id'] for r in before}
        prior = {business(r): r for r in before}
        shapes = meta.setdefault('fieldShapes', {})
        used = set(display.values())
        def fields():
            for f in read('calgem-fields'):
                row = oilfield(f)
                key = business(row)
                oid = row['id']
                fingerprint = hashlib.sha256(encode(row['g']).encode()).hexdigest()
                if shapes.get(key) == fingerprint and key in prior:
                    row['g'] = prior[key]['g']
                shapes[key] = fingerprint
                if key in display:
                    row['id'] = display[key]
                else:
                    n = 0
                    while row['id'] in used:
                        n += 1
                        row['id'] = oid + '-' + str(n)
                    used.add(row['id'])
                yield row
        log = revision('calgem-fields')
        rows = union(before, fields(), business, log, ())
        if observations['calgem-fields'].get('limited'):
            # The detail read intentionally excludes every key already present.
            log['absent'] = []
        batch.layer('field', rows)
        batch.rebuilt['fields'] = len(rows)

    permits = unpack(view / 'data/permits.js', 'permits')
    if 'calgem-permits' in changed:
        permits = union(permits, map(notice, read('calgem-permits')), lambda r: r['id'],
                        revision('calgem-permits'))
        if observations['calgem-permits'].get('limited'):
            batch.revisions['calgem-permits']['absent'] = []
        batch.layer('permits', permits)
    approved = defaultdict(str)
    for n in permits:
        if n['NoticeStatus'] == 'Approved':
            approved[n['API8']] = max(approved[n['API8']], n['NoticeDateDetermination'])

    meta['fields'] = len(unpack(batch.file('data/field.js'), 'field'))
    columns = meta['columns']
    wells = {}
    for part in range(meta['parts']):
        name = 'well' + str(part)
        for row in unpack(view / ('data/' + name + '.js'), name):
            if len(row) != len(columns) or row[0] in wells:
                raise ValueError('Invalid installed well row')
            wells[row[0]] = row
    if len(wells) != meta['rows']:
        raise ValueError('Incomplete installed well index')
    edits, seen = {}, set()
    if 'calgem-wells' in changed:
        log = revision('calgem-wells')
        meta['asOf'] = observations['calgem-wells']['checked'][:10]
        for f in read('calgem-wells'):
            new = surface(f)
            key = new[0]
            if key in seen:
                raise ValueError('Duplicate surface API')
            seen.add(key)
            old = wells.get(key)
            if old is not None:
                new[11] = old[11]
                if len(new[13].split()) != 3:
                    new[13] = old[13]
                if new == old[:24]:
                    continue
            result = merge(key, dict(zip(columns, old)) if old else None,
                           dict(zip(columns, new)), log, ('oid',))
            if old is None:
                result['surface'] = 'Undetermined'
            row = [result.get(k) for k in columns]
            if not old or row[:20] != old[:20] or row[21:] != old[21:]:
                edits[key] = old
            wells[key] = row
        log['absent'] = [] if observations['calgem-wells'].get('limited') else sorted(wells.keys() - seen)

    latest = {}
    for key, row in wells.items():
        value = approved.get(key, '')
        if row[11] != value:
            latest[key] = [row[11], value]
            row[11] = value
    if latest:
        batch.rebuilt['approvedDates'] = latest
    batch.rebuilt.update(notices=len(permits), approvedAPIs=len(approved),
                         unmatchedNotices=sum(p['API8'] not in wells for p in permits))
    jurisdictions = unpack(view / 'data/jurisdiction.js', 'jurisdiction')
    moved = {k for k, old in edits.items() if old is None or wells[k][2:4] != old[2:4]}
    if moved:
        polygons = unpack(view / 'data/surface.js', 'surface')
        for key in moved:
            w = wells[key]
            x, y = w[2:4]
            labels = {r['category'] for r in polygons if contains(r['g'], x, y)}
            label = next(iter(labels)) if len(labels) == 1 else 'Undetermined'
            if key not in jurisdictions or jurisdictions[key][0] != label:
                jurisdictions[key] = [label, 'Unresolved']
                w[24] = label
        if jurisdictions != unpack(view / 'data/jurisdiction.js', 'jurisdiction'):
            batch.layer('jurisdiction', jurisdictions)
    reporting.rebuild(batch, wells, meta, edits, observations, sources, changed)
    rows = list(wells.values())
    indexes(batch, meta, rows, jurisdictions)
    for pos in range(0, len(rows), 50000):
        batch.layer('well' + str(pos // 50000), rows[pos:pos+50000])
