import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createForecastLauncher, forecastBoardUrl } from "../src/render/simulated-economy-panel.js";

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


test("desktop and phone launchers preserve the deployment prefix", () => {
  for (const path of ["src/render", "services/vivo/web/phone/vendor/economy/src/render", "phone/vendor/economy/src/render"]) {
    assert.equal(forecastBoardUrl(`https://app.example/demo/${path}/simulated-economy-panel.js?v=1`),
      "https://app.example/demo/forecast-board.html");
  }
});

test("only an explicit click checks the local snapshot and no demo state is sent", async () => {
  const reads = [], opened = [], closed = [];
  let available = false;
  const root = {
    createElement(tagName) {
      return {
        tagName, children: [], setAttribute() {},
        append(...nodes) { this.children.push(...nodes); },
        addEventListener(name, callback) { this[name] = callback; },
      };
    },
    defaultView: {
      open(url) {
        assert.equal(url, "about:blank");
        return { location: { replace: url => opened.push(url) }, close: () => closed.push(true) };
      },
      async fetch(url, options) {
        reads.push({ url, ...options });
        return { ok: available, headers: { get: () => "text/html" } };
      },
    },
  };
  const section = createForecastLauncher(root);
  const [snapshot, live] = section.children.find(node => node.className === "prediction-actions").children;
  assert.equal(live.href, "http://127.0.0.1:3000/?embed=1");
  assert.equal(live.rel, "noopener noreferrer");
  assert.equal(reads.length, 0);
  await snapshot.click();
  assert.equal(reads.length, 1);
  assert.equal(reads[0].method, "HEAD");
  assert.equal(reads[0].mode, "same-origin");
  assert.equal(reads[0].credentials, "omit");
  assert.equal(reads[0].redirect, "error");
  assert.equal(reads[0].url, forecastBoardUrl());
  assert.equal(closed.length, 1);
  assert.equal(opened.length, 0);
  assert.ok(section.children.some(el => /Snapshot unavailable/.test(el.textContent)));
  available = true;
  await snapshot.click();
  assert.deepEqual(opened, [forecastBoardUrl()]);
  assert.equal(snapshot.disabled, false);
});
