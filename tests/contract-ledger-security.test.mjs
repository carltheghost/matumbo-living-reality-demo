import assert from "node:assert/strict";
import { test } from "node:test";
import { createContractLedger } from "../src/domains/contract-ledger.js";

test("contract ledger rejects credential fields and credential-shaped text before append", () => {
  const ledger = createContractLedger();
  assert.throws(() => ledger.record({
    contractId: "contract:credential-test",
    type: "created",
    payload: { nested: { accessToken: "synthetic-placeholder" } },
  }), /Credential fields are forbidden/);
  assert.throws(() => ledger.record({
    contractId: "contract:credential-text",
    type: "audit_note",
    reason: "Bearer synthetic-placeholder",
  }), /Credential material is forbidden/);
  assert.equal(ledger.getAuditView().length, 0);
});

test("accepted ledger evidence is copied and deeply immutable", () => {
  const ledger = createContractLedger();
  const payload = { simulated: true, source: { name: "local-fixture" } };
  const entry = ledger.record({
    contractId: "contract:receipt",
    type: "created",
    payload,
  });
  payload.source.name = "changed-after-append";
  assert.equal(entry.payload.source.name, "local-fixture");
  assert.ok(Object.isFrozen(entry.payload));
  assert.ok(Object.isFrozen(entry.payload.source));
});
