import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../src/main.js", import.meta.url), "utf8");

test("public contract-feed reads are reachable from visible user actions only", () => {
  assert.match(source, /onScanRequested:\s*\(\)\s*=>\s*runUserRequestedContractScan\(\)/);
  assert.match(source, /onRefreshEvidence:[\s\S]{0,220}?await runUserRequestedContractScan\(\)/);
  assert.match(source, /function runUserRequestedContractScan\(\)[\s\S]{0,220}?contractFlow\.scanAndQueue\(\)/);

  assert.doesNotMatch(source, /runAutomaticContractScan|AUTO_CONTRACT_SCAN/);
  assert.doesNotMatch(source, /void runUserRequestedContractScan\(\)/);
  assert.doesNotMatch(
    source,
    /addEventListener\(["'](?:online|pageshow|visibilitychange)["'][\s\S]{0,260}?runUserRequestedContractScan\(/,
  );
  assert.match(source, /if\s*\(requestedContractScanInFlight\)\s*return requestedContractScanInFlight/);
});

function mountScanOwner(scanAndQueue) {
  const block = source.slice(source.indexOf("let requestedContractScanInFlight"), source.indexOf("// Luna Companion is a scripted local guide:"));
  const events = [];
  let refreshes = 0;
  let publications = 0;
  const window = {};
  runInNewContext(block, {
    window,
    contractFlow: { scanAndQueue },
    contractAtelierConsole: { refresh: () => { refreshes += 1; } },
    projectionBridge: { emitIntent: (...event) => events.push(event) },
    publishContractWorld: () => { publications += 1; },
  });
  return { owner: window.__TUMBO_CONTRACT_SCAN__, events, counts: () => ({ refreshes, publications }) };
}

test("mounting is quiet and simultaneous explicit scans share one canonical result", async () => {
  let calls = 0;
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { owner, events, counts } = mountScanOwner(() => { calls += 1; return pending; });
  await Promise.resolve();
  assert.equal(calls, 0, "creating the owner must not read a public feed");
  const first = owner.scanNow();
  const second = owner.scanNow();
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);
  const result = { proposals: [{ id: "draft" }], automation: { graded: [{ id: "existing-contract" }] } };
  finish(result);
  assert.equal(await first, result);
  assert.equal(owner.getLastScan(), result);
  assert.deepEqual(counts(), { refreshes: 1, publications: 1 });
  assert.equal(events[0][0], "projection.contract-public-graded");
});

test("a failed explicit scan remains visible and allows the next requested scan", async () => {
  let calls = 0;
  const { owner, events, counts } = mountScanOwner(() => {
    calls += 1;
    if (calls === 1) throw new Error("fixture provider unavailable");
    return { proposals: [{ id: "recovered" }], drafts: [], errors: [] };
  });
  const failed = await owner.scanNow();
  assert.equal(failed.errors[0], "fixture provider unavailable");
  assert.equal(owner.getLastScan(), failed);
  assert.ok(Object.isFrozen(failed));
  assert.equal(events.length, 0);
  assert.deepEqual(counts(), { refreshes: 0, publications: 0 });
  const recovered = await owner.scanNow();
  assert.equal(calls, 2);
  assert.equal(recovered.proposals[0].id, "recovered");
  assert.equal(owner.getLastScan(), recovered);
});
