"""Lightweight agency membership checks, independent of the record update path."""
import hashlib
import json
from urllib.parse import parse_qs, urlsplit

import arcgis
import baselines
import changes
import pull_store
from version import now


def supports(source):
    # Some pinned exports are queries, including three pages of the same register.
    return (source['kind'] == 'arcgis' or source['id'] == 'blm-native-sma' or
            (source['kind'] == 'file' and urlsplit(source['url']).path.endswith('/query')))


def layer(source):
    parts = urlsplit(source['url'])
    if parts.scheme != 'https':
        raise ValueError('Expected an HTTPS agency layer')
    entry = dict(source, url=parts._replace(query='').geturl().removesuffix('/query'))
    if source['id'] == 'blm-native-sma':
        entry['where'] = "ADMIN_ST='CA'"
    elif parts.query:
        args = parse_qs(parts.query, strict_parsing=True)
        entry['where'] = args['where'][0]
        entry['format'] = args['f'][0]
        entry['noGeometry'] = args.get('returnGeometry') == ['false']
        if 'resultOffset' in args:
            if args['orderByFields'] != ['OBJECTID']:
                raise ValueError('No deterministic order for registry page')
            entry['offset'] = int(args['resultOffset'][0])
            entry['limit'] = int(args['resultRecordCount'][0])
    return entry


def fields(k):
    return 'FIELD_CODE,NAME' if k == 'calgem-fields' else baselines.field(k)


def business(k, attrs):
    if k != 'calgem-fields':
        return baselines.key(k, attrs[fields(k)])
    values = [attrs['FIELD_CODE'], attrs['NAME']]
    if not all(isinstance(x, str) and x.strip() and '|' not in x for x in values):
        raise ValueError('Invalid field code or name')
    return '|'.join(values)


def installed(source, view):
    if source['id'] != 'calgem-fields':
        return baselines.keys(source)
    return sorted(business(source['id'], dict(FIELD_CODE=r['code'], NAME=r['name']))
                  for r in changes.unpack(view / 'data/field.js', 'field'))


def listing(entry):
    """Only count, IDs and, where needed, the agency business key. No shapes."""
    k = entry['id']
    query = entry['url'] + '/query'
    filters = arcgis._filters(entry)
    ids = arcgis._census(query, filters, 'OBJECTID', allow_empty=True)
    if 'offset' in entry:
        start = entry['offset']
        ids = ids[start:start + entry['limit']]
    if fields(k) == 'OBJECTID':
        return {baselines.key(k, oid): oid for oid in ids}
    selected = 'OBJECTID,' + fields(k)
    options = dict(f='json', returnGeometry='false', outFields=selected)
    locators = {}
    for start in range(0, len(ids), 2000):
        page = arcgis._page(query, filters, 'OBJECTID', ids[start:start+2000],
                            options, set(selected.split(',')))
        for line in page.splitlines():
            attrs = json.loads(line)['attributes']
            key = business(k, attrs)
            if key in locators:
                raise ValueError('Duplicate source business key')
            locators[key] = attrs['OBJECTID']
    if len(locators) != len(ids):
        raise ValueError('Incomplete agency key listing')
    return locators


def fingerprint(keys):
    return hashlib.sha256(arcgis._encode(keys)).hexdigest()


def keep(source, view, locators):
    """Each event stands alone, including the installed side at time of check."""
    k = source['id']
    before = installed(source, view)
    if before != sorted(set(before)):
        raise ValueError('Invalid installed key index')
    keys = sorted(locators)
    ids = [locators[key] for key in keys]
    installed_keys = set(before)
    missing = sorted(locators.keys() - installed_keys)
    retained = sorted(installed_keys - locators.keys())
    summary = dict(field=fields(k), count=len(keys), installedCount=len(before),
                   missing=len(missing), retained=len(retained), sha256=fingerprint(keys),
                   installedSha256=fingerprint(before), locatorsSha256=fingerprint(ids))
    record = dict(source=k, checked=now(), edition=view.meta['id'], index=summary,
                  keys=keys, missing=missing, retained=retained,
                  objectIds=ids)
    event = pull_store.CURRENT.get()
    path = event.folder / 'index.json'
    pull_store.write(path, record)
    if json.loads(path.read_bytes()) != record:
        raise ValueError('Kept key index failed readback')
    event.info['index'] = summary
    return summary


def reconcile(source, view, stage):
    """Use the kept listing, never a scan of the reference data or an old gap list."""
    event = pull_store.CURRENT.get()
    k = source['id']
    kept = json.loads((event.folder / 'index.json').read_bytes())
    keys = kept['keys']
    ids = kept['objectIds']
    if (kept['source'] != k or kept['edition'] != view.meta['id'] or
            kept['index'] != event.info['index'] or kept['index']['sha256'] != fingerprint(keys)
            or kept['index']['locatorsSha256'] != fingerprint(ids)
            or sorted(set(keys)) != keys or len(keys) != len(ids) or len(set(ids)) != len(ids)
            or any(type(oid) is not int for oid in ids)):
        raise ValueError('Invalid saved reconciliation index')
    locators = dict(zip(keys, ids))
    missing = sorted(locators.keys() - set(installed(source, view)))
    wanted = sorted(locators[key] for key in missing)
    pull_store.write(event.folder / 'selection.json', dict(keys=missing, objectIds=wanted))
    if not wanted:
        return {}
    # Resolve the selected keys through the locators in this run's listing.
    # The collector verifies counts, ordered membership and two identical reads.
    entry = layer(source)
    where = entry.get('where') or '1=1'
    entry['reportingKeys'] = [
        f"({where}) AND OBJECTID IN (" + ','.join(map(str, wanted[i:i+64])) + ')'
        for i in range(0, len(wanted), 64)]
    result = arcgis.collect(entry, stage)
    actual = {}
    for feature in changes.features(result, stage):
        attrs = feature.get('attributes') or feature['properties']
        actual[business(k, attrs)] = attrs['OBJECTID']
    if result['count'] != len(wanted) or actual != {key: locators[key] for key in missing}:
        raise ValueError('Selected keys moved between listing and detail read')
    return dict(result, limited=True, scope=dict(indexSha256=kept['index']['sha256'],
                                                 missingKeysFetched=len(wanted)))


def check(source, stage, view, full):
    index = keep(source, view, listing(layer(source)))
    detail = reconcile(source, view, stage) if full else {}
    reason = 'No reliable edit signal. Count and key index only.'
    if source['id'] != 'calgem-fields':
        reason = ('No reliable edit signal. ' +
                  ('Missing records kept for review. ' if detail else 'Count and key index only. ') +
                  ('Federal freeze. Zero rows applied.' if source['id'].startswith('mlrs-')
                   else 'Reviewed reference layer retained.'))
    elif detail:
        reason = None  # Only this indexed layer has an approved additive adapter.
    return dict(checked=now(), count=index['count'], index=index, flag=reason) | detail
