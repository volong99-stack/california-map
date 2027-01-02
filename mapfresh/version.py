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
# Only generated data objects. No agency-supplied paths or executable programs.
EAGER = {'data/meta.js', 'sublayers/inventory.js', 'grid-pools.js',
         'data/grid-boundaries.js', 'data/idle-roles.js', 'data/injection-activity.js'}
ALLOWED = EAGER | {'data/permits.js', 'data/field.js', 'data/facilities.js',
                   'data/areas.js', 'data/jurisdiction.js', 'data/revisions.js',
                   'counts-by-county.csv', 'monthly-by-county.csv'}


def allowed(path):
    return path in ALLOWED or bool(re.fullmatch(
        r'(?:data/well\d+|(?:areas|history|archive)/\d{3}|archive/index|'
        r'analysis/(?:months-\d+|catalog|startup|fits)|data/rosters-\d{4})\.js', path))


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
        # The original receipt predates this derived index. Pin its initial bytes
        # separately until the next baseline includes it. Later routes override it.
        self.baseline.setdefault('data/injection-activity.js',
                                 '298b15bac67af7f2f7c0ace6019d2b16dbf948aed4b4696921db9e6d9ed629ef')
        if not all(map(allowed, self.meta['routes'])) or set(self.meta.get('hashes', {})) != set(self.meta['routes']):
            raise ValueError('Unrecognized or unverified version route')
        for rel, route in self.meta['routes'].items():
            key = self.meta['hashes'][rel]
            if not re.fullmatch(r'mapfresh/versions/[0-9a-f]{24}/[0-9a-f]{64}\.(?:js|csv)', route) or not route.endswith('/'+key+Path(rel).suffix):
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

    def prepare(self, outputs, pins, stage, edition):
        """Write immutable verified objects. No reader can see a new route yet."""
        physical_stage(stage)
        self.check()
        if not outputs and pins == self.meta['pins']:
            return self.meta
        meta = json.loads(encode(self.meta))
        meta.setdefault('hashes', {})
        if outputs:
            dest = real_dir(self.root / 'mapfresh') / 'versions'
            dest.mkdir(exist_ok=True)
            real_dir(dest)
            dest = dest / edition
            dest.mkdir()
            for rel, file in outputs.items():
                if not allowed(rel):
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
                if not item.exists():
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

    def commit(self, outputs, pins, stage, receipt, hosted=False):
        """Switch the entire data graph. The index is the only visibility boundary."""
        edition = secrets.token_hex(12) if outputs else self.meta['id']
        folder = self.root / 'mapfresh' / 'versions' / edition
        if outputs and folder.exists():
            raise ValueError('Edition collision')
        previous = public_file('mapfresh/status.json').read_bytes()
        wrote_status = False
        try:
            meta = self.prepare(outputs, pins, stage, edition)
            receipt.update(active=edition, complete=True, completed=now(), edition=meta)
            # A no-op changes the last-run flags, never the data edition or its pins.
            content = bind(self.body, self.meta, meta)
            for rel in sorted(EAGER & outputs.keys()):
                src = self.meta['routes'].get(rel, rel)
                tag = '<script src="' + src + '"></script>'
                if content.count(tag) != 1:
                    raise ValueError('Missing eager dependency ' + rel)
                content = content.replace(tag, '<script src="' + meta['routes'][rel] + '"></script>')
            if content.count(SNAPSHOT) != 1 or manifest(content) != meta:
                raise ValueError('Version manifest readback failed')
            saved = encode(dict(receipt, schema=2))
            before, rest = content.split(SNAPSHOT)
            content = before + SNAPSHOT + saved + END + rest.split(END, 1)[1]
            if self.index.read_bytes() != self.body.encode('utf8'):
                raise ValueError('Concurrent edition change')
            atomic(public_file('mapfresh/status.json'), saved.encode())
            wrote_status = True
            atomic(self.index, content.encode('utf8'))
        except BaseException:
            if wrote_status:
                atomic(public_file('mapfresh/status.json'), previous)
            # Only this attempt's newly created, non-visible objects.
            if outputs and folder.exists() and real_dir(folder) == folder:
                for path in folder.iterdir():
                    if re.fullmatch(r'[0-9a-f]{64}\.(?:js|csv)', path.name):
                        path.unlink()
                folder.rmdir()
            raise
