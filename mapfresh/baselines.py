"""Source membership of the reviewed reference layers, pinned by installed.json.

The installed projections can omit unlocated records, collapse whitespace or
discard source IDs. Keep the original MLRS serials and lossless inclusive ID
ranges from the exact input tables. OIDs here describe boundary/register
membership only. They do not identify a facility or prove any field current.
"""
from functools import lru_cache
import gzip
import hashlib
import json

from arcgis import _encode
from version import public_file


def field(k):
    return 'CSE_NR' if k.startswith('mlrs-') else 'OBJECTID'


def key(k, value):
    if field(k) == 'CSE_NR':
        if not isinstance(value, str) or not value.strip():
            raise ValueError('Missing MLRS serial')
        return value
    if type(value) is not int:
        raise ValueError('Invalid ArcGIS reference ID')
    return str(value)


def scope(source):
    names = ('url', 'where', 'geometry', 'geometries', 'geometryType', 'spatialRel',
             'inSR', 'reportingKeys', 'count', 'sha256', 'idsSha256')
    selection = {name: source[name] for name in names if name in source}
    if source['id'] == 'blm-native-sma':
        selection.setdefault('where', "ADMIN_ST='CA'")
    return selection


@lru_cache(maxsize=1)
def _manifest(payload):
    return json.loads(gzip.decompress(payload))


def keys(source):
    """Return a new sorted key list only for the registered installed selection."""
    k = source['id']
    baseline = _manifest(public_file('mapfresh/reference-keys.json.gz').read_bytes()).get(k)
    if not baseline or baseline['scope'] != scope(source) or baseline['field'] != field(k):
        raise ValueError('No matching installed reference index for ' + k)
    if field(k) == 'OBJECTID':
        ids = [n for lo, hi in baseline['ranges'] for n in range(lo, hi + 1)]
        if hashlib.sha256(_encode(ids)).hexdigest() != baseline['idsSha256']:
            raise ValueError('Installed reference IDs failed readback for ' + k)
        entries = [key(k, n) for n in ids]
    else:
        entries = [key(k, serial) for serial in baseline['serials']]
    if len(entries) != baseline['count'] or len(set(entries)) != len(entries):
        raise ValueError('Invalid installed reference index for ' + k)
    return sorted(entries)
