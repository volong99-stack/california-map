"""Validate against the current census. Merge on agency keys, never row offsets."""
import base64
import gzip
import json
from pathlib import Path
import re

from version import digest, physical_stage


def staged(obs, stage, field='path', pin='sha256'):
    path = Path(obs[field])
    if (path.resolve(strict=True) != path or not path.is_relative_to(physical_stage(stage))
            or digest(path) != obs[pin]):
        raise ValueError('Untrusted or truncated staged observation')
    return path


def features(obs, stage):
    path = staged(obs, stage)
    ids = json.loads(staged(obs, stage, 'idPath', 'idsSha256').read_bytes())
    if (obs['fullReads'] != 2 or not ids or len(ids) != obs['count']
            or any(type(i) is not int for i in ids) or ids != sorted(set(ids))):
        raise ValueError('Invalid confirmed source census')
    with path.open('rb') as rows:
        for oid in ids:
            line = rows.readline()
            if not line:
                raise ValueError('Incomplete source: missing census row ' + str(oid))
            f = json.loads(line)
            attrs = f.get('attributes') or f['properties']
            if type(attrs[obs['oidField']]) is not int or attrs[obs['oidField']] != oid:
                raise ValueError('Ordered source IDs do not match rows')
            yield f
        if rows.read(1):
            raise ValueError('Unexpected records after the verified census')


def unpack(path, name):
    wrapper = rb'CAdata\("' + re.escape(name.encode()) + rb'","([A-Za-z0-9+/=]+)"\);\s*'
    match = re.fullmatch(wrapper, path.read_bytes())
    if not match:
        raise ValueError('Unrecognized installed ' + name + ' format')
    return json.loads(gzip.decompress(base64.b64decode(match[1], validate=True)))


def packed(name, rows):
    body = json.dumps(rows, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    return b'CAdata("' + name.encode() + b'","' + base64.b64encode(gzip.compress(body, 6, mtime=0)) + b'");\n'


class Batch:
    def __init__(self, view, stage):
        self.view = view
        self.stage = physical_stage(stage)
        self.outputs = {}
        self.revisions = {}
        self.rebuilt = {}

    def file(self, rel):
        return self.outputs.get(rel) or self.view / rel

    def save(self, rel, content):
        path = self.stage / 'output' / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        if path.read_bytes() != content:
            raise ValueError('Staged output readback failed')
        if digest(path) != self.view.meta['hashes'].get(rel, self.view.baseline.get(rel)):
            self.outputs[rel] = path

    def layer(self, name, data):
        rel = ('analysis/' if name.startswith('analysis/') else 'data/') + name.split('/')[-1] + '.js'
        self.save(rel, packed(name, data))
        if unpack(self.file(rel), name) != data:
            raise ValueError('Layer projection readback failed')

    def log(self, source, obs):
        key = source['id']
        previous = self.view.meta['pins'].get(key, source)
        item = dict(source=key, url=source['url'], previous=previous['sha256'],
                    previousVintage=previous.get('vintage'), sha256=obs['sha256'],
                    requested=obs['requested'], checked=obs['checked'],
                    vintage=obs.get('modified') or 'Service revision ' + obs['sha256'],
                    added=[], backfills={}, corrections={}, locators={}, absent=[])
        if obs.get('limited'):
            item['scope'] = obs['scope']
        self.revisions[key] = item
        return item

    def finish(self):
        if not self.revisions:
            return {}
        name = 'data/revisions.js'
        past = unpack(self.view / name, 'revisions') if name in self.view.baseline or name in self.view.meta['routes'] else []
        past.append(dict(base=self.view.meta['id'], inputs=self.revisions, dependencies=self.rebuilt))
        self.layer('revisions', past)
        return {k: counts(v) for k, v in self.revisions.items()}


def counts(log):
    return {k: len(log[k]) for k in ('added', 'backfills', 'corrections', 'locators', 'absent')}


def merge(key, old, new, log, locators=('OBJECTID',)):
    """Null/blank source fields are not assertions. Record both sides of every actual edit."""
    if old is None:
        log['added'].append(key)
        return new
    result = old.copy()
    for field, value in new.items():
        before = old.get(field)
        if value == before or value is None or (isinstance(value, str) and not value.strip()):
            continue
        kind = ('locators' if field in locators else
                'backfills' if before in (None, '') else 'corrections')
        log[kind].setdefault(key, {})[field] = [before, value]
        result[field] = value
    return result


def union(original, incoming, key, log, locators=('OBJECTID',)):
    result = {key(r): r for r in original}
    if len(result) != len(original):
        raise ValueError('Duplicate installed business key')
    seen = set()
    for row in incoming:
        k = key(row)
        if not k or k in seen:
            raise ValueError('Missing or duplicate source business key')
        seen.add(k)
        result[k] = merge(k, result.get(k), row, log, locators)
    log['absent'] = sorted(result.keys() - seen)
    return list(result.values())
