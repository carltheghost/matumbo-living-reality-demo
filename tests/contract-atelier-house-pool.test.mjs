import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTRACT_ATELIER_MARKET_TYPES,
  CONTRACT_ATELIER_ROLES,
  CONTRACT_ATELIER_STAKE_UNIT,
  createContractAtelier,
} from "../src/domains/contract-atelier.js";

const NOW = "2026-09-21T12:00:00.000Z";
const atelier = (seed = "canonical-contract-types") => createContractAtelier({ seed, now: () => NOW });

test("the canonical market vocabulary is home/away, over/under, and yes/no", () => {
  assert.deepEqual([...CONTRACT_ATELIER_MARKET_TYPES], ["home_away", "over_under", "yes_no"]);
  assert.deepEqual([...CONTRACT_ATELIER_ROLES].sort(), ["house", "player"]);
});

test("yes/no contracts open with explicit YES and NO outcomes", () => {
  const desk = atelier();
  const contract = desk.createContract({
    type: "yes_no", role: "house", topic: "custom",
    title: "Will the project finish?", logic: "project finishes",
  });
  assert.deepEqual(contract.outcomes, ["YES", "NO"]);
  assert.equal(contract.role, "house");
  assert.equal(contract.status, "open");
  assert.equal(contract.simulation, true);
  assert.equal(contract.realMoney, false);
});

test("home/away and over/under markets preserve their own outcome labels", () => {
  const desk = atelier();
  const homeAway = desk.createContract({
    type: "home_away", role: "player", topic: "sports",
    title: "Home side wins", logic: "home side wins",
    outcomes: ["HOME", "AWAY"],
  });
  const overUnder = desk.createContract({
    type: "over_under", role: "house", topic: "sports",
    title: "Total points", logic: "total exceeds line",
    outcomes: ["OVER", "UNDER", "PUSH"],
  });
  assert.deepEqual(homeAway.outcomes, ["HOME", "AWAY"]);
  assert.deepEqual(overUnder.outcomes, ["OVER", "UNDER", "PUSH"]);
  assert.equal(homeAway.role, "player");
  assert.equal(overUnder.role, "house");
});

test("legacy pool contracts remain simulated and resolve through their declared outcomes", () => {
  const desk = atelier("legacy-pool");
  const market = desk.createContract({
    type: "pool", role: "house", topic: "weather",
    title: "Rain pool", logic: "rain arrives", outcomes: ["RAIN", "DRY"],
  });
  const stake = desk.placeStake({ contractId: market.id, side: "RAIN", amount: 10 });
  const resolved = desk.resolveContract({
    contractId: market.id, facts: { "rain arrives": true },
  });
  assert.equal(stake.unit, CONTRACT_ATELIER_STAKE_UNIT);
  assert.equal(resolved.resolution.winningSide, "RAIN");
  assert.equal(resolved.simulation, true);
  assert.equal(resolved.realMoney, false);
  assert.equal(resolved.wagering, false);
  assert.equal(resolved.settlement, false);
});
