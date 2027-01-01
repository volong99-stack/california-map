"""Small change probes. A projected census is never proof of a full-layer match."""
from collections import Counter
import datetime as dt
import json
from pathlib import Path
import re
from urllib import request

import arcgis
import changes
import facilities
import pull_store
from version import digest, now

PROBE = {
    'calgem-permits': ('NoticePermitNumber', 'API,NoticeStatus,NoticeDateDetermination'),
    'calgem-wells': ('API', 'WellStatus,WellTypeLabel,isDirectionallyDrilled,SpudDate,GISSource'),
    'calgem-settings': ('FacilityKey', 'FacilityID,FacilityStatus,LeaseName'),
    'calgem-tanks': ('FacilityTankKey', 'TankID,TankStatus,LeaseName'),
    'calgem-pits': ('FacilityKey', 'PitID,PitStatus,LeaseName')
}


def original(view, k):
    if k == 'calgem-permits':
        for r in changes.unpack(view / 'data/permits.js', 'permits'):
            yield r['id'], (r['API'], r['NoticeStatus'], r['NoticeDateDetermination'], r['x'], r['y'])
    elif k == 'calgem-wells':
        meta = json.loads((view / 'data/meta.js').read_bytes().split(b'=', 1)[1].strip()[:-1])
        for i in range(meta['parts']):
            name = 'well' + str(i)
            for r in changes.unpack(view / ('data/' + name + '.js'), name):
                yield '04' + r[0], (r[5], r[6], r[12], r[10], r[21], r[2], r[3])
    else:
        kind = facilities.SERVICES[k][0]
        for r in changes.unpack(view / 'data/facilities.js', 'facilities'):
            if r['Kind'] == kind:
                yield r['FacilityKey'], (r['FacilityID'], r['FacilityStatus'], r['LeaseName'], r['x'], r['y'])


def signature(k, f):
    a = f['attributes']
    key, fields = PROBE[k]
    v = ['' if a[n] is None else str(a[n]) for n in fields.split(',')]
    if k == 'calgem-wells':
        if v[3]:
            v[3] = dt.datetime.strptime(v[3], '%m/%d/%Y').date().isoformat()
    else:
        if k == 'calgem-permits' and v[2]:
            v[2] = (dt.date(1970, 1, 1) + dt.timedelta(milliseconds=int(v[2]))).isoformat()
    v.extend(round(f['geometry'][axis], 7) for axis in ('x', 'y'))
    return str(a[key]), tuple(v)


def spatial(source, stage, view):
    k = source['id']
    col, fields = PROBE[k]
    probe = dict(source, fields='OBJECTID,' + col + ',' + fields, noGeometry=False)
    census = arcgis.collect(probe, stage)
    event = pull_store.CURRENT.get()
    scope = dict(fields=probe['fields'], geometry=not probe['noGeometry'], count=census['count'],
                 projection=event.put(Path(census['path'])), ids=event.put(Path(census['idPath'])))
    # Compare multiset multiplicity on physical facility keys, not service locators.
    prior = Counter(original(view, k))
    current = Counter(signature(k, f) for f in changes.features(census, stage))
    keys = sorted({key for key, _ in (current - prior)})
    scope.update(changedGroups=len(keys), omittedOrRevised=sum((prior-current).values()))
    pull_store.write(event.folder / 'projection.json', scope)
    if not keys:
        return dict(census, limited=True, scope=scope, noDelta=True)
    if any(not re.fullmatch(r'[0-9-]+', val) for val in keys):
        raise ValueError('Invalid agency change key')
    literals = keys if k in facilities.SERVICES else ["'" + key + "'" for key in keys]
    clauses = [col + ' IN (' + ','.join(literals[i:i+85]) + ')' for i in range(0, len(keys), 85)]
    delta = arcgis.collect(dict(source, reportingKeys=clauses), stage)
    requested = set(keys)
    found = Counter(signature(k, f) for f in changes.features(delta, stage))
    if found != Counter({pair: n for pair, n in current.items() if pair[0] in requested}):
        raise ValueError('Changed partition moved between projection and detail read')
    return dict(delta, limited=True, scope=scope, selection=keys)


def partition(source, stage, pin, collect, headers):
    # Strong validators are pinned only after a verified body. A HEAD response
    # cannot establish the original content of an unknown partition.
    req = request.Request(source['url'], headers=headers, method='HEAD')
    response, hdr = pull_store.transfer(req, 45)
    tag = hdr.get('ETag')
    if response['code'] != 200 or response['finalUrl'] != source['url'] or not tag or tag.startswith('W/'):
        raise ValueError('No strong agency partition validator and no count/IDs query for this file.')
    if tag == pin.get('etag') and int(hdr.get('Content-Length', '-1')) == pin.get('bytes'):
        return dict(sha256=pin['sha256'], etag=tag, bytes=pin['bytes'], checked=now(),
                    modified=hdr.get('Last-Modified'), count=pin.get('count'), validatorOnly=True, noDelta=True)
    if not pin.get('etag'):
        raise ValueError('No verified partition baseline. Use full reconciliation.')
    o = collect(source, stage)
    if o.get('etag') != tag:
        raise ValueError('Agency partition changed during transfer')
    return o
