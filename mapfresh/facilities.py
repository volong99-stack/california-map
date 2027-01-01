"""Build one California facility layer from three confirmed service snapshots."""
from collections import defaultdict
import datetime as dt

from changes import features, merge, unpack

SERVICES = {
    'calgem-tanks': ('Tank', 'Tank', 'FacilityTankKey'),
    'calgem-pits': ('Pit/Sump', 'Pit', 'FacilityKey'),
    'calgem-settings': ('Setting', 'Facility', 'FacilityKey')
}
COLUMNS = ('Kind OBJECTID FacilityKey FacilityID FacilityName FacilityStatus OperatorName OperatorCode '
           'LeaseName FieldName District FluidType Volume Capacity InstallDate RemoveDate').split()


def convert(row, definition):
    kind, prefix, key = definition
    attrs, point = row['attributes'], row['geometry']
    x, y = point['x'], point['y']
    if not (-125 < x < -113 and 32 < y < 43):
        raise ValueError('Facility coordinate outside California bounds')
    if not (abs(attrs['Longitude'] - x) < .0001 and abs(attrs['Latitude'] - y) < .0001):
        raise ValueError('Facility point disagrees with agency coordinate fields')
    source = dict(attrs, Kind=kind, FacilityKey=attrs[key])
    for field in ('ID', 'Name', 'Status'):
        source['Facility'+field] = attrs[prefix+field]
    for field in ('OperatorName', 'OperatorCode', 'LeaseName', 'FieldName', 'District'):
        if field not in attrs:
            raise ValueError('Facility schema missing ' + field)
    for field in ('InstallDate', 'RemoveDate'):
        value = attrs.get(field)
        source[field] = (dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc) + dt.timedelta(milliseconds=value)).date().isoformat() if value else ''
    fields = {k: '' if source.get(k) is None else str(source[k]) for k in COLUMNS}
    if not fields['FacilityKey'] or not fields['FacilityID'] or type(source['OBJECTID']) is not int:
        raise ValueError('Missing facility identity')
    return dict(id=kind+' '+fields['OBJECTID'], name=fields['FacilityName'] or fields['FacilityID'],
                y=round(y, 7), x=round(x, 7), **fields)


def identity(row):
    return row['Kind'], row['FacilityKey'], row['FacilityID']


def reconcile(original, proposed, log):
    """Match repeated associations without using a reassignable service locator."""
    groups, fresh = defaultdict(list), defaultdict(list)
    for row in original:
        groups[identity(row)].append(row)
    for row in proposed:
        fresh[identity(row)].append(row)
    result = {r['id']: r for r in original}
    if len(result) != len(original):
        raise ValueError('Duplicate installed facility display ID')
    for business in sorted(groups.keys() | fresh.keys()):
        old, new = groups[business][:], fresh[business][:]
        pairs = []
        # First cancel exact matches, including repeated identical lease rows.
        def same(a, b):
            return all(a[k] == b[k] for k in (*COLUMNS, 'x', 'y') if k != 'OBJECTID')
        for row in new[:]:
            candidate = next((r for r in old if same(r, row)), None)
            if candidate:
                old.remove(candidate)
                new.remove(row)
                pairs.append((candidate, row))
        if old and new:
            if len(groups[business]) == len(fresh[business]) == 1:
                pairs.append((old.pop(), new.pop()))
            else:
                for row in new[:]:
                    matches = [r for r in old if r['LeaseName'] == row['LeaseName']]
                    if len(matches) == 1:
                        pairs.append((matches[0], row))
                        old.remove(matches[0])
                        new.remove(row)
                if {r['LeaseName'] for r in old} & {r['LeaseName'] for r in new}:
                    raise ValueError('Ambiguous repeated facility correction')
        key = '|'.join(business)
        log['absent'].extend(key + '|' + r['id'] for r in old)
        for prev, row in pairs:
            # Keep stable map IDs and URLs keyed separately. A retained row can
            # have the same historical OBJECTID as an unrelated current row.
            row['id'] = prev['id']
            if not row['FacilityName'] and prev['FacilityName']:
                row['name'] = prev['name']
            merged = merge(key + '|' + row['id'], prev, row, log)
            merged['name'] = merged['FacilityName'] or merged['FacilityID']
            result[row['id']] = merged
        for row in new:
            name = row['id']
            n = 1
            while row['id'] in result:
                row['id'] = name + '-' + str(n)
                n += 1
            result[row['id']] = merge(key + '|' + row['id'], None, row, log)
    return list(result.values())


def verify(observations, sources, batch):
    original = unpack(batch.view / 'data/facilities.js', 'facilities')
    rows = []
    for key, definition in SERVICES.items():
        obs = observations.get(key)
        before = [r for r in original if r['Kind'] == definition[0]]
        if not obs or obs.get('noDelta'):
            rows.extend(before)
            continue
        current = [convert(f, definition) for f in features(obs, batch.stage)]
        log = batch.log(sources[key], obs)
        rows.extend(reconcile(before, current, log))
        if obs.get('limited'):
            log['scope'] = obs['scope']
            log['absent'] = [k for k in log['absent'] if k.split('|')[1] in set(obs['selection'])]
    if len({r['id'] for r in rows}) != len(rows) or len(rows) < len(original):
        raise ValueError('Duplicate display ID or loss of installed associations')
    if rows != original:
        batch.layer('facilities', rows)
    batch.rebuilt['facilities'] = len(rows)
