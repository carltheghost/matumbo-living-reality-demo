/** Test-only loopback HTTPS transport. Uses public Node HTTP/TLS APIs only.
 * The server accepts one TLS group and refuses resumed sessions. Its forwarded
 * group is an attestation of that fixed policy, not a server-side group getter.
 * Clients independently observe the negotiated group with getEphemeralKeyInfo.
 * No browser, production credential, production authority or TLS bypass exists.
 */
import https from 'node:https';
import http from 'node:http';
import { constants } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TLS_GROUP = 'X25519MLKEM768';
export const TLS_PROTOCOL = 'TLSv1.3';
const RESERVED = 'x-matumbo-fixture-';
const BODY_LIMIT = 8192;
const RESPONSE_LIMIT = 256 * 1024;
const TIMEOUT_MS = 15000;
const HOP_HEADERS = new Set(['connection', 'keep-alive', 'proxy-authenticate',
  'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding',
  'upgrade', 'expect', 'content-length']);

function failure(code, name = 'Error') {
  const error = new Error('TEST_TRANSPORT_FAILED');
  error.code = code; error.name = name;
  return error;
}
function safeCode(error) {
  return /^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code ?? '') ? error.code : 'TRANSPORT_FAILED';
}
function loopbackURL(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== '127.0.0.1' ||
      !url.port || !Number.isInteger(Number(url.port)) || Number(url.port) < 1 ||
      Number(url.port) > 65535 || url.username || url.password || url.hash)
    throw failure('LOOPBACK_HTTPS_REQUIRED');
  return url;
}
function boundedTimeout(value) {
  if (!Number.isInteger(value) || value < 1 || value > 30000)
    throw failure('INVALID_TIMEOUT');
  return value;
}
function fileBytes(path) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw failure('ABSOLUTE_FILE_REQUIRED');
  const info = statSync(path);
  if (!info.isFile() || info.size > 32768) throw failure('INVALID_TLS_FILE');
  return readFileSync(path);
}

/** No redirects, external hosts, certificate exceptions or session reuse. */
export async function requestRaw(value, {
  method = 'GET', headers = {}, body = null, signal, ca,
  group = TLS_GROUP, timeoutMs = TIMEOUT_MS,
} = {}) {
  const url = loopbackURL(value);
  if (!['GET', 'POST', 'HEAD'].includes(method)) throw failure('INVALID_METHOD');
  if (![TLS_GROUP, 'X25519'].includes(group)) throw failure('INVALID_TLS_GROUP');
  if (!ca || !(typeof ca === 'string' || Buffer.isBuffer(ca))) throw failure('EXPLICIT_CA_REQUIRED');
  if (body !== null && typeof body !== 'string' && !Buffer.isBuffer(body))
    throw failure('INVALID_REQUEST_BODY');
  const bytes = body === null ? null : Buffer.from(body);
  if (bytes && bytes.length > BODY_LIMIT) throw failure('REQUEST_TOO_LARGE');
  const timeout = boundedTimeout(timeoutMs);
  if (signal?.aborted) throw failure('ABORT_ERR', 'AbortError');
  return new Promise((resolve, reject) => {
    let evidence = null, finished = false;
    const timer = setTimeout(() => req.destroy(failure('TRANSPORT_TIMEOUT')), timeout);
    const settle = (error, result) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    let req;
    try {
      req = https.request(url, { method, headers, ca, signal, agent: false,
        rejectUnauthorized: true, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3',
        ecdhCurve: group, maxHeaderSize: 16384,
      }, response => {
        if (!evidence) { response.destroy(); settle(failure('TLS_EVIDENCE_MISSING')); return; }
        const chunks = []; let size = 0;
        response.on('data', chunk => {
          size += chunk.length;
          if (size > RESPONSE_LIMIT) {
            response.destroy(); req.destroy(); settle(failure('RESPONSE_TOO_LARGE')); return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => settle(null, {
          status: response.statusCode, headers: response.headers,
          body: Buffer.concat(chunks).toString('utf8'), transport: evidence,
        }));
        response.on('error', () => settle(failure('RESPONSE_STREAM_FAILED')));
        response.on('aborted', () => settle(failure('RESPONSE_ABORTED')));
      });
      req.on('socket', socket => socket.once('secureConnect', () => {
        const actual = socket.getEphemeralKeyInfo();
        const observed = { protocol: socket.getProtocol(), group: actual?.name ?? null,
          authorized: socket.authorized === true, reused: socket.isSessionReused() };
        if (!observed.authorized || observed.reused || observed.protocol !== TLS_PROTOCOL ||
            observed.group !== group) {
          req.destroy(failure('TLS_NEGOTIATION_MISMATCH')); return;
        }
        evidence = Object.freeze(observed);
      }));
      req.on('error', cause => {
        const error = failure(safeCode(cause), cause.name === 'AbortError' ? 'AbortError' : 'Error');
        error.handshakeRejected = !evidence && cause.code === 'EPROTO' &&
          /handshake failure|no suitable key share|no shared group/i.test(cause.message ?? '');
        settle(error);
      });
      req.end(bytes);
    } catch (error) { clearTimeout(timer); settle(failure(safeCode(error))); }
  });
}

function cleanHeaders(headers) {
  const connectionNames = new Set(String(headers.connection ?? '').toLowerCase().split(',').map(x => x.trim()));
  return Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !HOP_HEADERS.has(name.toLowerCase()) && !connectionNames.has(name.toLowerCase()) &&
    !name.toLowerCase().startsWith(RESERVED)));
}
function deny(response, status, code) {
  if (response.headersSent || response.destroyed) { response.destroy(); return; }
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'connection': 'close' });
  response.end(JSON.stringify({ error: code }));
}

/** The private Unix backend may start after the public URL has been returned. */
export async function startServer({ socketPath, certPath, keyPath, bridgeToken }) {
  if (typeof socketPath !== 'string' || !isAbsolute(socketPath) || Buffer.byteLength(socketPath) > 100)
    throw failure('PRIVATE_UNIX_SOCKET_REQUIRED');
  const parent = statSync(dirname(socketPath));
  if (!parent.isDirectory() || (parent.mode & 0o077) !== 0 ||
      (process.getuid && parent.uid !== process.getuid())) throw failure('PRIVATE_UNIX_DIRECTORY_REQUIRED');
  if (typeof bridgeToken !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(bridgeToken))
    throw failure('INVALID_BRIDGE_TOKEN');
  const cert = fileBytes(certPath), key = fileBytes(keyPath);
  const sockets = new Set(), upstream = new Set();
  const server = https.createServer({ cert, key,
    minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', ecdhCurve: TLS_GROUP,
    secureOptions: constants.SSL_OP_NO_TICKET,
    requestTimeout: TIMEOUT_MS, headersTimeout: 5000, keepAliveTimeout: 1000,
    maxHeaderSize: 8192,
  }, (request, response) => {
    const tls = request.socket;
    if (!tls.encrypted || tls.getProtocol() !== TLS_PROTOCOL || tls.isSessionReused()) {
      tls.destroy(); return;
    }
    if (!['GET', 'POST', 'HEAD'].includes(request.method) || !request.url.startsWith('/') ||
        request.url.startsWith('//')) { deny(response, 400, 'INVALID_REQUEST'); return; }
    const length = request.headers['content-length'];
    if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > BODY_LIMIT)) {
      deny(response, 413, 'REQUEST_TOO_LARGE'); request.resume(); return;
    }
    let pending = null, size = 0, rejected = false;
    const chunks = [];
    const timer = setTimeout(() => {
      rejected = true; pending?.destroy(); deny(response, 504, 'UPSTREAM_TIMEOUT');
    }, TIMEOUT_MS);
    const stop = () => { clearTimeout(timer); pending?.destroy(); };
    response.once('close', stop);
    request.once('aborted', stop);
    request.once('error', stop);
    request.on('data', chunk => {
      if (rejected) return;
      size += chunk.length;
      if (size > BODY_LIMIT) {
        rejected = true; chunks.length = 0; deny(response, 413, 'REQUEST_TOO_LARGE'); return;
      }
      chunks.push(chunk);
    });
    request.once('end', () => {
      if (rejected || response.destroyed) return;
      const outgoing = cleanHeaders(request.headers);
      outgoing.host = `127.0.0.1:${server.address().port}`;
      outgoing['content-length'] = String(size);
      outgoing[RESERVED + 'token'] = bridgeToken;
      outgoing[RESERVED + 'protocol'] = tls.getProtocol();
      outgoing[RESERVED + 'group'] = TLS_GROUP;
      outgoing[RESERVED + 'source'] = 'single-group-server-policy';
      outgoing[RESERVED + 'reused'] = 'false';
      pending = http.request({ socketPath, method: request.method, path: request.url,
        headers: outgoing, agent: false, maxHeaderSize: 16384,
      }, received => {
        const output = []; let outputSize = 0;
        received.on('data', chunk => {
          outputSize += chunk.length;
          if (outputSize > RESPONSE_LIMIT) {
            received.destroy(); deny(response, 502, 'UPSTREAM_RESPONSE_TOO_LARGE'); return;
          }
          output.push(chunk);
        });
        received.once('end', () => {
          if (response.destroyed || response.headersSent) return;
          const headers = cleanHeaders(received.headers);
          headers['content-length'] = String(outputSize);
          response.writeHead(received.statusCode, headers);
          response.end(Buffer.concat(output));
        });
        received.once('error', () => deny(response, 502, 'UPSTREAM_STREAM_FAILED'));
        received.once('aborted', () => deny(response, 502, 'UPSTREAM_ABORTED'));
      });
      upstream.add(pending);
      pending.once('close', () => upstream.delete(pending));
      pending.once('error', () => deny(response, 503, 'UPSTREAM_UNAVAILABLE'));
      pending.end(Buffer.concat(chunks));
    });
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  // No stateful session cache: browsers retry with a full handshake. The request
  // gate also rejects reuse if a runtime nevertheless resumes a connection.
  server.on('newSession', (_id, _data, callback) => callback());
  server.on('resumeSession', (_id, callback) => callback(null, null));
  server.on('tlsClientError', () => {});
  server.on('clientError', (_error, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  let closing = false;
  return Object.freeze({
    url: `https://127.0.0.1:${server.address().port}`,
    tlsPolicy: Object.freeze({ protocol: TLS_PROTOCOL, group: TLS_GROUP,
      source: 'single-group-server-policy', resumedSessions: 'rejected' }),
    close: () => new Promise(resolve => {
      if (closing) { resolve(); return; }
      closing = true;
      for (const request of upstream) request.destroy();
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  });
}

async function inputJSON() {
  let size = 0; const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 65536) throw failure('CONFIG_TOO_LARGE');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw failure('INVALID_CONFIG_JSON'); }
}
async function main() {
  const mode = process.argv[2], input = await inputJSON();
  if (mode === '--serve') {
    const service = await startServer(input);
    let stopping = false;
    const stop = async () => { if (stopping) return; stopping = true; await service.close(); };
    process.once('SIGTERM', stop); process.once('SIGINT', stop);
    process.stdout.write(JSON.stringify({ url: service.url, tlsPolicy: service.tlsPolicy }) + '\n');
  } else if (mode === '--request') {
    try {
      const result = await requestRaw(input.url, { ...input, ca: fileBytes(input.caPath) });
      process.stdout.write(JSON.stringify(result) + '\n');
    } catch (error) {
      const expected = input.group === 'X25519' && error.handshakeRejected === true;
      process.stdout.write(JSON.stringify({ status: null, errorCode: safeCode(error),
        kind: expected ? 'TLS_HANDSHAKE_REJECTED' : 'TRANSPORT_FAILED' }) + '\n');
      if (!expected) process.exitCode = 1;
    }
  } else throw failure('INVALID_MODE');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({ status: null, errorCode: safeCode(error) }) + '\n');
    process.exitCode = 1;
  });
}
