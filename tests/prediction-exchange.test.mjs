import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { decodeBoard, filterRows, readLimited } from "../src/render/exchange/snapshot.js";

const fixture = {
  home: "City", away: "United", league: "L", sport: "soccer",
  startTime: "2026-12-15T10:00:00Z", probabilities: [.4,.2,.4],
  markets: [{ question: "Both teams score?", probability: .5 }]
};
function board(rows) {
  const data = {now: 1234, leagues: [{rows:[]}, {name:"Test League",rows}]};
  const base64 = gzipSync(JSON.stringify(data)).toString("base64");
  return new Blob(['<script>throw Error()</script><script id="snapshot" type="application/octet-stream">',
    base64, '</script>']).stream();
}
test("decode the inert snapshot, keeping every fixture and each related question", async () => {
  const rows = Array.from({length:1501}, () => fixture);
  rows.push({...fixture,home:"First",startTime:"2026-12-14T10:00:00Z",markets:[]});
  const snapshot = await decodeBoard(board(rows));
  assert.equal(snapshot.leagues, 1);
  assert.equal(snapshot.rows.length, 1502);
  assert.equal(snapshot.questions, 3003);
  assert.equal(snapshot.rows[0].home, "First");
  assert.equal(filterRows(snapshot.rows, "soccer", " fiRST ").length, 1);
  assert.equal(filterRows(snapshot.rows, "hockey", "city").length, 0);
  assert.equal(filterRows(snapshot.rows, "", "test league").length, 1502);
});
test("fail closed on non-boards, invalid matches and probabilities", async () => {
  await assert.rejects(decodeBoard(new Blob(["<script>alert(1)</script>"]).stream()), /Missing snapshot/);
  for (const invalid of [{probabilities:[.5,.4,.5]}, {probabilities:[2,0,-1]}, {startTime:"invalid"},
    {markets:[{question:"Invalid", probability:1.1}]}]) {
    await assert.rejects(decodeBoard(board([{...fixture,...invalid}])), /Invalid fixture/);
  }
});
test("limit the HTML and decompressed streams even without Content-Length", async () => {
  await assert.rejects(readLimited(new Blob(["1234"]).stream(),3), /size limit/);
  assert.equal(await readLimited(new Blob(["1234"]).stream(),4),"1234");
});
