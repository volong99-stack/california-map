"""Build one California facility layer from three confirmed service snapshots."""
import base64
from collections import Counter
import datetime as dt
import gzip
import json
import os
from pathlib import Path
import re

from version import digest, physical_stage

SERVICES = {
    'calgem-tanks': ('Tank', 'Tank', 'FacilityTankKey'),
    'calgem-pits': ('Pit/Sump', 'Pit', 'FacilityKey'),
    'calgem-settings': ('Setting', 'Facility', 'FacilityKey')
}
COLUMNS = ('Kind OBJECTID FacilityKey FacilityID FacilityName FacilityStatus OperatorName OperatorCode '
           'LeaseName FieldName District FluidType Volume Capacity InstallDate RemoveDate').split()


def unpack(path):
    match = re.fullmatch(rb'CAdata\("facilities","([A-Za-z0-9+/=]+)"\);\s*', path.read_bytes())
    if not match:
        raise ValueError('Unrecognized installed facility format')
    return json.loads(gzip.decompress(base64.b64decode(match[1], validate=True)))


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


def reconcile(original, proposed):
    # ArcGIS OBJECTID is a row locator that can be reassigned on republish.
    # The agency business key is sometimes repeated for multiple lease rows.
    # In those groups require the entire multiset, including multiplicity,
    # geometry and all displayed attributes, except for the row locators.
    keys = Counter(map(identity, original))
    if keys != Counter(map(identity, proposed)):
        raise ValueError('Facility identity or multiplicity changed')
    def repeated(rows):
        return Counter(tuple(row[f] for f in [*COLUMNS, 'name', 'x', 'y'] if f != 'OBJECTID')
                       for row in rows if keys[identity(row)] > 1)
    if repeated(original) != repeated(proposed):
        raise ValueError('Ambiguous facility association changed')


def verify(observations, sources, view, stage):
    stage = physical_stage(stage)
    original = unpack(view / 'data/facilities.js')
    old = {r['id'] for r in original}
    if len(old) != len(original):
        raise ValueError('Duplicate installed facility key')
    rows, counts, seen = [], {}, set()
    for key, definition in SERVICES.items():
        obs, source = observations[key], sources[key]
        path = Path(obs['path'])
        if path.resolve(strict=True) != path or not path.is_relative_to(stage) or digest(path) != obs['sha256']:
            raise ValueError('Untrusted staged data')
        if (obs['fullReads'] != 2 or obs['count'] != source['count']
                or obs['idsSha256'] != source['idsSha256']):
            raise ValueError('Facility membership changed. Full rebuild required.')
        before = len(rows)
        with path.open('rb') as stream:
            for line in stream:
                row = convert(json.loads(line), definition)
                id = row['id']
                if id in seen or id not in old:
                    raise ValueError('Duplicate or unmatched facility ID')
                seen.add(id)
                rows.append(row)
        counts[definition[0]] = len(rows) - before
        if counts[definition[0]] != source['count']:
            raise ValueError('Facility count mismatch')
    reconcile(original, rows)
    if seen != old or rows == original:
        raise ValueError('No complete, changed map projection to install. Review upstream differences.')
    payload = json.dumps(rows, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
    output = stage / 'facilities.js'
    with output.open('xb') as wrapper:
        wrapper.write(b'CAdata("facilities","' + base64.b64encode(gzip.compress(payload, mtime=0)) + b'");\n')
        wrapper.flush()
        os.fsync(wrapper.fileno())
    if unpack(output) != rows:
        raise ValueError('Facility output failed full readback')
    return output, counts
