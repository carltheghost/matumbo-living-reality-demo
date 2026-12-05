import assert from "node:assert/strict";
import {test} from "node:test";
import {classifyInteriorContent,assertEvidenceAcceptance} from "../src/domains/interior-content-status.js";
test("content distinguishes present, missing-binding, empty, unavailable and verified",()=>{
 const base={sourceId:"source:1",sourcePath:"information.evidence.writers",value:{writers:2}};
 assert.equal(classifyInteriorContent(base).status,"present");
 assert.equal(classifyInteriorContent({value:base.value,sourcePath:base.sourcePath}).status,"missing-binding");
 assert.equal(classifyInteriorContent({...base,value:[]}).status,"empty");
 assert.equal(classifyInteriorContent({...base,loadError:new Error("fetch failed")}).status,"unavailable");
 const verified=classifyInteriorContent({...base,verificationStatus:"verified"});
 assert.equal(verified.status,"verified");assert.equal(verified.acceptanceEligible,true);
});
test("unavailable and present-but-unverified content cannot satisfy evidence acceptance",()=>{
 const unavailable=classifyInteriorContent({sourceId:"s",sourcePath:"p",loadError:new Error("offline")});
 const present=classifyInteriorContent({sourceId:"s",sourcePath:"p",value:{x:1}});
 assert.throws(()=>assertEvidenceAcceptance([unavailable,present]),/INSUFFICIENT_VERIFIED_EVIDENCE/);
 const verified=classifyInteriorContent({sourceId:"s",sourcePath:"p",value:{x:1},verificationStatus:"verified"});
 assert.deepEqual(assertEvidenceAcceptance([verified]),{verifiedCount:1,accepted:true});
});
