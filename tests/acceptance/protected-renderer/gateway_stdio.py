"""Test-only JSONL component adapter around the real encrypted ContentGateway.

This creates NO listeners and makes NO HTTP, TLS, browser or native-input claim.
It exists so the Three.js/DOM component test can exercise real gateway crypto in
one local subprocess. Browser acceptance always uses run.py's original HTTPS
transport. Synthetic cookie tokens, keys and signatures never enter this pipe.
Authorized synthetic detail is returned only as a protocol value to the test's
private DOM sink; protocol stdout must never be copied into evidence logs.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import pathlib
import sys

spec = importlib.util.spec_from_file_location('matumbo_renderer_component_harness', pathlib.Path(__file__).with_name('run.py'))
harness = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = harness
spec.loader.exec_module(harness)
from services.vivo.server.contextual_content import InvalidRequest, parse_request


class ComponentGateway:
    def __init__(self):
        self.authority = harness.RuntimeFixtureAuthority()
        self.gateway = harness.ContentGateway(self.authority)
        self.token, self.session = self.authority.new_session()

    async def handle(self, operation, body=None):
        body = {} if body is None else body
        if not isinstance(body, dict):
            raise InvalidRequest('Component body must be an object')
        if operation == 'state':
            return self.authority.public_state(self.session)
        if operation == 'context':
            if set(body) - {'objectId', 'regionId'} or body.get('regionId', harness.REGION_ID) != harness.REGION_ID:
                raise harness.Denied()
            scope = self.authority.scope(body.get('objectId'))
            self.authority.validate(self.session, scope)
            return scope.public_binding(self.session)
        if operation in ('manifest', 'resolve'):
            scope, content_id = parse_request(body, resolve=operation == 'resolve')
            if operation == 'manifest':
                return await self.gateway.manifest(self.session, scope)
            return await self.gateway.resolve(self.session, scope, content_id)
        if operation == 'move':
            if set(body) - {'parentId'}:
                raise InvalidRequest('Unknown move field')
            self.authority.move_child(body.get('parentId', harness.PARENT_B))
            return self.authority.public_state(self.session)
        if operation == 'revoke':
            self.authority.sessions.pop(self.token, None)
            await self.gateway.revoke_session(self.session.session_id)
            return {'revoked': True}
        if operation == 'regrant':
            self.authority.sessions.pop(self.token, None)
            await self.gateway.revoke_session(self.session.session_id)
            self.token, self.session = self.authority.new_session()
            return self.authority.public_state(self.session)
        if operation == 'pause':
            self.authority.release.clear()
            self.authority.read_started.clear()
            self.authority.read_finished.clear()
            self.authority.pause = True
            return {'paused': True}
        if operation == 'wait-read':
            if not await asyncio.to_thread(self.authority.read_started.wait, 5):
                raise TimeoutError('Component read did not start')
            return {'readStarted': True}
        if operation == 'release':
            self.authority.pause = False
            self.authority.release.set()
            return {'released': True}
        raise InvalidRequest('Unknown component operation')


async def main():
    component = ComponentGateway()
    tasks = set()
    ids = set()

    def emit(response):
        sys.stdout.write(json.dumps(response, separators=(',', ':')) + '\n')
        sys.stdout.flush()

    async def dispatch(message):
        ident = message['id']
        try:
            value = await component.handle(message['op'], message.get('body'))
            emit({'id': ident, 'ok': True, 'value': value})
        except Exception as error:
            # Exception messages can contain payloads; output only class names.
            emit({'id': ident, 'ok': False, 'error': type(error).__name__})
        finally:
            ids.discard(ident)

    try:
        while True:
            line = await asyncio.to_thread(sys.stdin.buffer.readline, 8193)
            if not line:
                break
            if len(line) > 8192 or not line.endswith(b'\n'):
                emit({'id': None, 'ok': False, 'error': 'InvalidRequest'})
                break
            try:
                message = json.loads(line)
                if (not isinstance(message, dict) or set(message) - {'id', 'op', 'body'}
                        or 'id' not in message or not isinstance(message.get('op'), str)
                        or not (type(message['id']) is int or isinstance(message['id'], str))
                        or len(str(message['id'])) > 64 or message['id'] in ids or len(tasks) >= 32):
                    raise InvalidRequest('Invalid component message')
            except (InvalidRequest, ValueError, UnicodeError, RecursionError):
                emit({'id': None, 'ok': False, 'error': 'InvalidRequest'})
                continue
            ids.add(message['id'])
            task = asyncio.create_task(dispatch(message))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
    finally:
        component.authority.release.set()
        component.authority.confirm_release.set()
        if tasks:
            await asyncio.gather(*tuple(tasks), return_exceptions=True)


if __name__ == '__main__':
    asyncio.run(main())
