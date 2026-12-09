import test from 'node:test';
import assert from 'node:assert/strict';
import { createCdpTransport } from './helpers/cdp-transport.mjs';

class Socket extends EventTarget {
  readyState = 1; messages = [];
  send(message) { this.messages.push(JSON.parse(message)); }
  respond(value) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) })); }
}

test('CDP preserves the flattened session envelope and matches out-of-order responses', async () => {
  const socket = new Socket(), transport = createCdpTransport({ socket });
  try {
    const first = transport.send('Page.enable', {}, 'page-session');
    const second = transport.send('Browser.getVersion');
    assert.equal(socket.messages[0].sessionId, 'page-session');
    assert.equal('sessionId' in socket.messages[1], false);
    socket.respond({ id: 2, result: { product: 'test-browser' } });
    socket.respond({ id: 1, result: {} });
    assert.deepEqual(await first, {}); assert.deepEqual(await second, { product: 'test-browser' });
    assert.equal(transport.snapshot().pending, 0);
  } finally { transport.close(); }
});

for (const event of ['close', 'error']) test(`CDP socket ${event} immediately rejects every pending command`, async () => {
  const socket = new Socket(), transport = createCdpTransport({ socket });
  const first = assert.rejects(transport.send('Page.enable'), /CDP socket/);
  const second = assert.rejects(transport.send('Runtime.enable'), /CDP socket/);
  socket.dispatchEvent(new Event(event));
  await Promise.all([first, second]);
  assert.equal(transport.snapshot().pending, 0);
  await assert.rejects(transport.send('Page.navigate'), /CDP socket/);
  assert.equal(socket.messages.length, 2);
  transport.close();
});

test('browser exit after connection rejects pending CDP work with its actual failure', async () => {
  const socket = new Socket(), transport = createCdpTransport({ socket });
  const exited = new Error('Chromium exited (SIGKILL)');
  const pending = assert.rejects(transport.send('Page.enable'), error => error.cause === exited && error.code === 'CDP_TRANSPORT_CLOSED');
  transport.fail(exited); await pending;
  assert.equal(transport.snapshot().pending, 0);
  assert.equal(transport.snapshot().commands[0].error, exited.message);
  transport.close();
});

test('native DOMException errors retain their cause without mutating a read-only code', async () => {
  const error = new DOMException('native socket failure', 'InvalidStateError');
  const socket = new Socket(), transport = createCdpTransport({ socket });
  const pending = assert.rejects(transport.send('Page.enable'), result => result.cause === error && result.code === 'CDP_TRANSPORT_CLOSED');
  transport.fail(error); await pending; transport.close();
  const writing = new Socket(); writing.send = () => { throw error; };
  const sending = createCdpTransport({ socket: writing });
  await assert.rejects(sending.send('Page.enable'), result => result.cause === error && result.code === 'CDP_SEND_FAILED');
  assert.equal(error.code, 11); assert.equal(sending.snapshot().pending, 0); sending.close();
});

test('synchronous socket send failure leaves no pending timer or command', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const socket = new Socket(); socket.send = () => { throw Error('transport write failed'); };
  const transport = createCdpTransport({ socket });
  await assert.rejects(transport.send('Page.enable'), /transport write failed/);
  assert.equal(transport.snapshot().pending, 0);
  t.mock.timers.tick(30_000);
  assert.equal(transport.snapshot().commands[0].error, 'transport write failed');
  transport.close();
});

test('unresponsive live browser keeps the original strict thirty-second command deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const socket = new Socket(), transport = createCdpTransport({ socket });
  const timedOut = assert.rejects(transport.send('Page.enable'), /CDP timeout Page.enable/);
  t.mock.timers.tick(29_999); assert.equal(transport.snapshot().pending, 1);
  t.mock.timers.tick(1); await timedOut; assert.equal(transport.snapshot().pending, 0);
  assert.equal(transport.snapshot().commands[0].state, 'failed');
  transport.close();
});

test('CDP forwards target lifecycle events without confusing them with command responses', () => {
  const socket = new Socket(), events = [], transport = createCdpTransport({ socket, onEvent: event => events.push(event) });
  socket.respond({ method: 'Target.targetCrashed', params: { targetId: 'target-1', status: 'crashed', errorCode: 9 } });
  assert.equal(events[0].method, 'Target.targetCrashed'); assert.equal(transport.snapshot().pending, 0);
  transport.close();
});
