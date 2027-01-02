"""Supplement WellSTAR's 2020+ volume dates with the map's OG110B evidence."""
import base64
import calendar
from collections import defaultdict
import json
import zlib

from version import encode

LAYER = 'data/injection-activity.js'
DEDICATED = {'Water Disposal', 'Gas Disposal', 'Injection', 'Air Injection',
             'Pressure Maintenance', 'Steamflood', 'Waterflood'}


def serial(ym):
    return ym // 100 * 12 + ym % 100


def evidence(rows, cutoff):
    """Read every completion. A positive on any row wins over zero filings."""
    last = 0
    reported = volume = mixed = False
    zeros, uncertain = set(), set()
    for r in rows:
        date = r[6][:10]
        ym = int(date[:7].replace(b'-', b''))
        if r[0] == b'OG110':
            # A dedicated surface label can conceal a current producer or cyclic
            # completion. Preserve its previous screen, including zero filings.
            if (serial(ym) > serial(cutoff) - 4 and r[-1] == b'Reported'
                    and r[5] in (b'OG', b'DG', b'G', b'SC', b'GS', b'MP')):
                mixed = True
            continue
        if r[0] != b'OG110B' or len(r) != 16 or r[-1] not in (b'Reported', b'Estimated'):
            raise ValueError('Unexpected injection row')
        has_volume = float(r[8] or 0) > 0 or float(r[9] or 0) > 0
        if has_volume or float(r[10] or 0) > 0:
            if ym >= last:
                if int(date[8:10]) != calendar.monthrange(ym // 100, ym % 100)[1]:
                    raise ValueError('Expected month-end injection date')
                if ym > last:
                    last, reported, volume = ym, False, False
                reported |= r[-1] == b'Reported'
                volume |= has_volume
        elif not last and ym <= cutoff:
            # Only needed for a well with no positive in the entire archive.
            if r[-1] == b'Reported' and all(v and float(v) == 0 for v in r[8:11]):
                zeros.add(serial(ym))
            else:
                uncertain.add(serial(ym))
    item = {}
    if last:
        item['last'] = last
        if not reported:
            item['estimated'] = True
        if not volume:
            item['daysOnly'] = True
    else:
        lower = 0
        while serial(cutoff) - lower in zeros and serial(cutoff) - lower not in uncertain:
            lower += 1
        if lower:
            item['minimum'] = lower
    if mixed:
        item['mixed'] = True
    return item


def supplement(file, ix, wells, wanted, cutoff):
    """Emit only evidence missing from the well parts. Never modify source rows."""
    shards = defaultdict(lambda: defaultdict(list))
    for api, old_p, old_i, new_p, new_i in ix['apis']:
        key = api[2:10]
        if key in wanted and wells[key][6] in DEDICATED and wells[key][5] in ('Active', 'Idle'):
            shards[int(api[7:10]) % 256][key].append((api, old_p + new_p, old_i + new_i))
    result = {}
    for shard, group in sorted(shards.items()):
        raw = file(f'archive/{shard:03}.js').read_bytes()
        entries = json.loads(raw[raw.index(b'{'):raw.rindex(b'}')+1])

        def records(completions):
            for api, prod, inj in completions:
                data = zlib.decompress(base64.b64decode(entries[api], validate=True))
                counts = [0, 0]
                for line in data.splitlines():
                    row = line.split(b',')
                    if row[1] != api.encode('ascii'):
                        raise ValueError('Completion mismatch in injection history')
                    counts[row[0] == b'OG110B'] += 1
                    yield row
                if counts != [prod, inj]:
                    raise ValueError('Incomplete completion history')

        for key, completions in group.items():
            item = evidence(records(completions), cutoff)
            # lastInj already includes both reported and estimated volumes.
            if item.get('last') == wells[key][38]:
                item.pop('last', None)
                item.pop('estimated', None)
            if item:
                result[key] = item
    return result


def payload(items):
    return ('window.CAInjectionActivity=' + encode(items) + ';\n').encode()


def refresh(batch, ix, wells, edits, cutoff):
    wanted = {key for key, prior in edits.items()
              if wells[key][6] in DEDICATED or prior and prior[6] in DEDICATED}
    if not wanted:
        return
    original = (batch.view / LAYER).read_bytes()
    items = json.loads(original.split(b'=', 1)[1].strip().rstrip(b';'))
    for key in wanted:
        items.pop(key, None)
    items.update(supplement(batch.file, ix, wells, wanted, cutoff))
    data = payload(items)
    if data != original:
        batch.save(LAYER, data)
