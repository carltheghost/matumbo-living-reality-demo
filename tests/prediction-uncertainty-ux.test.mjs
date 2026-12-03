import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sourcePath = new URL("../src/render/simulated-economy-panel.js", import.meta.url);
const phonePath = new URL("../services/vivo/web/phone/vendor/economy/src/render/simulated-economy-panel.js", import.meta.url);
const oddsPath = new URL("../src/domains/odds-feeds.js", import.meta.url);
const [source, phone, odds] = await Promise.all([
  readFile(sourcePath, "utf8"),
  readFile(phonePath, "utf8"),
  readFile(oddsPath, "utf8"),
]);

test("Prediction Exchange labels estimates, market signals, evidence, and verification separately", () => {
  assert.match(source, /Model estimate · NOT AVAILABLE/);
  assert.match(source, /Market signal · NOT AVAILABLE/);
  assert.match(source, /Evidence · UNVERIFIED/);
  assert.match(source, /Resolution · MANUAL SIMULATION/);
  assert.match(source, /Outcome verification · NOT VERIFIED/);
  assert.match(source, /Outcome verification · PENDING/);
  assert.match(source, /not a probability, market quote, confidence score, or forecast/);
});

test("the displayed simulated share cost and pool are never presented as odds", () => {
  assert.match(source, /Cost per share · TUMBO-SIM fluff \(not odds\)/);
  assert.match(source, /pool size is not market odds/);
  assert.match(source, /not a probability/);
});

test("public market prices carry no model confidence or outcome verification", () => {
  assert.match(odds, /quoteType: "market-implied-price"/);
  assert.match(odds, /probabilityEstimate: null/);
  assert.match(odds, /modelConfidence: null/);
  assert.match(odds, /verificationStatus: "provider-reported-unverified"/);
  assert.match(odds, /outcomeVerified: false/);
  assert.match(odds, /oddsStatus: "market-price-observed"/);
});

test("the phone's shipped economy panel is byte-identical to the canonical panel", () => {
  assert.equal(phone, source);
});
