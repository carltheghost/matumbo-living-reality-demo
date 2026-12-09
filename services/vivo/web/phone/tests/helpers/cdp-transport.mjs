/** Bounded CDP transport for the real Chromium acceptance test. Closing the
 * browser or socket must fail outstanding commands immediately, so a lost
 * process cannot masquerade as an application readiness timeout. */
export function createCdpTransport({ socket, timeoutMs = 30_000, onEvent = () => {}, now = Date.now }) {
  const pending = new Map(), history = [];
  let serial = 0, failure = null;
  function finish(id, error, result) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id); clearTimeout(request.timer);
    request.record.elapsedMs = now() - request.record.startedAt;
    request.record.state = error ? 'failed' : 'complete';
    if (error) { request.record.error = error.message; request.reject(error); }
    else request.resolve(result);
  }
  function fail(reason) {
    if (!failure) failure = Object.assign(new Error(reason?.message ?? String(reason), { cause: reason }), { code: 'CDP_TRANSPORT_CLOSED' });
    for (const id of [...pending.keys()]) finish(id, failure);
  }
  function message(event) {
    try {
      const value = JSON.parse(event.data);
      if (value.id) finish(value.id, value.error ? new Error(value.error.message) : null, value.result);
      else onEvent(value);
    } catch (error) { fail(error); }
  }
  const closed = event => fail(new Error(`CDP socket closed (${event.code ?? 'unknown'}): ${event.reason ?? ''}`));
  const errored = event => fail(event.error ?? new Error('CDP socket error'));
  socket.addEventListener('message', message);
  socket.addEventListener('close', closed);
  socket.addEventListener('error', errored);
  function send(method, params = {}, sessionId = null) {
    if (failure) return Promise.reject(failure);
    if (socket.readyState !== 1) return Promise.reject(Object.assign(new Error('CDP socket is not open'), { code: 'CDP_TRANSPORT_CLOSED' }));
    const id = ++serial, record = { id, method, session: Boolean(sessionId), startedAt: now(), state: 'pending' };
    history.push(record);
    // Keep startup plus the most recent commands when a long application path
    // polls repeatedly. Never retain frame data or Runtime.evaluate values.
    if (history.length > 256) history.splice(32, 1);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(id, Object.assign(new Error(`CDP timeout ${method}`), { code: 'CDP_COMMAND_TIMEOUT' })), timeoutMs);
      pending.set(id, { resolve, reject, timer, record });
      try { socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }
      catch (error) { finish(id, Object.assign(new Error(error.message, { cause: error }), { code: 'CDP_SEND_FAILED' })); }
    });
  }
  return {
    send, fail,
    snapshot: () => ({ pending: pending.size, failure: failure?.message ?? null, commands: history.map(record => ({ ...record })) }),
    close() {
      fail(new Error('CDP transport closed for browser cleanup'));
      socket.removeEventListener('message', message);
      socket.removeEventListener('close', closed);
      socket.removeEventListener('error', errored);
    },
  };
}
