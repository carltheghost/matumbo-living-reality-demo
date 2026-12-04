import assert from "node:assert/strict";
import {test} from "node:test";
import {buildObjectInformationInterior} from "../src/render/object-interior-content.js";

test("hierarchical manifest projects real identity, six-lens evidence, history and nested objects",()=>{
 const record={id:"root",name:"Root",information:{evidence:{sixLenses:{
  "lens:writers":{value:"writer evidence"},"lens:h2h":{value:"relationship evidence"},
  "lens:form":{value:"form evidence"},"lens:transitive":{value:"transitive evidence"},
  "lens:own-read":{value:"own read"},"lens:possession":{value:"possession evidence"},
 }},provenance:{source:"canonical-source"}},history:[{id:"event:1",kind:"created",detail:"Created"}]};
 const manifest=buildObjectInformationInterior(record,{children:[{id:"child",name:"Child"}]});
 assert.equal(manifest.objectId,"root");
 assert.ok(manifest.nodes.some(n=>n.id==="evidence"));
 assert.equal(manifest.summary.evidenceCount,6);
 assert.equal(manifest.summary.historyCount,1);
 assert.equal(manifest.summary.nestedObjectCount,1);
 assert.equal(manifest.canonicalDataUnchanged,true);
});
test("missing source evidence stays empty rather than fabricated",()=>{
 const manifest=buildObjectInformationInterior({id:"empty-record"});
 const evidence=manifest.nodes.find(n=>n.id==="evidence");
 assert.equal(evidence.content.items.length,0);
 assert.match(evidence.content.emptyReason,/No evidence/);
});
test("nested object references preserve canonical child identity",()=>{
 const manifest=buildObjectInformationInterior({id:"parent"},{children:[{id:"obj_child",name:"Child"}]});
 const child=manifest.nodes.find(n=>n.objectRef==="obj_child");
 assert.equal(child.objectRef,"obj_child");
});
