import test from 'node:test';
import assert from 'node:assert/strict';

import { createHandle, revoke } from '../src/domains/portal-sessions/opaque-handle.js';
import { enterPortal, returnToLens } from '../src/domains/portal-sessions/entry-return.js';

function handle(serviceId = 'youtube', issuedAt = 100, ttlMs = 100) {
  return createHandle({
    serviceId,
    capabilities: ['resolve-session'],
    issuedAt,
    ttlMs
  });
}

test('enter and return happy path', () => {
  const portalHandle = handle();

  const entered = enterPortal(portalHandle, 'https://www.youtube.com', 110);
  assert.deepEqual(entered, {
    sessionId: portalHandle.handleId,
    destination: 'https://www.youtube.com',
    enteredAt: 110
  });

  const returned = returnToLens(portalHandle, 120);
  assert.deepEqual(returned, {
    sessionId: portalHandle.handleId,
    returnedAt: 120
  });
});

test('double-enter throws', () => {
  const portalHandle = handle('netflix');

  enterPortal(portalHandle, 'https://www.netflix.com', 110);
  assert.throws(
    () => enterPortal(portalHandle, 'https://www.netflix.com', 115),
    /already inside/
  );
});

test('return-without-enter throws', () => {
  const portalHandle = handle('google');

  assert.throws(
    () => returnToLens(portalHandle, 110),
    /not inside/
  );
});

test('forged handle fails closed', () => {
  const original = handle('icloud');
  const forged = Object.freeze({
    ...original,
    handleId: 'h_00000000'
  });

  assert.throws(
    () => enterPortal(forged, 'https://www.icloud.com', 110),
    /invalid opaque portal handle/
  );
});

test('expired handle fails closed', () => {
  const portalHandle = handle('youtube', 100, 10);

  assert.throws(
    () => enterPortal(portalHandle, 'https://www.youtube.com', 110),
    /expired portal handle/
  );
});

test('outputs expose only the opaque handle identifier, not internal identifiers', () => {
  const portalHandle = handle('google', 200, 100);
  const entered = enterPortal(portalHandle, 'https://www.google.com', 210);
  const returned = returnToLens(portalHandle, 220);

  assert.deepEqual(Object.keys(entered).sort(), ['destination', 'enteredAt', 'sessionId']);
  assert.deepEqual(Object.keys(returned).sort(), ['returnedAt', 'sessionId']);
  assert.equal(entered.sessionId, portalHandle.handleId);
  assert.equal(returned.sessionId, portalHandle.handleId);
  assert.equal('serviceId' in entered, false);
  assert.equal('serviceId' in returned, false);
});

test('exact frozen copies and handles from a foreign issuer cannot enter or return', async () => {
  const original = handle('canonical');
  const otherIssuer = await import('../src/domains/portal-sessions/opaque-handle.js?issuer=foreign-entry');
  const foreign = otherIssuer.createHandle({ serviceId: 'foreign', capabilities: ['resolve-session'], issuedAt: 100, ttlMs: 100 });
  enterPortal(original, 'https://example.com', 110);
  for (const candidate of [Object.freeze({ ...original }), foreign]) {
    assert.throws(() => enterPortal(candidate, 'https://example.com', 111), /invalid opaque portal handle/);
    assert.throws(() => returnToLens(candidate, 112), /invalid opaque portal handle/);
  }
  assert.equal(returnToLens(original, 113).sessionId, original.handleId);
});

test('revocation prevents entry using either view and prevents return of an existing portal session', () => {
  const original = handle('revoked-before-entry');
  const revoked = revoke(original);
  for (const candidate of [original, revoked]) {
    assert.throws(() => enterPortal(candidate, 'https://example.com', 110), /invalid opaque portal handle/);
  }
  const entered = handle('revoked-after-entry');
  enterPortal(entered, 'https://example.com', 110);
  const revokedAfterEntry = revoke(entered);
  for (const candidate of [entered, revokedAfterEntry]) {
    assert.throws(() => returnToLens(candidate, 120), /invalid opaque portal handle/);
  }
});
