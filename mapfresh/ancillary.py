"""Refresh independent MLRS display attributes without changing geometry or joins."""
import base64
import datetime as dt
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import urllib.parse

from arcgis import _encode, physical_stage
from version import digest

# SHA-256 over [OBJECTID, exact CSE_NR, source geometry] in OBJECTID order.
# A source polygon may have needed repair for display. Reuse those verified
# rings only for a byte-equivalent geometry sequence, including nulls.
GEOMETRY = {
    "claims": "12bec0d7e14f4a3ddeb65c5b807b02927bbb67eb72ff05f32894ed0a5df02ff3",
    "row": "cac4e188fdc9a919966a90b5b614a9ec258e29dfaacd98646c6e3c321a6a9804",
    "materials": "ce02917fbf7c94370d41682068cfa66a20d78d7e12f7ea8e53a6a004cc1fe5f2",
    "nonenergy": "df09e2820c14187a158f68926fc728460ded7c9e71dc838d6837f2d7751309a1",
    "acquisitions": "53f24a0b2302861959f14ef3c3dcb98c521268c390df8bc08eec2aa3d37c6238",
    "lua": "1e23a32ae61324781f6fc0f45d99416e739b50980b9424f054d71b3f6fe5c2c5",
    "plans": "0444ebbeb8645b9d2f9a2f07088238e01511e45be233b32c9ad660f04dedf2cb",
    "notices": "6c05ad05580e48e3b3a9d3469939720cb8e0586b987253307e440b399cc9c8d6"
}
# Geometry for these full feeds lives in pinned GeoJSON collections. A true
# marker in the display attributes joins one published shape by exact serial.
INVENTORY = {'mlrs-row', 'mlrs-materials', 'mlrs-nonenergy', 'mlrs-lua'}
SERVICES = {'mlrs-' + k: k for k in GEOMETRY}


def unpack(path, name):
    wrapper = rb'CAdata\("' + name.encode() + rb'","([A-Za-z0-9+/=]+)"\);\s*'
    match = re.fullmatch(wrapper, path.read_bytes())
    if not match:
        raise ValueError('Invalid MLRS map layer')
    return json.loads(gzip.decompress(base64.b64decode(match[1], validate=True)))


def text(value):
    return ' '.join(str(value or '').split())


def date(value):
    if value is None:
        return ''
    return (dt.date(1970, 1, 1) + dt.timedelta(milliseconds=value)).isoformat()


def project(feature, old, source):
    p = feature['properties']
    raw = p['CSE_NR']
    serial = text(raw)
    status = text(p['CSE_DISP'])
    acres = p['RCRD_ACRS']
    inventory = source['id'] in INVENTORY
    if not serial or serial != old['id'] or not status or (not inventory and status.lower() == 'closed'):
        raise ValueError('Unexpected MLRS identity or disposition')
    if inventory and (raw != serial or p['CSE_DISP'] != old['disp'] or old['status'] != old['disp']
                      or text(p['BLM_PROD']) != old['product'] or text(p['CSE_TYPE_NR']) != old.get('typeCode', '')):
        raise ValueError('Inventory key, product or disposition changed. Rebuild the coverage tables and index.')
    if acres is not None and (type(acres) not in (float, int) or not math.isfinite(acres) or acres < 0):
        raise ValueError('Invalid recorded acres')
    query = urllib.parse.urlencode({'where': "CSE_NR='" + raw.replace("'", "''") + "'",
                                    'outFields': '*', 'returnGeometry': 'false', 'f': 'pjson'}, safe='*')
    url = source['url'] + '/query?' + query
    if url != old['url'] or bool(old['g']) != bool(feature['geometry']):
        raise ValueError('Case URL or polygon availability changed')
    if inventory and old['g'] is not True and not (old['g'] is None and old.get('location') == 'CHECK'):
        raise ValueError('Invalid MLRS location marker')
    for ring in (() if inventory else old['g'] or ()):
        if len(ring) < 4 or ring[0] != ring[-1] or not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in ring):
            raise ValueError('Invalid map polygon')
    row = dict(id=serial, name=text(p.get('CSE_NAME')) or text(p.get('BLM_PROD')) or serial,
               legacy=text(p.get('LEG_CSE_NR')), product=text(p.get('BLM_PROD')), status=status,
               acres=acres, operator=text(p.get('CUST_NM_SEC')), effective=date(p.get('EFF_DT')),
               end=date(p.get('EXP_DT')), url=url, g=old['g'])
    for name, value in [('commodity', text(p.get('CMMDTY'))), ('typeCode', text(p.get('CSE_TYPE_NR'))),
                        ('producing', text(p.get('PRDCNG'))), ('statusDate', date(p.get('CSE_DISP_DT')))]:
        if value:
            row[name] = value
    if inventory:
        row['disp'] = status
        if row['g'] is None:
            row['location'] = 'CHECK'
    return row


def verify(obs, source, view, stage):
    stage = physical_stage(stage)
    name = SERVICES[source['id']]
    path = Path(obs['path'])
    if path.resolve(strict=True) != path or not path.is_relative_to(stage) or digest(path) != obs['sha256']:
        raise ValueError('Staged MLRS data failed readback')
    if obs['fullReads'] != 2 or obs['count'] != source['count'] or obs['idsSha256'] != source['idsSha256']:
        raise ValueError('MLRS membership changed. Rebuild the layer before replacing it.')
    original = unpack(view / ('data/' + name + '.js'), name)
    if len(original) != obs['count'] or len({r['id'] for r in original}) != len(original):
        raise ValueError('MLRS installed count or identity mismatch')
    records, geometry = [], hashlib.sha256()
    required = (set(source['fields'].split(',')) if source.get('fields', '*') != '*' else
                {'OBJECTID', 'CSE_NR', 'CSE_DISP', 'CSE_TYPE_NR', 'CSE_NAME', 'BLM_PROD', 'RCRD_ACRS',
                 'CUST_NM_SEC', 'LEG_CSE_NR', 'CMMDTY', 'CSE_DISP_DT'})
    with path.open('rb') as handle:
        for line, old in zip(handle, original, strict=True):
            f = json.loads(line)
            p = f['properties']
            if f['type'] != 'Feature' or not required <= p.keys():
                raise ValueError('MLRS feature schema changed')
            geometry.update(_encode([p['OBJECTID'], p['CSE_NR'], f['geometry']]))
            records.append(project(f, old, source))
    if geometry.hexdigest() != GEOMETRY[name]:
        raise ValueError('MLRS geometry or case identity changed. Rebuild and verify the layer.')
    if records == original:
        raise ValueError('Source changed outside the display fields. Review the revision.')
    payload = json.dumps(records, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
    output = stage / (name + '.js')
    with output.open('xb') as out:
        out.write(b'CAdata("' + name.encode() + b'","' + base64.b64encode(gzip.compress(payload, mtime=0)) + b'");\n')
        out.flush()
        os.fsync(out.fileno())
    if unpack(output, name) != records:
        raise ValueError('MLRS display failed full readback')
    return output, {'Cases': len(records), 'Mapped': sum(bool(r['g']) for r in records)}
