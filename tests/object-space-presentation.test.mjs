import test from "node:test";
import assert from "node:assert/strict";
import { projectObjectInformation, projectOriginalSealRegions } from "../src/render/object-space-information.js";
import {
  createObjectSpacePresentationSnapshot,
  validateObjectSpacePresentationSnapshot,
  createMultiEndpointObjectSpacePublisher,
} from "../src/presentation/object-space-presentation.js";

const viewContext = {
  schema: "matumbo.view-context/v1",
  worldId: "world-1",
  worldVersion: "v1",
  sessionId: "session-phone",
  presenterId: "phone",
  receiverId: "tv-1",
  cameraAuthority: "phone",
  cameraMode: "presenter",
  viewRevision: 7,
  camera: {
    position: { x: 0, y: 1, z: 5 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    target: { x: 0, y: 0, z: 0 },
  },
  selectedObjectId: "obj_0123456789abcdef0123456789abcdef",
};
const objectIndex = {
  worldVersion: "v1",
  objectIds: [viewContext.selectedObjectId],
};

test("generic ObjectSpace projection contains canonical evidence, history and nested children", () => {
  const record = {
    identity: { objectId: viewContext.selectedObjectId },
    worldId: "world-1",
    worldVersion: "v1",
    label: "Evidence Vault",
    semanticSurface: { regions: [{ regionId: "lens:writers", label: "Writers" }] },
    information: {
      evidence: { sixLenses: { writers: { result: "source-backed" }, h2h: null } },
      history: [{ eventId: "event-1", occurredAt: "2026-12-01T00:00:00Z", label: "Created" }],
    },
  };
  const content = projectObjectInformation(record, {
    children: [{ identity: { objectId: "obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }, label: "Nested relic" }],
  });
  assert.equal(content.objectId, viewContext.selectedObjectId);
  assert.ok(content.items.some((item) => item.kind === "evidence" && item.sourceId === "lens:writers"));
  assert.ok(content.items.some((item) => item.kind === "history" && item.eventId === "event-1"));
  assert.ok(content.items.some((item) => item.kind === "object" && item.objectRef === "obj_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
});

test("generic empty interiors are rejected rather than populated with synthetic data", () => {
  assert.throws(() => projectObjectInformation({
    identity: { objectId: viewContext.selectedObjectId },
    information: {},
  }), /EMPTY_OBJECT_INTERIOR/);
});

test("Original Seal projection requires four canonical nonempty source-addressed regions", () => {
  const objectId = viewContext.selectedObjectId;
  const regions = [
    "seal:ring:outer", "seal:ring:inner", "seal:chamber", "seal:core",
  ].map((regionId, index) => ({
    regionId, label: regionId, ownerObjectId: objectId,
    parentRegionId: index ? ["seal:ring:outer", "seal:ring:inner", "seal:chamber"][index - 1] : null,
    depth: index + 1, navigationTarget: "target:" + index, empty: false,
    contentCount: 1,
    content: [{
      contentId: regionId + ":content", kind: "evidence", label: regionId,
      value: { source: regionId }, sourcePath: "information." + regionId,
      ownerObjectId: objectId, present: true,
    }],
  }));
  const seal = { objectId, interiorRegions: regions };
  const projected = projectOriginalSealRegions(seal);
  assert.deepEqual(projected.map((region) => region.regionId), [
    "seal:ring:outer", "seal:ring:inner", "seal:chamber", "seal:core",
  ]);
  assert.ok(projected.every((region) => region.contentCount === 1 && region.content[0].present));
  assert.throws(() => projectOriginalSealRegions({
    ...seal,
    interiorRegions: regions.map((region, index) => index === 2 ? { ...region, content: [], contentCount: 0 } : region),
  }), /REGION_CONTENT_INVALID/);
});

test("same ViewContext and interior content are bound to one endpoint session", () => {
  const objectSpace = {
    schema: "matumbo.object-space-content/1",
    objectId: viewContext.selectedObjectId,
    items: [{ kind: "evidence", id: "lens:writers", sourceId: "lens:writers", label: "Writers" }],
  };
  const interior = {
    objectId: viewContext.selectedObjectId,
    regionId: "seal:ring:inner",
    parentRegionId: "seal:ring:outer",
    depth: 2,
    navigationTarget: "surface:inner-ring",
    content: [{ contentId: "lens:writers", kind: "evidence", label: "Writers",
      value: "actual source value", sourcePath: "information.evidence.sixLenses.writers",
      ownerObjectId: viewContext.selectedObjectId, present: true }],
  };
  const snapshot = createObjectSpacePresentationSnapshot({ viewContext, objectSpace, interior, objectIndex });
  assert.equal(snapshot.viewRevision, 7);
  assert.equal(snapshot.interior.regionId, "seal:ring:inner");
  assert.equal(snapshot.interior.content[0].value, "actual source value");
  assert.equal(validateObjectSpacePresentationSnapshot(snapshot, {
    objectIndex, expectedSessionId: "session-phone", expectedReceiverId: "tv-1",
  }).interior.regionId, "seal:ring:inner");
  assert.throws(() => validateObjectSpacePresentationSnapshot(snapshot, {
    objectIndex, expectedSessionId: "another-session",
  }), /SESSION_MISMATCH/);
});

test("presentation snapshot rejects empty interiors and mismatched world selection", () => {
  const objectSpace = {
    schema: "matumbo.object-space-content/1",
    objectId: viewContext.selectedObjectId,
    items: [{ kind: "evidence", id: "ev", sourceId: "ev", label: "Evidence" }],
  };
  assert.throws(() => createObjectSpacePresentationSnapshot({
    viewContext, objectSpace, interior: { objectId: viewContext.selectedObjectId, regionId: "empty", content: [] }, objectIndex,
  }), /EMPTY_INTERIOR/);
  assert.throws(() => createObjectSpacePresentationSnapshot({
    viewContext: { ...viewContext, selectedObjectId: null }, objectSpace,
    interior: { objectId: viewContext.selectedObjectId, regionId: "evidence", content: [{}] }, objectIndex,
  }), /SELECTION_MISMATCH/);
});


test("multi-endpoint publisher sends identical interior content with endpoint-specific session bindings", async () => {
  const objectSpace = {
    schema: "matumbo.object-space-content/1",
    objectId: viewContext.selectedObjectId,
    items: [{ kind: "evidence", id: "lens:writers", sourceId: "lens:writers", label: "Writers" }],
  };
  const interior = {
    objectId: viewContext.selectedObjectId, regionId: "seal:ring:inner",
    depth: 2, content: [{ contentId: "lens:writers", kind: "evidence", label: "Writers",
      value: "canonical value", sourcePath: "information.evidence.sixLenses.writers",
      ownerObjectId: viewContext.selectedObjectId, present: true }],
  };
  const received = [];
  const endpoints = ["tv-cast", "projector-qr"].map((id) => ({
    id,
    bindSnapshot: async (base) => ({
      ...base,
      sessionId: "session-" + id,
      receiverId: id,
      viewContext: { ...base.viewContext, sessionId: "session-" + id, receiverId: id },
    }),
    bindUpdate: async update => ({...update,sessionId:"session-"+id,receiverId:id,
      viewContext:{sessionId:"session-"+id,receiverId:id}}),
    async publishSnapshot(snapshot) { received.push(snapshot); },
    async publishUpdate() {},
  }));
  const publisher = createMultiEndpointObjectSpacePublisher({
    getViewContext: async () => viewContext,
    getObjectIndex: async () => objectIndex,
    endpoints,
  });
  const result = await publisher.publish(interior, objectSpace);
  assert.equal(result.endpoints.every((entry) => entry.delivered), true);
  assert.equal(received.length, 2);
  assert.notEqual(received[0].sessionId, received[1].sessionId);
  assert.equal(received[0].viewRevision, received[1].viewRevision);
  assert.deepEqual(received[0].interior.content, received[1].interior.content);
});

test("endpoint update fanout preserves exact canonical content and receiver sessions",async()=>{
 const objectSpace={schema:"matumbo.object-space-content/1",objectId:viewContext.selectedObjectId,
  items:[{kind:"evidence",id:"lens:writers",sourceId:"lens:writers",label:"Writers"}]};
 const interior={objectId:viewContext.selectedObjectId,regionId:"seal:ring:inner",depth:2,
  content:[{contentId:"lens:writers",kind:"evidence",label:"Writers",value:"canonical",sourcePath:"information.evidence.sixLenses.writers",ownerObjectId:viewContext.selectedObjectId,present:true}]};
 const sent=[];
 const endpoints=["tv","projector"].map(id=>({
  id,bindSnapshot:async base=>({...base,sessionId:"s-"+id,receiverId:id,viewContext:{...base.viewContext,sessionId:"s-"+id,receiverId:id}}),
  bindUpdate:async update=>({...update,sessionId:"s-"+id,receiverId:id,viewContext:{sessionId:"s-"+id,receiverId:id}}),
  publishSnapshot:async()=>{},publishUpdate:async update=>sent.push(update),
 }));
 const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>viewContext,getObjectIndex:async()=>objectIndex,endpoints});
 await publisher.publish(interior,objectSpace);
 const update={worldId:"world-1",worldVersion:"v1",viewRevision:8,objectId:viewContext.selectedObjectId,
  regionId:"seal:ring:inner",content:interior.content,canonicalMutation:false};
 const result=await publisher.publishUpdate(update);
 assert.equal(result.every(item=>item.delivered),true);assert.equal(sent.length,2);
 assert.notEqual(sent[0].sessionId,sent[1].sessionId);
 assert.deepEqual(sent[0].content,sent[1].content);
});
test("endpoint cannot substitute canonical content while preserving object and region IDs",async()=>{
 const objectSpace={schema:"matumbo.object-space-content/1",objectId:viewContext.selectedObjectId,
  items:[{kind:"evidence",id:"lens:writers",sourceId:"lens:writers",label:"Writers"}]};
 const interior={objectId:viewContext.selectedObjectId,regionId:"seal:ring:inner",content:[{contentId:"lens:writers",kind:"evidence",label:"Writers",value:"canonical",sourcePath:"information.evidence.sixLenses.writers",ownerObjectId:viewContext.selectedObjectId,present:true}]};
 const endpoints=[{id:"bad-tv",bindSnapshot:async base=>({...base,sessionId:"bad-session",receiverId:"bad-tv",
  viewContext:{...base.viewContext,sessionId:"bad-session",receiverId:"bad-tv"},
  interior:{...base.interior,content:[{...base.interior.content[0],value:"tampered"}]}}),
  bindUpdate:async update=>({...update,sessionId:"bad-session",receiverId:"bad-tv",viewContext:{sessionId:"bad-session",receiverId:"bad-tv"}}),
  publishSnapshot:async()=>{},publishUpdate:async()=>{}}];
 const publisher=createMultiEndpointObjectSpacePublisher({getViewContext:async()=>viewContext,getObjectIndex:async()=>objectIndex,endpoints});
 const result=await publisher.publish(interior,objectSpace);
 assert.equal(result.endpoints[0].delivered,false);
 assert.match(result.endpoints[0].error,/DIVERGED/);
});

test("generic six-lens projection retains missing source addresses without inventing values",()=>{
 const objectId=viewContext.selectedObjectId;
 const projected=projectObjectInformation({
  identity:{objectId},information:{evidence:{sixLenses:{writers:{value:"real writer source"},h2h:null,form:{status:"missing"}}}},
 });
 const missing=projected.items.find(item=>item.id==="lens:h2h");
 const statusMissing=projected.items.find(item=>item.id==="lens:form");
 assert.ok(missing&&statusMissing);
 assert.equal(missing.present,false);
 assert.equal(statusMissing.present,false);
 assert.equal(missing.sourcePath,"information.evidence.sixLenses.h2h");
 assert.equal(statusMissing.sourcePath,"information.evidence.sixLenses.form");
 assert.match(missing.summary,/unavailable/);
 assert.match(statusMissing.summary,/unavailable/);
});

test("generic ObjectSpace interior can be populated by canonical description and metadata without synthetic evidence",()=>{
 const projected=projectObjectInformation({id:viewContext.selectedObjectId,description:"Canonical object description",metadata:{origin:"catalogue"}});
 assert.ok(projected.items.some(item=>item.sourceId==="record.description"&&item.summary==="Canonical object description"));
 assert.ok(projected.items.some(item=>item.sourceId==="record.metadata"&&item.summary.includes("catalogue")));
});
