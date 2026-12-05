import test from 'node:test';
import assert from 'node:assert/strict';
import { createTokenEngine } from '../src/domains/token.js';
import { loadTokenEngine, serializeTokenEngine } from '../src/domains/token-store.js';
import { createSimulatedEconomy } from '../src/domains/simulated-economy.js';
import { createEconomicRuntime, ECONOMIC_STORAGE_KEY } from '../src/domains/economic-runtime.js';
import { ECONOMIC_POOLS, economicJson } from '../src/domains/economic-kernel.js';
import { getTumboSupplyPolicy } from '../src/domains/token-supply-policy.js';

const at = Date.UTC(2026, 11, 4);
function storage() { const rows = new Map(); return { getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value) }; }
function request(runtime) {
  return runtime.finance.paymentRequest({ actor: 'u:creator', payer: 'u:you', creator: 'u:creator',
    provider: 'u:provider', treasury: ECONOMIC_POOLS.operations, amountFluff: 100,
    creatorFluff: 30, providerFluff: 60, treasuryFluff: 10, expiresAt: at + 10000,
    refundUntil: at + 20000, terms: 'Reviewed local service', idempotencyKey: 'service' });
}

test('finance attaches to the current owner without replacing house reserves, journals or 40T policy', () => {
  const engine = createTokenEngine(), store = storage();
  engine.faucet('u:you', 'TUMBO', 2000, { idempotencyKey: 'fund' });
  const economy = createSimulatedEconomy({ engine, storage: store, seedLiquidity: false, now: () => new Date(at).toISOString() });
  const pool = economy.createHousePool({ name: 'Existing reserve', capacityFluff: 1000, idempotencyKey: 'pool' }).pool;
  const held = economy.reserveHousePoolContribution({ poolId: pool.id, contributor: 'you', amountFluff: 500, idempotencyKey: 'reserve' });
  const ledger = engine.ledger, quotes = engine._issuedQuotes;
  const existing = serializeTokenEngine(engine), existingEscrow = engine.balance('sys:escrow', 'TUMBO');
  const runtime = createEconomicRuntime({ engine, storage: store, clock: () => at });
  assert.equal(engine.ledger, ledger); assert.equal(engine._issuedQuotes, quotes);
  assert.equal(serializeTokenEngine(engine), existing);
  const payment = request(runtime);
  runtime.finance.paymentAuthorize({ actor: 'u:you', paymentId: payment.id, idempotencyKey: 'authorize' });
  runtime.finance.paymentFulfill({ actor: 'u:provider', paymentId: payment.id, evidence: 'Local delivery', idempotencyKey: 'deliver' });
  assert.equal(engine.balance('sys:escrow', 'TUMBO'), existingEscrow);
  assert.equal(economy.verify().ok, true);
  assert.equal(runtime.kernel.proof().conserved, true);
  assert.deepEqual(runtime.snapshot().supplyPolicy, getTumboSupplyPolicy());
  assert.equal(runtime.snapshot().supplyPolicy.intendedMaximum.wholeTumbo, '40000000000000');
  assert.equal(runtime.persist(), true);
  // The existing reservation owner can continue after the new finance receipt.
  economy.releaseHousePoolContribution({ poolId: pool.id, contributionId: held.contribution.id, actor: 'you', idempotencyKey: 'release' });
  assert.equal(economy.verify().ok, true);
  const current = loadTokenEngine(serializeTokenEngine(engine)), currentLedger = current.ledger;
  const restored = createEconomicRuntime({ engine: current, storage: store, clock: () => at });
  assert.equal(restored.snapshot().restoreStatus, 'restored-validated-local-bundle');
  assert.equal(current.ledger, currentLedger);
  assert.equal(current.balance('sys:escrow', 'TUMBO'), 0);
  assert.equal(restored.finance.snapshot().payments[0].status, 'fulfilled');
  const restoredEconomy = createSimulatedEconomy({ engine: current, storage: store, seedLiquidity: false });
  assert.equal(restoredEconomy.verify().ok, true);
  assert.equal(current.ledger, currentLedger);
  restored.kernel.pay({ from: 'u:you', to: 'u:visitor', amountFluff: 1, idempotencyKey: 'continued' });
  assert.equal(restoredEconomy.verify().ok, true);
  assert.equal(restored.kernel.proof().conserved, true);
  runtime.dispose(); restored.dispose();
});

test('missing or corrupt domain checkpoints never replace canonical receipts or permit a fresh funded owner', () => {
  const engine = createTokenEngine(), store = storage();
  engine.faucet('u:you', 'TUMBO', 100, { idempotencyKey: 'fund' });
  const runtime = createEconomicRuntime({ engine, storage: store, clock: () => at });
  runtime.kernel.fundPool({ from: 'u:you', purpose: 'rewards', amountFluff: 20, idempotencyKey: 'rewards' });
  const raw = serializeTokenEngine(engine), current = loadTokenEngine(raw), ledger = current.ledger;
  assert.throws(() => createEconomicRuntime({ engine: current, storage: storage() }), /matching domain checkpoint/);
  assert.equal(current.ledger, ledger); assert.equal(serializeTokenEngine(current), raw);
  const bad = storage(); bad.setItem(ECONOMIC_STORAGE_KEY, '{bad JSON');
  assert.throws(() => createEconomicRuntime({ engine: current, storage: bad }), /matching domain checkpoint/);
  assert.equal(serializeTokenEngine(current), raw);
  runtime.dispose();
});

test('a rejected checkpoint stays inspectable and cannot be overwritten by later commands or teardown', () => {
  const engine = createTokenEngine(), store = storage();
  store.setItem(ECONOMIC_STORAGE_KEY, '{bad JSON');
  const before = serializeTokenEngine(engine);
  const runtime = createEconomicRuntime({ engine, storage: store });
  assert.match(runtime.snapshot().restoreStatus, /stored-history-rejected/);
  assert.throws(() => runtime.account.fundDemo({ fundingId: 'new', amountUsd: 10 }), /history is held/);
  assert.throws(() => request(runtime), /history is held/);
  assert.equal(runtime.persist(), false);
  runtime.dispose();
  assert.equal(serializeTokenEngine(engine), before);
  assert.equal(store.getItem(ECONOMIC_STORAGE_KEY), '{bad JSON');
});

test('another tab checkpoint blocks direct compute mutations and kernel finance commands before changes', () => {
  const engine = createTokenEngine(), store = storage();
  const runtime = createEconomicRuntime({ engine, storage: store, clock: () => at });
  assert.equal(runtime.persist(), true);
  const current = loadTokenEngine(serializeTokenEngine(engine));
  const newer = createEconomicRuntime({ engine: current, storage: store, clock: () => at });
  newer.account.fundDemo({ fundingId: 'new-tab', amountUsd: 2 });
  assert.equal(newer.persist(), true);
  const before = runtime.exportState(), durable = store.getItem(ECONOMIC_STORAGE_KEY);
  assert.throws(() => runtime.account.fundDemo({ fundingId: 'stale', amountUsd: 9 }), /Another tab/);
  assert.throws(() => request(runtime), /Another tab/);
  assert.equal(runtime.exportState(), before);
  runtime.dispose();
  assert.equal(store.getItem(ECONOMIC_STORAGE_KEY), durable);
  newer.dispose();
});

test('economic metadata rejects accessors and sparse arrays before invoking untrusted reads', () => {
  let reads = 0;
  const input = Object.defineProperty({}, 'value', { enumerable: true, get() { reads++; return 1; } });
  assert.throws(() => economicJson(input), /plain data/);
  assert.equal(reads, 0);
  assert.throws(() => economicJson(new Array(2)), /plain data/);
  const cyclic = {}; cyclic.self = cyclic;
  assert.throws(() => economicJson(cyclic), /acyclic/);
});
