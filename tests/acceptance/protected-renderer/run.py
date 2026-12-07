"""Synthetic protected-detail acceptance through the existing Three.js renderer.

This test authority is never mounted by the application. It imports the exact
PR #243 encrypted gateway, loopback hybrid TLS terminator, private Unix bridge,
temporary CA helper and lifecycle cleanup. Browser control mutations exist only
on this Python server object; no HTTP mutation/control endpoint is exposed.
"""
from __future__ import annotations

import argparse
import asyncio
import copy
import hashlib
import importlib.util
import json
import os
import pathlib
import secrets
import subprocess
import sys
import tempfile
import threading

ROOT = pathlib.Path(os.environ.get(
    'MATUMBO_TEST_REPO_ROOT', pathlib.Path(__file__).resolve().parents[3])).resolve()
FIXTURE_DIR = pathlib.Path(__file__).resolve().parent
BASE_DIR = ROOT / 'tests/acceptance/protected-objectspace'
spec = importlib.util.spec_from_file_location('matumbo_base_protected_acceptance', BASE_DIR / 'run.py')
base = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = base
spec.loader.exec_module(base)

web = base.web
Denied = base.Denied
Session = base.Session
Scope = base.Scope
ContentGateway = base.ContentGateway
AuthorizedEncryptedContent = base.AuthorizedEncryptedContent
BASE_COMMIT = '24bdd37011c67d2076b1360ba5b1b468c7023d00'
WORLD_ID, WORLD_VERSION = 'renderer-fixture-world', '1'
PARENT_A, CHILD, PARENT_B = ('obj_' + char * 32 for char in 'abc')
OBJECT_IDS = (PARENT_A, CHILD, PARENT_B)
LABELS = {PARENT_A: 'Parent A', CHILD: 'Nested child', PARENT_B: 'Parent B'}
MARKERS = {oid: 'SYNTHETIC_PROTECTED_RENDERER_' + name
           for oid, name in zip(OBJECT_IDS, ('PARENT_A', 'CHILD', 'PARENT_B'))}
REGION_ID = 'object:contents'
STATIC_LIMIT = 2 * 1024 * 1024
WIRE_LIMIT = 256 * 1024  # unchanged bound in the existing transport.mjs
NO_STORE = {'Cache-Control': 'no-store, private', 'Pragma': 'no-cache',
            'X-Content-Type-Options': 'nosniff'}


def public_record(oid, parent_id=None):
    """Public navigation shell only; encrypted records remain server-side.

    These are synthetic Object-One projections, not production ledger records
    or attestations that a real GLB/custody service exists.
    """
    index = OBJECT_IDS.index(oid)
    return {
        'schema': 'matumbo.living-object', 'version': '3.1',
        'id': oid, 'objectId': oid, 'name': LABELS[oid],
        'worldId': WORLD_ID, 'worldVersion': WORLD_VERSION,
        'fixturePublicProjection': True,
        'identity': {'objectId': oid, 'lineageId': 'lin_' + 'd' * 32,
                     'kind': 'synthetic-inspection-place',
                     'createdAt': '2026-12-06T00:00:00Z',
                     'parentObjectId': parent_id,
                     'lineageRole': 'child' if parent_id else 'root'},
        'parentObjectId': parent_id,
        'revision': {'aggregate': 1, 'information': 0, 'surface': 0, 'live': 0, 'settlement': 0},
        'transform': {'position': {'x': (index - 1) * 12, 'y': 0, 'z': 0},
                      'rotation': {'x': 0, 'y': 0, 'z': 0, 'w': 1},
                      'rotationUnit': 'dimensionless',
                      'scale': {'x': 1, 'y': 1, 'z': 1},
                      'scaleUnit': 'dimensionless', 'unit': 'world-unit', 'revision': 0},
        'information': {'event': {'title': LABELS[oid]}, 'content': [],
                        'evidence': {'sixLenses': {}}, 'provenance': [],
                        'transformations': [],
                        'forecastHistory': {'headReceiptId': None, 'receipts': []}},
        'semanticSurface': {'ownerObjectId': oid, 'regions': []},
    }


class RuntimeFixtureAuthority:
    """Actual encrypted fixtures with synthetic identity and in-memory custody."""

    def __init__(self):
        self.sessions = {}
        self.allowed = True
        self.session_epoch = 0
        self.records = {oid: public_record(oid, PARENT_A if oid == CHILD else None)
                        for oid in OBJECT_IDS}
        self.private = base.generate_hybrid_signing_keys()
        self.keys = {oid: secrets.token_bytes(32) for oid in OBJECT_IDS}
        self.envelopes = {oid: self.make_envelope(oid) for oid in OBJECT_IDS}
        self.pause = False
        self.read_started = threading.Event()
        self.read_finished = threading.Event()
        self.release = asyncio.Event()
        self.read_count = 0
        self.pause_confirm = False
        self.confirm_started = threading.Event()
        self.confirm_release = asyncio.Event()

    def scope(self, object_id=PARENT_A):
        if object_id not in self.records:
            raise Denied()
        revision = self.records[object_id]['revision']['aggregate']
        return Scope(WORLD_ID, WORLD_VERSION, object_id, revision, revision, REGION_ID)

    def canonical_content_id(self, object_id):
        if object_id not in self.records:
            raise Denied()
        return 'synthetic-renderer-record:' + object_id

    def make_envelope(self, object_id, *, scope=None, kind='information'):
        binding = base.contextual_crypto_binding(scope or self.scope(object_id),
                                                 self.canonical_content_id(object_id))
        ciphertext = base.encrypt_payload(
            self.keys[object_id], json.dumps({'text': MARKERS[object_id]}).encode(),
            binding, purpose=base.PAYLOAD_PURPOSE)
        signature = base.sign_versioned_statement(
            base.contextual_content_statement(binding, kind, ciphertext), self.private)
        return AuthorizedEncryptedContent(ciphertext, signature, self.keys[object_id],
                                           base.public_signing_keys(self.private))

    def validate_session(self, session):
        if not self.allowed or session not in self.sessions.values():
            raise Denied()

    def validate(self, session, scope):
        self.validate_session(session)
        if scope != self.scope(scope.object_id):
            raise Denied()

    def public_state(self, session):
        self.validate_session(session)
        # Construct from explicitly public shells, never __dict__/dataclass
        # serialization of the authority, its keys, records or cookies.
        return {'worldId': WORLD_ID, 'worldVersion': WORLD_VERSION,
                'session': {'sessionId': session.session_id,
                            'authorizationEpoch': session.authorization_epoch},
                'records': copy.deepcopy(list(self.records.values()))}

    def new_session(self):
        self.session_epoch += 1
        token = secrets.token_urlsafe(32)
        session = Session('fixture-owner', secrets.token_hex(16), str(self.session_epoch))
        self.sessions[token] = session
        return token, session

    def move_child(self, parent_id=PARENT_B):
        if parent_id not in (PARENT_A, PARENT_B):
            raise ValueError('Fixture child must move to a known parent')
        record = self.records[CHILD]
        if record['identity']['parentObjectId'] == parent_id:
            return copy.deepcopy(record)
        # Replace the record atomically, keeping already-returned public copies
        # stale. The original runtime must re-resolve this current record.
        moved = copy.deepcopy(record)
        moved['identity']['parentObjectId'] = moved['parentObjectId'] = parent_id
        moved['revision']['aggregate'] += 1
        self.records[CHILD] = moved
        self.envelopes[CHILD] = self.make_envelope(CHILD)
        return copy.deepcopy(moved)

    async def list_allowed(self, session, scope, *, limit):
        self.validate(session, scope)
        return (base.VisibleRef(self.canonical_content_id(scope.object_id), 'information'),)[:limit]

    async def read_allowed(self, session, scope, content_id):
        self.validate(session, scope)
        if content_id != self.canonical_content_id(scope.object_id):
            raise Denied()
        sealed = self.envelopes[scope.object_id]
        self.read_count += 1
        self.read_started.set()
        try:
            if self.pause:
                await asyncio.wait_for(self.release.wait(), timeout=10)
            self.validate(session, scope)
            return sealed
        finally:
            self.read_finished.set()

    async def confirm_allowed(self, session, scope, content_id, expected):
        self.confirm_started.set()
        if self.pause_confirm:
            await asyncio.wait_for(self.confirm_release.wait(), timeout=10)
        self.validate(session, scope)
        return (content_id == self.canonical_content_id(scope.object_id)
                and expected is self.envelopes[scope.object_id])


def static_path(relative, *, fixture_dir=FIXTURE_DIR):
    """Explicit source roots/extensions only; no directory listing or symlinks."""
    if not isinstance(relative, str) or not relative or '\\' in relative:
        raise web.HTTPNotFound()
    parts = pathlib.PurePosixPath(relative).parts
    if relative.startswith('/') or any(part in ('', '.', '..') for part in parts):
        raise web.HTTPNotFound()
    if relative in ('renderer.html', 'renderer.mjs'):
        root = pathlib.Path(fixture_dir).resolve()
    elif ((relative.startswith('src/') and relative.endswith(('.js', '.css')))
          or (relative.startswith('vendor/three-r179.1/') and relative.endswith('.js'))):
        root = ROOT
    else:
        raise web.HTTPNotFound()
    path = root / relative
    if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(root):
        raise web.HTTPNotFound()
    if path.stat().st_size > STATIC_LIMIT:
        raise web.HTTPRequestEntityTooLarge(max_size=STATIC_LIMIT, actual_size=path.stat().st_size)
    return path


def static_bytes(path, accept_encoding=''):
    """Preserve exact source bytes while respecting the unchanged proxy bound.

    three.core.js exceeds 256 KiB even with gzip. Brotli quality six makes the
    exact vendored file fit; only explicit public static assets take this path.
    API JSON and encrypted-response limits remain untouched.
    """
    data = path.read_bytes()
    if len(data) > STATIC_LIMIT:
        raise web.HTTPRequestEntityTooLarge(max_size=STATIC_LIMIT, actual_size=len(data))
    headers = dict(NO_STORE)
    headers['Content-Type'] = ('text/html; charset=utf-8' if path.suffix == '.html' else
                               'text/css; charset=utf-8' if path.suffix == '.css' else
                               'text/javascript; charset=utf-8')
    if len(data) <= WIRE_LIMIT:
        return data, headers
    if not accepts_brotli(accept_encoding):
        raise web.HTTPNotAcceptable(reason='Bounded fixture asset requires Brotli')
    compressor = "const z=require('node:zlib');const fs=require('node:fs');process.stdout.write(z.brotliCompressSync(fs.readFileSync(0),{params:{[z.constants.BROTLI_PARAM_QUALITY]:6}}));"
    compressed = subprocess.run(['node', '-e', compressor], input=data,
                                capture_output=True, check=True, timeout=10).stdout
    if len(compressed) > WIRE_LIMIT:
        raise web.HTTPRequestEntityTooLarge(max_size=WIRE_LIMIT, actual_size=len(compressed))
    headers.update({'Content-Encoding': 'br', 'Vary': 'Accept-Encoding'})
    return compressed, headers


def accepts_brotli(accept_encoding):
    for item in accept_encoding.lower().split(','):
        parts = [part.strip() for part in item.split(';')]
        if parts[0] != 'br':
            continue
        try:
            quality = next((float(part[2:]) for part in parts[1:] if part.startswith('q=')), 1)
        except ValueError:
            return False
        return 0 < quality <= 1
    return False


class RuntimeFixtureServer(base.FixtureServer):
    """Inherit the exact TLS/Unix transport and lifecycle, replace only fixture routes."""

    def __init__(self, tmp):
        super().__init__(tmp)
        self.authority = RuntimeFixtureAuthority()
        self.gateway = ContentGateway(self.authority)
        self.static_cache = {}

    def session(self):
        return self.invoke(self.authority.new_session)

    def move_child(self, parent_id=PARENT_B):
        return self.invoke(lambda: self.authority.move_child(parent_id))

    async def make_application(self):
        # Every route requires the existing authenticated private bridge. No
        # browser header can choose the transport metadata or fixture token.
        @web.middleware
        async def bridge_only(request, handler):
            if not secrets.compare_digest(request.headers.get('x-matumbo-fixture-token', ''),
                                           self.bridge_token):
                return web.json_response({'error': 'DENIED'}, status=403, headers=NO_STORE)
            return await handler(request)

        app = web.Application(client_max_size=8192, middlewares=[bridge_only])

        async def auth(request):
            session = self.authority.sessions.get(request.cookies.get('fixture_session'))
            self.authority.validate_session(session)
            return session

        async def state(request):
            try:
                return web.json_response(self.authority.public_state(await auth(request)), headers=NO_STORE)
            except Denied:
                return web.json_response({'error': 'DENIED'}, status=403, headers=NO_STORE)

        async def context(request):
            try:
                session = await auth(request)
                if (set(request.query) - {'objectId', 'regionId'}
                        or request.query.get('regionId', REGION_ID) != REGION_ID):
                    raise Denied()
                scope = self.authority.scope(request.query.get('objectId'))
                self.authority.validate(session, scope)
                return web.json_response(scope.public_binding(session), headers=NO_STORE)
            except Denied:
                return web.json_response({'error': 'DENIED'}, status=403, headers=NO_STORE)

        async def static(request):
            relative = request.match_info.get('path', '') or 'renderer.html'
            path = static_path(relative)
            encoding = request.headers.get('Accept-Encoding', '')
            key = (str(path), accepts_brotli(encoding))
            if key not in self.static_cache:
                if len(self.static_cache) >= 32:
                    self.static_cache.pop(next(iter(self.static_cache)))
                self.static_cache[key] = static_bytes(path, encoding)
            data, headers = self.static_cache[key]
            if path.suffix == '.html':
                headers = {**headers, 'Content-Security-Policy':
                    "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                    "connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}
            return web.Response(body=data, headers=headers)

        async def tls_metadata(request):
            if not secrets.compare_digest(request.headers.get('x-matumbo-fixture-token', ''), self.bridge_token):
                raise Denied()
            return request.headers.get('x-matumbo-fixture-protocol'), request.headers.get('x-matumbo-fixture-group')

        app.router.add_get('/fixture/state', state)
        app.router.add_get('/fixture/context', context)
        base.install_contextual_content_routes(app, self.gateway, authenticate=auth,
            tls_metadata=tls_metadata, allowed_origins=frozenset((self.url,)))
        app.router.add_get('/', static)
        app.router.add_get('/{path:.*}', static)
        return app

    async def setup(self):
        self.runner = web.AppRunner(await self.make_application(), access_log=None)
        await self.runner.setup()
        await web.UnixSite(self.runner, str(self.socket_path)).start()
        self.socket_path.chmod(0o600)


def http_checks(server, ca):
    """Public shell and real encrypted resolve over unchanged verified hybrid HTTPS."""
    checks = []
    token, session = server.session()
    other_token, other_session = server.session()

    def req(path, cookie=None, body=None):
        headers = {'Accept': 'application/json', 'Origin': server.url}
        if cookie:
            headers['Cookie'] = 'fixture_session=' + cookie
        if body is not None:
            headers['Content-Type'] = 'application/json'
        data = {'url': server.url + path, 'caPath': str(ca), 'method': 'POST' if body is not None else 'GET',
                'headers': headers, 'body': None if body is None else json.dumps(body)}
        result = subprocess.run(['node', str(BASE_DIR / 'transport.mjs'), '--request'],
                                input=json.dumps(data), text=True, capture_output=True, timeout=20)
        if result.returncode:
            raise RuntimeError('Hybrid renderer preflight request failed')
        response = json.loads(result.stdout)
        transport = response['transport']
        assert transport['protocol'] == 'TLSv1.3' and transport['group'] == 'X25519MLKEM768'
        assert transport['authorized'] is True and transport['reused'] is False
        assert 'no-store' in response['headers'].get('cache-control', '')
        return response['status'], json.loads(response['body'])

    def check(name, ok):
        assert ok, name
        checks.append(name)

    api = '/api/v1/object-space/contextual-content/'
    try:
        check('unauthenticated public state denied', req('/fixture/state')[0] == 403)
        status, state = req('/fixture/state', token)
        check('authorized public records and session epoch', status == 200 and len(state['records']) == 3
              and state['session']['authorizationEpoch'] == session.authorization_epoch)
        check('public state excludes encrypted values and canonical content IDs',
              all(marker not in json.dumps(state) for marker in MARKERS.values())
              and 'synthetic-renderer-record:' not in json.dumps(state))
        child_request = None
        for oid in OBJECT_IDS:
            status, binding = req('/fixture/context?objectId=' + oid, token)
            check(LABELS[oid] + ' exact authenticated context', status == 200 and binding['objectId'] == oid)
            scope = {k: v for k, v in binding.items() if k != 'sessionId'}
            status, manifest = req(api + 'manifest', token, scope)
            check(LABELS[oid] + ' opaque manifest', status == 200
                  and all(marker not in json.dumps(manifest) for marker in MARKERS.values())
                  and 'synthetic-renderer-record:' not in json.dumps(manifest))
            request = {**scope, 'contentId': manifest['entries'][0]['id']}
            status, detail = req(api + 'resolve', token, request)
            check(LABELS[oid] + ' native encrypted selected detail', status == 200
                  and detail['content']['value']['text'] == MARKERS[oid])
            check(LABELS[oid] + ' cross-session handle denied', req(api + 'resolve', other_token, request)[0] == 403)
            if oid == CHILD:
                child_request = request
        server.move_child(PARENT_B)
        check('old child revision and handle denied after canonical move', req(api + 'resolve', token, child_request)[0] == 403)
        status, state = req('/fixture/state', token)
        moved = next(record for record in state['records'] if record['id'] == CHILD)
        check('new canonical parent and incremented revision published', status == 200
              and moved['parentObjectId'] == PARENT_B and moved['revision']['aggregate'] == 2)
        server.revoke(token, session)
        check('revoked session loses public context', req('/fixture/state', token)[0] == 403
              and req('/fixture/context?objectId=' + CHILD, token)[0] == 403)
        return {'status': 'PASS', 'checks': checks}
    finally:
        server.revoke(token, session)
        server.revoke(other_token, other_session)
        # The browser starts with the child under A. Its revision remains
        # monotonic; browser assertions must compare observed revisions.
        server.move_child(PARENT_A)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--mode', choices=('http', 'browser', 'all'), default='all')
    parser.add_argument('--output', type=pathlib.Path, required=True)
    args = parser.parse_args()
    if sys.flags.optimize:
        raise RuntimeError('Acceptance assertions must not be disabled')
    out = base.reserve_output(args.output)
    receipt = {'schema': 'matumbo.protected-renderer-ci/1', 'base_commit': BASE_COMMIT,
               'checkout_commit': None, 'source_blob_sha1': {}, 'candidate_sha256': {}, 'http': {'status': 'NOT_RUN'},
               'runs': [], 'browser_status': 'NOT_RUN', 'status': 'FAIL',
               'scope': 'Synthetic authorization/custody with native encryption and existing Three.js renderer. '
                        'No production deployment, physical-phone acceptance or mathematical security proof.'}
    try:
        receipt['checkout_commit'] = subprocess.check_output(
            ['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()
        for path, expected in base.SOURCES.items():
            actual = base.sha_blob(ROOT / path)
            assert actual == expected, (path, 'reviewed crypto/inspection source changed')
            receipt['source_blob_sha1'][path] = actual
        for path in ('src/render/object-space-runtime.js', 'src/render/protected-objectspace-renderer.js',
                     'src/render/object-interior-hierarchy.js', 'src/render/object-interior.js',
                     'src/render/reality-assembly.js', 'src/render/reality-assembly-scene.js',
                     'vendor/three-r179.1/build/three.module.js', 'vendor/three-r179.1/build/three.core.js'):
            if (ROOT / path).is_file():
                receipt['source_blob_sha1'][path] = base.sha_blob(ROOT / path)
        for path in sorted(FIXTURE_DIR.iterdir()):
            if path.is_file() and path.suffix in ('.py', '.mjs', '.html'):
                receipt['candidate_sha256'][str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
        for path in receipt['source_blob_sha1']:
            receipt['candidate_sha256'][path] = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory(prefix='matumbo-protected-renderer-') as directory:
            tmp = pathlib.Path(directory)
            base.certificates(tmp)
            server = RuntimeFixtureServer(tmp)
            try:
                server.start()
                receipt['tls_server_policy'] = server.tls_policy
                if args.mode in ('http', 'all'):
                    receipt['http'] = http_checks(server, tmp / 'ca.pem')
                    print('Renderer hybrid HTTPS PASS', len(receipt['http']['checks']), flush=True)
                if args.mode in ('browser', 'all'):
                    # Browser driver is a separate test module. There is no
                    # fallback to DOM dispatch or a simulated browser pass.
                    from browser_driver import browser_checks
                    receipt['browser_status'] = 'RUNNING'
                    browser_checks(server, tmp / 'ca.pem', out, receipt)
                    receipt['browser_status'] = 'PASS'
            finally:
                server.stop()
        receipt['status'] = 'PREFLIGHT_PASS' if args.mode == 'http' else 'PASS'
    except BaseException as error:
        receipt['failure_class'] = type(error).__name__
        causes = []
        current = error
        while current is not None and len(causes) < 8:
            causes.append(current)
            current = current.__cause__
        if any(isinstance(cause, PermissionError) and cause.errno == 1 for cause in causes):
            receipt['status'] = 'BLOCKED'
            receipt['environment_blocker'] = 'Gateway Unix listener creation denied with EPERM'
        elif any(phrase in str(error) for phrase in (
                "Executable doesn't exist", 'ERR_BLOCKED_BY_ADMINISTRATOR',
                'requires a non-root user', 'requires an explicitly disposable')):
            receipt['status'] = 'BLOCKED'
            receipt['browser_status'] = 'BLOCKED'
        elif receipt['browser_status'] == 'RUNNING':
            receipt['browser_status'] = 'FAIL'
        raise
    finally:
        (out / 'protected-renderer-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')


if __name__ == '__main__':
    main()
