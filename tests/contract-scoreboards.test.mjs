import {test} from "node:test";
import assert from "node:assert/strict";
import {fetchContractScoreboards} from "../src/domains/contract-scoreboards.js";
import {createContractFlow} from "../src/domains/contract-flow.js";
import {createProposalQueue} from "../src/domains/bot-plaza.js";
import {createOutcomeContracts} from "../src/domains/outcome-contracts.js";
import {createContractLedger} from "../src/domains/contract-ledger.js";

const now = new Date("2026-11-01T03:30:00Z"); // Oct 31 Eastern, before the DST change
const response = events => ({ok:true, json:async () => ({events})});
const college = "mens-college-basketball";
function match(id, title="Home "+id) {
  const status = {type:{state:"pre",completed:false,name:"STATUS_SCHEDULED"}};
  return {id:String(id), date:"2026-11-01T18:00:00Z", status, competitions:[{
    id:String(id), status, competitors:[
      {homeAway:"home", team:{displayName:title, id:String(2*id)}},
      {homeAway:"away", team:{displayName:"Visitor "+id, id:String(2*id+1)}},
    ],
  }]};
}
const queueFor = (fetchEspnRecords, fetchImpl = async () => ({ok:true, json:async()=>[]})) => {
  const queue = createProposalQueue({now:()=>now});
  const desk = createOutcomeContracts({now:()=>now});
  const flow = createContractFlow({now:()=>now, outcomeDesk:desk, proposalQueue:queue,
    ledger:createContractLedger(), fetchEspnRecords, fetchImpl});
  return {flow,queue,desk};
};

test("dated scoreboards are fixed, public, bounded and preserve prior event identities", async () => {
  const requests = [];
  const id = "espn-multi-sport:basketball:nba:123:123:7";
  let active = 0, peak = 0;
  const read = await fetchContractScoreboards({now, knownIds:[id,"https://invalid.example/"], fetchImpl:async (url,options)=>{
    active++;
    peak = Math.max(active,peak);
    await Promise.resolve();
    active--;
    requests.push({url,options});
    return response(url.includes("/nba/") ? [match(124),match(123)] : []);
  }});
  assert.equal(peak,4);
  assert.equal(requests.length,25);
  for (const {url,options} of requests) {
    assert.equal(options.method,"GET");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    assert.equal(new URL(url).origin,"https://site.web.api.espn.com");
  }
  assert.deepEqual(requests.filter(r=>r.url.includes("/nba/")).map(r=>new URL(r.url).searchParams.get("dates")),
    ["20261031","20261101","20261030"]);
  assert.ok(requests.some(r=>r.url.includes(college)&&r.url.endsWith("groups=50")));
  assert.deepEqual(read.records.map(r=>r.id),[id,"espn-multi-sport:basketball:nba:124:124:0"]);
  assert.ok(read.records.every(r=>r.simulation && !r.executable && !r.truthClaim));
});

test("unverified, changed and already started schedules cannot supply a new draft", async () => {
  const read = await fetchContractScoreboards({now, fetchImpl:async url=>{
    if (url.includes("/nhl/")) throw Error("unavailable");
    if (!url.includes("/nba/")) return response([]);
    const cancelled = match(1);
    cancelled.status.type.name="STATUS_CANCELED";
    const final = match(2);
    final.status.type={state:"post",completed:true,name:"STATUS_FINAL"};
    final.date="2026-10-31T18:00:00Z";
    const unknownTime = match(3);
    unknownTime.competitions[0].timeValid=false;
    return response([cancelled, final, unknownTime, match(4,"TBD"), {...match(5),synthetic:true},
      {...match(6), date:"2026-11-01T03:00:00Z"},
      match(7,url.includes("20261031")?"Old":"Replacement"),match(8)]);
  }});
  const {flow}=queueFor(async()=>read);
  const result=await flow.scanAndQueue();
  assert.equal(result.errors.length,2);
  assert.equal(result.coverage.successful,22);
  assert.equal(read.records.length,2,"keep completed records for existing books");
  assert.equal(result.coverage.upcoming,1);
  assert.equal(result.proposals.length,1);
  assert.match(result.proposals[0].eventId,/:8:8:0$/);
});

test("repeated explicit scans span leagues and page through all games without duplicates or approvals",async()=>{
  const read=await fetchContractScoreboards({now,fetchImpl:async url=>{
    if(url.includes("/nhl/"))return response([match(999)]);
    if(url.includes("/"+college+"/"))return response(Array.from({length:102},(_,i)=>match(i+1)));
    return response([]);
  }});
  const {flow,queue,desk}=queueFor(async()=>read);
  const before=desk.list();
  for (const [size,remaining] of [[48,55],[48,7],[7,0],[0,0]]) {
    const result=await flow.scanAndQueue();
    assert.equal(result.proposals.length,size);
    assert.equal(result.coverage.remaining,remaining);
    if (remaining===55) assert.ok(result.proposals.some(p=>p.eventId.includes(":nhl:")));
  }
  const pending=queue.getProposals({status:"pending"});
  assert.equal(pending.length,103);
  assert.equal(new Set(pending.map(p=>p.eventId)).size,103);
  assert.deepEqual(desk.list(),before);
});

test("name-only quotes stay withheld for separate leagues with an identical matchup",async()=>{
  const read=await fetchContractScoreboards({now,fetchImpl:async url=>
    response(url.includes("college-basketball")?[match(23)]:[])});
  const {flow}=queueFor(async()=>read,async()=>({ok:true,json:async()=>({markets:[{
    ticker:"X",title:"Home 23 vs Visitor 23",yes_price:.5,updated_time:new Date().toISOString(),
  }]})}));
  const result=await flow.scanAndQueue();
  assert.equal(result.proposals.length,2);
  assert.ok(result.proposals.every(p=>flow.quoteForProposal(p.id)===null));
});
