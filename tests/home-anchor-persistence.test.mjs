import assert from "node:assert/strict";
import {test} from "node:test";
import {
 createHomeAnchor,createHomeAnchorRegistry,createAuthenticatedHomeAnchorPersistence,ANCHOR_PROVENANCE,
} from "../src/domains/home-anchor.js";

function record(id="coin",revision=0){return {id,worldId:"w",worldVersion:"v",ownerId:"tumbo",parentObjectId:"room",
 homeAnchor:{provenance:ANCHOR_PROVENANCE.OWNER_APPROVED,ownerId:"tumbo",revision,toleranceFraction:.05,
 localTransform:{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}}}};}
function storage(map){return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};}
function remoteBackend(){
 const rows=new Map();let deedCount=0;
 const fetchImpl=async(url,options)=>{
  assert.equal(options.headers.Authorization,"Bearer valid-owner-token");
  const path=new URL(url).pathname.split("/").filter(Boolean);
  const objectId=decodeURIComponent(path[7]);const key=[path[4],path[5],path[7]].map(decodeURIComponent).join("/");
  const current=rows.get(key);
  const response=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});
  if(options.method==="GET")return current?response(200,{anchor:current}):response(404,{error:"HOME_ANCHOR_NOT_FOUND"});
  if(path[8]==="recovery"&&path[9]==="complete"){return response(200,{completed:true,expectedRevision:current?.revision});}
  if(path[8]==="recovery"){if(!current||String(current.revision)!==options.headers["If-Match"])return response(412,{});return response(200,{authorized:true,expectedRevision:current.revision,leaseId:"lease-test",expiresAt:Date.now()/1000+10});}
  const body=JSON.parse(options.body);
  if(options.headers["If-Match"]==="absent"){if(current)return response(409,{});rows.set(key,body.anchor);return response(201,{anchor:body.anchor});}
  if(!current||String(current.revision)!==options.headers["If-Match"])return response(412,{});
  if(body.operation==="owner-relocate"&&body.anchor.revision!==current.revision+1)return response(400,{});
  rows.set(key,body.anchor);return response(200,{anchor:body.anchor});
 };
 return {rows,fetchImpl,get deedCount(){return deedCount;}};
}
test("durable authenticated adapter survives registry reconstruction and enforces atomic CAS",async()=>{
 const backend=remoteBackend();
 const persistence=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",fetchImpl:backend.fetchImpl,cache:null});
 const first=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",persistence});
 const a=await first.registerOwnerAnchor({id:"coin",ownerId:"tumbo",parentObjectId:"room"},{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}},{principalId:"tumbo"});
 assert.equal(a.revision,0);assert.equal(first.persistent,true);
 const second=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",persistence});
 const loaded=await second.load("coin");assert.equal(loaded.revision,0);assert.equal(loaded.ownerId,"tumbo");
 const moved=await second.relocate("coin",{position:{x:4,y:5,z:6}},{expectedRevision:0,principalId:"tumbo"});
 assert.equal(moved.revision,1);
 await assert.rejects(first.relocate("coin",{position:{x:7,y:8,z:9}},{expectedRevision:0,principalId:"tumbo"}),/REVISION_CONFLICT/);
});
test("cache never authorizes an anchor and missing canonical anchor remains unanchored",()=>{
 const cache={getItem:()=>JSON.stringify(record()),setItem(){}};
 const persistence=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example",getAccessToken:async()=>null,fetchImpl:async()=>{throw Error("must not call")},cache});
 const registry=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",persistence});
 registry.seed([{id:"unanchored",position:{x:99,y:0,z:0}}]);
 assert.equal(registry.size,0);assert.deepEqual(registry.unanchored,["unanchored"]);
});
test("remote authentication failure prevents reading or writing",async()=>{
 const persistence=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example",getAccessToken:async()=>null,fetchImpl:async()=>{throw Error("network must not be reached")},cache:null});
 await assert.rejects(persistence.readAnchor({worldId:"w",worldVersion:"v",objectId:"coin"}),/AUTH_REQUIRED/);
});

test("two device registries refresh the same durable anchor revision",async()=>{
 const backend=remoteBackend(),storageA=new Map(),storageB=new Map();
 const persistenceA=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",fetchImpl:backend.fetchImpl,cache:storage(storageA)});
 const persistenceB=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",fetchImpl:backend.fetchImpl,cache:storage(storageB)});
 const first=createHomeAnchorRegistry({worldId:"world",worldVersion:"v1",ownerId:"tumbo",persistence:persistenceA,storage:storage(storageA)});
 const second=createHomeAnchorRegistry({worldId:"world",worldVersion:"v1",ownerId:"tumbo",persistence:persistenceB,storage:storage(storageB)});
 await first.registerOwnerAnchor({id:"coin",ownerId:"tumbo"},{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}},{principalId:"tumbo"});
 await second.refresh(["coin"]);
 assert.equal(second.getAnchors()[0].revision,0);
 await first.relocate("coin",{position:{x:5,y:2,z:3}},{expectedRevision:0,principalId:"tumbo"});
 await second.refresh(["coin"]);
 assert.equal(second.getAnchors()[0].revision,1);
 assert.equal(second.getAnchors()[0].position.x,5);
});

test("restart and independent browser caches always reload the authenticated durable anchor",async()=>{
 const backend=remoteBackend();
 const persistenceA=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",fetchImpl:backend.fetchImpl,cache:null});
 const first=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",persistence:persistenceA});
 await first.registerOwnerAnchor({id:"coin",ownerId:"tumbo",parentObjectId:"room"},{position:{x:1,y:2,z:3},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}},{principalId:"tumbo"});
 const restartedPersistence=createAuthenticatedHomeAnchorPersistence({baseUrl:"https://anchors.example/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",fetchImpl:backend.fetchImpl,cache:null});
 const restarted=createHomeAnchorRegistry({worldId:"w",worldVersion:"v",ownerId:"tumbo",persistence:restartedPersistence});
 const loaded=await restarted.load("coin");
 assert.equal(loaded.revision,0);
 assert.equal(loaded.provenance,ANCHOR_PROVENANCE.OWNER_APPROVED);
});

test("relative ObjectSpace API base resolves against the current application origin",async()=>{
 let requested=null;
 const persistence=createAuthenticatedHomeAnchorPersistence({
  baseUrl:"/api/v1/object-space",getAccessToken:async()=>"valid-owner-token",
  fetchImpl:async(url)=>{requested=new URL(url);return {ok:false,status:404,json:async()=>({error:"HOME_ANCHOR_NOT_FOUND"})};},
  cache:null,
 });
 assert.equal(await persistence.readAnchor({worldId:"w",worldVersion:"v",objectId:"coin"}),null);
 assert.equal(requested.pathname,"/api/v1/object-space/worlds/w/v/home-anchors/coin");
});
