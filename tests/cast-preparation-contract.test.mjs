import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const fixtureUrl = new URL('./fixtures/cast-preparation-scenarios.json', import.meta.url);
const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));

const REQUIRED_SCENARIOS = [
  'receiver-binding-approved',
  'receiver-binding-denied',
  'replayed-handshake',
  'wrong-session-world',
  'expired-session',
  'revoked-session',
  'receiver-disconnect',
  'receiver-reconnect',
  'test-adapter-presentation',
  'receiver-secret-storage',
  'pc-listener-prohibition',
  'cast-tailscale-separation',
];

test('cast preparation fixture is explicitly non-production and not an M1 contract', () => {
  assert.equal(fixture.fixtureSchema, 'matumbo.cast-preparation-scenarios/v0');
  assert.equal(fixture.fixtureOnly, true);
  assert.equal(fixture.notSessionContract, true);
  assert.equal(fixture.baseCommit, '553163f62f09c1750b24da94bb35526958cf4712');
});

test('cast preparation covers every required handshake, lifecycle, isolation and security scenario', () => {
  const ids = fixture.scenarios.map((scenario) => scenario.id);
  assert.deepEqual([...ids].sort(), [...REQUIRED_SCENARIOS].sort());
  assert.equal(new Set(ids).size, ids.length, 'scenario IDs must be unique');
  for (const scenario of fixture.scenarios) {
    assert.ok(scenario.category);
    assert.ok(scenario.expected);
  }
});

test('cast preparation fixture preserves all owner security prohibitions', () => {
  assert.deepEqual(fixture.securityInvariants, {
    pcListener: false,
    customSsdpMdnsDaemon: false,
    exposedDocker: false,
    unauthenticatedTvToPcWebSocket: false,
    persistentReceiverCredentials: false,
    castTrafficThroughTailscale: false,
    platformManagedPhoneToSelectedReceiverDiscoveryOnly: true,
  });
});

test('fixture has no credential, endpoint, or device secret fields', () => {
  const serialized = JSON.stringify(fixture);
  assert.doesNotMatch(serialized, /(?:password|accessToken|refreshToken|privateKey|clientSecret|apiKey)\s*"?\s*:/i);
  assert.doesNotMatch(serialized, /wss?:\/\//i);
});
