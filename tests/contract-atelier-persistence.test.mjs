import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersistentContractAtelier, CONTRACT_ATELIER_STORAGE_KEY } from '../src/domains/contract-atelier-persistence.js';
import { createTokenEngine } from '../src/domains/token.js';
import { getTumboSupplyPolicy } from '../src/domains/token-supply-policy.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
function fixture() {
  let now = NOW;
  const values = new Map(), storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  return { values, storage, load: () => createPersistentContractAtelier({ storage, seed: 'manual', now: () => now }), advance: () => { now += 1000; } };
}
const create = studio => studio.createContract({ type: 'pool', role: 'house', topic: 'custom', title: 'Exact saved house pool', logic: 'accepted', outcomes: ['YES', 'NO'], housePool: { mode: 'pool', capacity: '100' } });

test('manual current-owner house declarations, exact contributions and resolution replay without touching tokens', () => {
  const engine = createTokenEngine(), ledger = engine.ledger, policy = getTumboSupplyPolicy(), journalCount = ledger.journalCount();
  const h = fixture(), studio = h.load(), contract = create(studio);
  studio.registerHouse({ contractId: contract.id, house: 'Tumbo', capitalUnits: 6001, operationId: 'tumbo-register' });
  studio.registerHouse({ contractId: contract.id, house: 'Visitor', capital: '39.99', operationId: 'visitor-register' });
  const contribution = { contractId: contract.id, house: 'Tumbo', amountUnits: 1001, operationId: 'tumbo-commit' };
  studio.joinHousePool(contribution); studio.joinHousePool(contribution);
  h.advance(); studio.placeStake({ contractId: contract.id, side: 'YES', amount: 5 });
  studio.placeStake({ contractId: contract.id, side: 'NO', amount: 10 });
  h.advance(); studio.resolveContract({ contractId: contract.id, facts: { accepted: true } });
  const restored = h.load();
  assert.deepEqual(restored.list(), studio.list());
  assert.deepEqual(restored.getHousePool(contract.id), studio.getHousePool(contract.id));
  assert.equal(restored.getHousePool(contract.id).contributions.length, 1);
  assert.equal(restored.getHousePool(contract.id).committedCapitalUnits, 1001);
  assert.equal(restored.getHousePool(contract.id).availableCapitalUnits, 8999);
  assert.equal(restored.getHousePool(contract.id).investorPayouts.available, false);
  assert.equal(restored.get(contract.id).resolution.payouts[0].amount, 15);
  assert.equal(restored.getSnapshot().persistence.status, 'restored');
  assert.throws(() => restored.placeStake({ contractId: contract.id, side: 'YES', amount: 1 }), /resolved/);
  assert.equal(engine.ledger, ledger); assert.equal(ledger.journalCount(), journalCount); assert.deepEqual(getTumboSupplyPolicy(), policy);
});

test('portable manual backups preserve idempotency and reject float, reused operation or old LMSR aliases atomically', () => {
  const h = fixture(), studio = h.load(), contract = create(studio);
  studio.registerHouse({ contractId: contract.id, house: 'Tumbo', capital: '50.01', operationId: 'registration' });
  const imported = createPersistentContractAtelier({ storage: null, now: () => NOW }); imported.importState(studio.exportState());
  assert.deepEqual(imported.list(), studio.list());
  assert.deepEqual(imported.registerHouse({ contractId: contract.id, house: 'Tumbo', capitalUnits: 5001, operationId: 'registration' }), studio.getHousePool(contract.id));
  for (const action of [
    () => studio.registerHouse({ contractId: contract.id, house: 'Tumbo', capital: '50.02', operationId: 'registration' }),
    () => studio.joinHousePool({ contractId: contract.id, house: 'Tumbo', amount: 0.01, operationId: 'bad-float' }),
    () => studio.joinHousePool({ contractId: contract.id, house: 'Tumbo', amount: '1' }),
    () => studio.createContract({ type: 'yes_no', role: 'house', topic: 'custom', title: 'Old alternate owner', logic: 'yes', liquidityB: 100 }),
  ]) {
    const before = studio.exportState(), saved = h.values.get(CONTRACT_ATELIER_STORAGE_KEY);
    assert.throws(action); assert.equal(studio.exportState(), before); assert.equal(h.values.get(CONTRACT_ATELIER_STORAGE_KEY), saved);
  }
  assert.equal(Object.hasOwn(studio, 'sellPosition'), false);
});

test('manual persistence failure is atomic and a successful retry creates one new contract', () => {
  const h = fixture(), studio = h.load(), write = h.storage.setItem, before = studio.exportState();
  h.storage.setItem = () => { throw new Error('Quota full'); };
  assert.throws(() => create(studio), /was not changed.*Quota full/); assert.equal(studio.exportState(), before);
  h.storage.setItem = write; create(studio); assert.equal(studio.list().length, 4); assert.equal(h.load().list().length, 4);
});

test('unknown commands, mismatched digests and malformed exact-unit requests preserve saved history', () => {
  const h = fixture(), studio = h.load(); create(studio); const original = studio.exportState();
  for (const mutate of [j => { j.commands[0].method = 'sellPosition'; }, j => { j.stateDigest = 'forged'; }, j => { j.commands[0].input.housePool.capacity = '0.001'; }, j => { j.commands[0].input.wallet = 'real'; }, j => { j.simulation = false; }]) {
    const journal = JSON.parse(original); mutate(journal); assert.throws(() => studio.importState(JSON.stringify(journal)));
    assert.equal(studio.exportState(), original); assert.equal(h.values.get(CONTRACT_ATELIER_STORAGE_KEY), original);
  }
  let read = false;
  assert.throws(() => studio.createContract({ get title() { read = true; return 'No'; } }), /accessor/); assert.equal(read, false);
  const cyclic = {}; cyclic.self = cyclic;
  assert.throws(() => studio.resolveContract({ facts: cyclic }), /cycle/); assert.equal(studio.exportState(), original);
});

test('damaged manual journals stay held until explicit recovery, and stale tabs must reload first', () => {
  const h = fixture(); h.values.set(CONTRACT_ATELIER_STORAGE_KEY, 'damaged original'); const held = h.load();
  assert.equal(held.getSnapshot().persistence.status, 'held'); assert.throws(() => create(held), /held/);
  assert.equal(h.values.get(CONTRACT_ATELIER_STORAGE_KEY), 'damaged original'); held.reset();
  const first = h.load(), stale = h.load(), contract = create(first), raw = h.values.get(CONTRACT_ATELIER_STORAGE_KEY);
  for (const action of [() => create(stale), () => stale.reset(), () => stale.importState(first.exportState())]) assert.throws(action, /Another tab/);
  assert.equal(h.values.get(CONTRACT_ATELIER_STORAGE_KEY), raw);
  stale.reloadFromStorage(); stale.placeStake({ contractId: contract.id, side: 'YES', amount: 1 });
  assert.equal(h.load().get(contract.id).stakes.length, 1);
});

test('manual read-only snapshots and contribution generation never add commands or rewrite storage', () => {
  const h = fixture(), studio = h.load(), contract = create(studio), raw = h.values.get(CONTRACT_ATELIER_STORAGE_KEY);
  studio.getSnapshot(); studio.list(); studio.createContribution(); studio.getHousePool(contract.id);
  assert.equal(h.values.get(CONTRACT_ATELIER_STORAGE_KEY), raw); assert.equal(studio.getSnapshot().commandCount, 1);
});
