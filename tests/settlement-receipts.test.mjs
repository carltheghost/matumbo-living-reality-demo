import assert from "node:assert/strict";
import { test } from "node:test";
import { createOutcomeContracts } from "../src/domains/outcome-contracts.js";
import { createPersistentContractWorkspace } from "../src/domains/outcome-persistence.js";

const NOW = "2026-12-03T12:00:00.000Z";

function desk() {
  return createOutcomeContracts({ seed: "receipt-verification", now: () => NOW });
}

function book(d) {
  const contract = d.createContract({
    eventId: "evt:receipt-1",
    eventLabel: "Receipt verification fixture",
    outcomes: ["HOME", "AWAY"],
    creator: "house",
  });
  d.join({ contractId: contract.id, participant: "alice", outcome: "HOME", stakeAmount: 60 });
  d.join({ contractId: contract.id, participant: "bob", outcome: "AWAY", stakeAmount: 40 });
  return contract;
}

test("settlement requires a recomputed plan and emits a complete immutable receipt", () => {
  const d = desk();
  const contract = book(d);
  const graded = d.recordResult({ contractId: contract.id, result: "HOME" });
  assert.equal(graded.status, "graded");
  assert.ok(graded.settlementReceipt, "grading emits a pre-settlement verification receipt");
  assert.equal(d.verifySettlementReceipt({ contractId: contract.id }).valid, true);

  const settled = d.settle({ contractId: contract.id });
  const receipt = settled.settlementReceipt;
  assert.equal(settled.status, "settled");
  assert.ok(Object.isFrozen(receipt));
  assert.equal(receipt.type, "matumbo.outcome-settlement-receipt/1");
  assert.equal(receipt.contractId, contract.id);
  assert.equal(receipt.planDigest, graded.grading.planDigest);
  assert.equal(receipt.poolCents, 10000);
  assert.equal(receipt.awardsCents, 10000);
  assert.equal(receipt.rows.length, 1);
  assert.equal(receipt.rows[0].participant, "alice");
  assert.equal(receipt.rows[0].amountCents, 10000);
  assert.equal(receipt.integrityAlgorithm, "fnv1a-32-non-cryptographic");
  assert.equal(d.verifySettlementReceipt({ contractId: contract.id }).valid, true);

  const altered = structuredClone(receipt);
  altered.rows[0].amountCents -= 1;
  assert.equal(d.verifySettlementReceipt({ contractId: contract.id, receipt: altered }).valid, false);
  assert.equal(d.get(contract.id).status, "settled");
});

test("a claim first verifies settlement and carries the exact settlement receipt reference", () => {
  const d = desk();
  const contract = book(d);
  d.recordResult({ contractId: contract.id, result: "HOME" });
  const nft = d.listNfts().find((entry) => entry.contractId === contract.id);
  assert.equal(d.get(contract.id).status, "graded");

  const claim = d.claimAward({ nftId: nft.id, idempotencyKey: "request:claim-1" });
  assert.equal(d.get(contract.id).status, "claimed");
  assert.equal(claim.amount, 100);
  assert.equal(claim.settlementReceiptId, d.get(contract.id).settlementReceipt.receiptId);
  assert.equal(claim.settlementReceiptDigest, d.get(contract.id).settlementReceipt.receiptDigest);
  assert.equal(claim.gradingPlanDigest, d.get(contract.id).grading.planDigest);
  assert.match(claim.receiptId, /^claim:/);
  assert.equal(d.verifyClaimReceipt({ nftId: nft.id }).valid, true);
  assert.deepEqual(d.getClaimReceipt({ nftId: nft.id }), claim);

  const altered = structuredClone(claim);
  altered.amount = 999;
  assert.equal(d.verifyClaimReceipt({ nftId: nft.id, receipt: altered }).valid, false);
  assert.deepEqual(d.claimAward({ nftId: nft.id, idempotencyKey: "request:claim-1" }), claim);
});

test("void refunds and zero-stake outcomes also receive verified finality receipts", () => {
  const d = desk();
  const voided = book(d);
  const refund = d.void({ contractId: voided.id, reason: "event cancelled" });
  assert.equal(refund.status, "voided");
  assert.equal(d.verifySettlementReceipt({ contractId: voided.id }).valid, true);
  const refundNft = d.listNfts().find((entry) => entry.contractId === voided.id);
  const refundClaim = d.claimAward({ nftId: refundNft.id });
  assert.equal(refundClaim.kind, "refund");
  assert.equal(refundClaim.settlementReceiptId, refund.settlementReceipt.receiptId);

  const empty = d.createContract({
    eventId: "evt:no-stakes",
    eventLabel: "No stakes",
    outcomes: ["A", "B"],
    creator: "house",
  });
  const settled = d.recordResult({ contractId: empty.id, result: "A" });
  assert.equal(settled.status, "settled");
  assert.equal(settled.grading.kind, "no_stakes");
  assert.equal(d.verifySettlementReceipt({ contractId: empty.id }).valid, true);
});

test("credential-shaped strings and secret fields are rejected before journal persistence", () => {
  const d = desk();
  assert.throws(() => d.createContract({
    eventId: "evt:secret-rejection",
    eventLabel: "Credential rejection",
    outcomes: ["A", "B"],
    creator: "Bearer synthetic-not-a-real-secret",
  }), /Credential material is forbidden/);

  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const workspace = createPersistentContractWorkspace({
    storage,
    outcomeSeed: "security-test",
    relicSeed: "security-test",
    now: () => Date.parse(NOW),
  });
  assert.throws(() => workspace.vault.mintRelic({
    name: "Rejected record",
    origin: "test",
    creator: "local-test",
    holder: "local-test",
    terms: { accessToken: "synthetic-placeholder-value" },
  }), /Credential fields are forbidden/);
  assert.equal(workspace.vault.listRelics().length, 0);
  assert.equal(workspace.getPersistenceStatus().status, "ok");
});


test("settlement and claim receipts remain verifiable after durable journal replay", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const options = {
    storage,
    outcomeSeed: "receipt-replay",
    relicSeed: "receipt-replay",
    now: () => Date.parse(NOW),
  };
  const first = createPersistentContractWorkspace(options);
  const contract = first.outcomeDesk.createContract({
    eventId: "evt:durable-receipt",
    eventLabel: "Durable receipt fixture",
    outcomes: ["YES", "NO"],
    creator: "house",
  });
  first.outcomeDesk.join({ contractId: contract.id, participant: "alice", outcome: "YES", stakeAmount: 25 });
  first.outcomeDesk.join({ contractId: contract.id, participant: "bob", outcome: "NO", stakeAmount: 25 });
  first.outcomeDesk.recordResult({ contractId: contract.id, result: "YES" });
  const nft = first.outcomeDesk.listNfts().find((entry) => entry.contractId === contract.id);
  const claim = first.outcomeDesk.claimAward({ nftId: nft.id, idempotencyKey: "request:durable-claim" });
  const restored = createPersistentContractWorkspace(options);
  assert.deepEqual(restored.outcomeDesk.getClaimReceipt({ nftId: nft.id }), claim);
  assert.equal(restored.outcomeDesk.verifySettlementReceipt({ contractId: contract.id }).valid, true);
  assert.equal(restored.outcomeDesk.verifyClaimReceipt({ nftId: nft.id }).valid, true);
});
