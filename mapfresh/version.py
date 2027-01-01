"""Versioned layers for the file map and the static website.

One atomic change to index.html commits the complete graph, including eager
script URLs and the lazy loader's route table. Never rewrite an open version.
"""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import stat
import time

from arcgis import physical_stage

HOME = Path(__file__).absolute().parent
PRIMARY = HOME.parent
TAG = '<script type="application/json" id="ca-version">'
SNAPSHOT = '<script type="application/json" id="ca-snapshot">'
END = '</script>'
# Independent facility and MLRS display layers only. Their adapters verify
# identity, coordinates and all inputs before returning the staged files.
ALLOWED = {'data/facilities.js', 'data/claims.js', 'data/row.js', 'data/materials.js',
           'data/nonenergy.js', 'data/acquisitions.js', 'data/lua.js', 'data/plans.js', 'data/notices.js'}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), allow_nan=False).replace('<', '\\u003c')


def atomic(path, data):
    path = Path(path)
    tmp = path.with_name('.' + path.name + '-' + secrets.token_hex(8) + '.tmp')
    try:
        with tmp.open('xb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        for i in range(6):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if i == 5:
                    raise
                time.sleep(.12)
    finally:
        tmp.unlink(missing_ok=True)


def relative(s):
    p = PurePosixPath(s)
    if p.is_absolute() or '..' in p.parts or ':' in s or '\\' in s or not s:
        raise ValueError('Invalid layer path')
    return p.as_posix()


def real_dir(root):
    root = Path(root).absolute()
    if any(p.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
           for p in (*reversed(root.parents), root)) or root != root.resolve(strict=True):
        raise ValueError('Redirected map directory')
    return root


def public_root(root):
    """Reject other checkouts before looking at their files."""
    if Path(root) != PRIMARY:
        raise ValueError('Only this public checkout can be refreshed')
    real_dir(HOME)
    return PRIMARY


def public_file(rel):
    path = PRIMARY / relative(rel)
    real_dir(path.parent)
    if path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError('Redirected map file')
    return path


def manifest(body):
    if body.count(TAG) != 1:
        raise ValueError('Missing or ambiguous California version')
    m = json.loads(body.split(TAG)[1].split(END)[0])
    if m['schema'] != 1:
        raise ValueError('Unknown California version')
    return m


def bind(body, old, new):
    prefix, rest = body.split(TAG)
    return prefix + TAG + encode(new) + END + rest.split(END, 1)[1]


class View:
    """Resolve each input through the same pinned edition, including lazy joins."""
    def __init__(self, root):
        self.root = public_root(root)
        self.index = public_file('index.html')
        self.body = self.index.read_bytes().decode('utf-8')
        self.meta = manifest(self.body)
        self.baseline = json.loads(public_file('mapfresh/installed.json').read_bytes())
        if set(self.meta['routes']) - ALLOWED or set(self.meta.get('hashes', {})) != set(self.meta['routes']):
            raise ValueError('Unrecognized or unverified version route')
        for rel, route in self.meta['routes'].items():
            key = self.meta['hashes'][rel]
            if not re.fullmatch(r'mapfresh/versions/[0-9a-f]{24}/[0-9a-f]{64}\.js', route) or not route.endswith('/'+key+'.js'):
                raise ValueError('Version route does not match its digest')

    def __truediv__(self, rel):
        key = relative(str(rel).replace('\\', '/'))
        return public_file(self.meta['routes'].get(key, key))

    def check(self):
        if digest(public_file('mapfresh/installed.json')) != self.meta.get('installedSha256'):
            raise ValueError('Installed file index does not match this edition')
        for rel, check in (self.baseline | self.meta.get('hashes', {})).items():
            path = self / rel
            if path != path.resolve(strict=True) or digest(path) != check:
                raise ValueError('Installed layer changed outside its manifest: ' + rel)

    def prepare(self, outputs, pins, stage):
        """Write immutable verified objects. No reader can see a new route yet."""
        physical_stage(stage)
        self.check()
        if not outputs and pins == self.meta['pins']:
            return self.meta
        meta = json.loads(encode(self.meta))
        meta.setdefault('hashes', {})
        edition = secrets.token_hex(12) if outputs else self.meta['id']
        if outputs:
            dest = real_dir(self.root / 'mapfresh') / 'versions'
            dest.mkdir(exist_ok=True)
            real_dir(dest)
            dest = dest / edition
            dest.mkdir()
            for rel, file in outputs.items():
                if rel not in ALLOWED:
                    raise ValueError('No pinned map loader for ' + rel)
                file = Path(file)
                if not file.resolve(strict=True).is_relative_to(stage) or file.resolve() != file:
                    raise ValueError('Untrusted staged file')
                key = digest(file)
                if key == self.meta.get('hashes', {}).get(rel, self.baseline.get(rel)):
                    raise ValueError('No change in verified layer bytes')
                # These are FINAL immutable objects. No unverified staging on mirrors.
                item = dest / (key + Path(rel).suffix)
                data = file.read_bytes()
                with item.open('xb') as fp:
                    fp.write(data)
                    fp.flush()
                    os.fsync(fp.fileno())
                if digest(item) != key:
                    raise ValueError('Final object readback failed')
                meta['routes'][rel] = item.relative_to(self.root).as_posix()
                meta['hashes'][rel] = key
        meta.update(pins=pins, id=edition)
        self.check()
        if self.index.read_bytes() != self.body.encode('utf-8'):
            raise ValueError('Concurrent map change, retry required')
        return meta

    def commit(self, outputs, pins, stage):
        meta = self.prepare(outputs, pins, stage)
        content = bind(self.body, self.meta, meta)
        if manifest(content) != meta:
            raise ValueError('Version manifest readback failed')
        atomic(self.index, content.encode('utf-8'))
        return meta['id']

    def publish(self, state):
        """The web release stays pinned. Only the new status pointer selects objects."""
        if self.meta['routes'] or self.meta['pins'] or 'mapfresh/local.js' in self.body:
            raise ValueError('Publish only from an unmodified release without local settings')
        if (not state['complete'] or self.body.count(SNAPSHOT) != 1
                or digest(public_file('mapfresh/installed.json')) != self.meta['installedSha256']):
            raise ValueError('Incomplete or mismatched release')
        self.check()
        if self.index.read_bytes() != self.body.encode('utf-8'):
            raise ValueError('Concurrent map change, retry required')
        text = encode(state)
        # A downloaded file:// copy can read this dated receipt without fetch or
        # executing a script. It cannot activate hosted objects from this copy.
        before, rest = self.body.split(SNAPSHOT)
        page = before + SNAPSHOT + text + END + rest.split(END, 1)[1]
        atomic(self.index, page.encode('utf-8'))
        atomic(public_file('mapfresh/status.json'), text.encode('utf-8'))
