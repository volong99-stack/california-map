"""Headless native helper, loopback only. No arbitrary file, URL or command interface."""
import argparse
import os
import socket
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import secrets
import sys
import threading

sys.dont_write_bytecode = True
import runner
import pull_store
from version import PRIMARY, View, atomic, encode, public_file


class Checks:
    def __init__(self, run=runner.cycle):
        self.run = run
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.lock = threading.Lock()
        self.jobs, self.waiting = {}, {}

    def request(self, root):
        # A reload during an active pass gets a successor pass. A queued
        # pass has contacted no source yet, so simultaneous requests can share it.
        with self.lock:
            if root in self.waiting:
                return self.jobs[(root, self.waiting[root])]
            token = secrets.token_hex(12)
            active = View(root).meta['id']
            state = dict(run=token, schema=1, base=active, active=active, rows={}, complete=False)
            self.waiting[root] = token
            self.jobs[root, token] = state
            self.pool.submit(self.start, root, token)
            return state

    def start(self, root, token):
        def publish(state):
            if state.get('complete') and not state.get('failure') and 'verified' not in state:
                return  # Return only after the committed graph passes readback.
            with self.lock:
                self.jobs[root, token] = dict(state, run=token)
        with self.lock:
            del self.waiting[root]
        try:
            before = View(root)
            result = self.run(root, progress=publish)
            after = View(root)
            if result['base'] != before.meta['id'] or result['active'] != after.meta['id']:
                raise ValueError('Concurrent edition change')
            after.check()
            publish(dict(result, edition=after.meta, verified=True))
        except Exception as e:
            publish(dict(failure=runner.short(e), complete=True))
        with self.lock:
            done = [k for k, v in self.jobs.items() if v.get('complete')]
            for k in done[:-24]:
                self.jobs.pop(k, None)


def configure():
    # Generate credentials on the installed machine. No key ships with the
    # public tree. A local-only script becomes reachable on the following reload.
    folder = public_file('mapfresh/helper.py').parent
    cfg = folder / 'local.js'
    if not cfg.exists():
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        settings = dict(port=port, key=secrets.token_hex(32))
        with cfg.open('x', encoding='ascii') as stream:
            stream.write('window.CAFreshLocal=' + encode(settings) + ';')
    settings = json.loads(public_file('mapfresh/local.js').read_text('ascii').split('=', 1)[1].strip().rstrip(';'))
    port, expected = settings['port'], settings['key']
    if type(port) is not int or not 1024 <= port <= 65535 or not re.fullmatch('[a-f0-9]{64}', expected):
        raise RuntimeError('Invalid local map settings')
    line = '<script defer src="mapfresh/local.js"></script>'
    marker = '<script defer src="mapfresh/status.js"></script>'
    if line not in View(PRIMARY).body:
        with runner.run_lock(runner.staging_area()):
            page = View(PRIMARY)
            if line in page.body:
                return settings
            if page.body.count(marker) != 1:
                raise ValueError('Missing freshness loader')
            atomic(page.index, page.body.replace(marker, line + '\n' + marker).encode('utf8'))
    return settings


def serve(run=runner.cycle, open_map=False):
    settings = configure()
    port, expected = settings['port'], settings['key']
    checks = Checks(run)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def valid(self):
            return (self.headers.get('Host') == '127.0.0.1:' + str(port)
                    and self.headers.get('Origin') == 'null')

        def reply(self, status, obj=None):
            data = encode(obj).encode('utf8') if obj is not None else b''
            self.send_response(status)
            self.send_header('Cache-Control', 'no-store')
            if self.valid():
                self.send_header('Access-Control-Allow-Origin', 'null')
                self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
                self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)

        def do_OPTIONS(self):
            self.reply(204 if self.valid() else 403)

        def do_POST(self):
            if not self.valid() or self.headers.get('Content-Length') != '64':
                return self.reply(403)
            self.connection.settimeout(4)
            key = self.rfile.read(64).decode('ascii', 'ignore')
            if not secrets.compare_digest(key, expected):
                return self.reply(403)
            if self.path == '/check':
                return self.reply(200, checks.request(PRIMARY))
            if re.fullmatch(r'/state/[0-9a-f]{24}', self.path):
                with checks.lock:
                    state = checks.jobs.get((PRIMARY, self.path[7:]))
                return self.reply(200, state) if state else self.reply(404)
            self.reply(404)

    try:
        server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    except OSError as error:
        if not open_map or getattr(error, 'winerror', None) != 10048:
            raise
        # A second launch opens the same private copy using the running helper.
        os.startfile(public_file('index.html'))
        return
    with server:
        if open_map:
            os.startfile(public_file('index.html'))
        server.serve_forever()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--configure', action='store_true', help='Prepare this private Windows copy without starting the helper.')
    mode.add_argument('--publish-manifest', action='store_true',
                   help='Refresh this static checkout and generate its same-origin status.json.')
    mode.add_argument('--full', action='store_true', help='One explicit full agency reconciliation, no schedule.')
    mode.add_argument('--pull-history', action='store_true', help='List private source events and their outcomes.')
    args = p.parse_args()
    if args.pull_history:
        for row in pull_store.history(runner.staging_area()):
            print(encode(row))
    elif args.full:
        report = runner.cycle(PRIMARY, full=True, published=not (PRIMARY / 'mapfresh/local.js').exists())
        print(encode(report))
        if report.get('commitError'):
            raise SystemExit(1)
    elif args.configure:
        configure()
    elif args.publish_manifest:
        if 'mapfresh/local.js' in View(PRIMARY).body or (PRIMARY / 'mapfresh/local.js').exists():
            raise ValueError('Use a separate clean checkout for static hosting. Local settings must stay private.')
        report = runner.cycle(PRIMARY, published=True)
        if report.get('commitError'):
            raise SystemExit(report['commitError'])
    else:
        serve()
