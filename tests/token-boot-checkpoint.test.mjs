import test from 'node:test';
import assert from 'node:assert/strict';
import {createTokenEngine} from '../src/domains/token.js';
import {bootToken, TOKEN_STORAGE_KEY, LEGACY_STORAGE_KEY} from '../src/domains/token-boot.js';
import {loadTokenEngine, serializeTokenEngine} from '../src/domains/token-store.js';
import {createEconomicRuntime, ECONOMIC_STORAGE_KEY} from '../src/domains/economic-runtime.js';

function browserStore(t, entries = []) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const rows = new Map(entries);
  const storage = {getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value)};
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: storage});
  t.after(() => prior ? Object.defineProperty(globalThis, 'localStorage', prior) : delete globalThis.localStorage);
  return {rows, storage};
}

test('fresh boot saves its exact owner before Compute-only activity and reload restores the paired history', async t => {
  const {rows, storage} = browserStore(t);
  const engine = createTokenEngine();
  const api = bootToken({engine, seed: false, install: false});
  t.after(() => api.dispose());
  assert.equal(rows.get(TOKEN_STORAGE_KEY), serializeTokenEngine(engine), 'boot must save the owner even before a later token receipt');
  const runtime = createEconomicRuntime({engine, storage});
  t.after(() => runtime.dispose());
  runtime.account.fundDemo({fundingId: 'compute-only', amountUsd: 25});
  runtime.account.spendVerified({spendId: 'usage-only', providerId: 'openai', amountUsd: 2});
  runtime.exchange.record({receiptId: 'usage-only', providerId: 'openai', model: 'local-rehearsal', inputTokens: 7, outputTokens: 3, reportedCostUsd: 2, verified: true});
  runtime.timeline.append({type: 'provider.usage', source: 'openai', payload: {receiptId: 'usage-only'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(rows.has(ECONOMIC_STORAGE_KEY));
  const restoredEngine = loadTokenEngine(rows.get(TOKEN_STORAGE_KEY));
  const restored = createEconomicRuntime({engine: restoredEngine, storage});
  t.after(() => restored.dispose());
  assert.equal(restored.snapshot().restoreStatus, 'restored-validated-local-bundle');
  assert.deepEqual(restored.account.snapshot(), runtime.account.snapshot());
  assert.deepEqual(restored.exchange.snapshot(), runtime.exchange.snapshot());
  assert.deepEqual(restored.timeline.snapshot(), runtime.timeline.snapshot());
  assert.equal(restored.account.snapshot().balanceUsd, 23);
  assert.deepEqual(restoredEngine.ledger._journals, engine.ledger._journals);
});

test('initial checkpoint never overwrites existing or legacy recovery evidence and respects persist=false', async t => {
  for (const entries of [[[TOKEN_STORAGE_KEY, '{invalid']], [[LEGACY_STORAGE_KEY, '{legacy']]]) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const rows = new Map(entries);
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value)}});
    try {
      const api = bootToken({engine: createTokenEngine(), seed: false, install: false});
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual([...rows], entries);
      api.dispose();
    } finally { prior ? Object.defineProperty(globalThis, 'localStorage', prior) : delete globalThis.localStorage; }
  }
  const {rows} = browserStore(t);
  const api = bootToken({engine: createTokenEngine(), seed: false, install: false, persist: false});
  t.after(() => api.dispose());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows.size, 0);
});

test('late simulation activity cannot replace malformed recovery bytes', async t => {
  const recovery = '{unfinished';
  const {rows} = browserStore(t, [[TOKEN_STORAGE_KEY, recovery]]);
  const engine = createTokenEngine();
  const api = bootToken({engine, seed: false, install: false});
  t.after(() => api.dispose());
  engine.faucet('u:checkpoint-test', 'TUMBO', 1, {idempotencyKey: 'synthetic:late-receipt'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows.get(TOKEN_STORAGE_KEY), recovery);
});

test('late activity does not overwrite a separately changed checkpoint', async t => {
  const {rows} = browserStore(t);
  const engine = createTokenEngine();
  const api = bootToken({engine, seed: false, install: false});
  t.after(() => api.dispose());
  const otherEngine = createTokenEngine();
  otherEngine.faucet('u:other-checkpoint', 'TUMBO', 1, {idempotencyKey: 'synthetic:other'});
  const newer = serializeTokenEngine(otherEngine);
  rows.set(TOKEN_STORAGE_KEY, newer);
  engine.faucet('u:checkpoint-test', 'TUMBO', 1, {idempotencyKey: 'synthetic:late-receipt'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows.get(TOKEN_STORAGE_KEY), newer);
});

test('a fresh owner still persists ordinary later demo receipts', async t => {
  const {rows} = browserStore(t);
  const engine = createTokenEngine();
  const api = bootToken({engine, seed: false, install: false});
  t.after(() => api.dispose());
  engine.faucet('u:checkpoint-test', 'TUMBO', 1, {idempotencyKey: 'synthetic:late-receipt'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows.get(TOKEN_STORAGE_KEY), serializeTokenEngine(engine));
});
