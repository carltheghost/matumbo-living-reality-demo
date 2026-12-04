import assert from "node:assert/strict";
import {test} from "node:test";
import {createObjectSpaceConnection,objectSpaceDriftLimit,isWithinScaleAwareDrift,canCommitObjectRelocation} from "../src/domains/object-space.js";

test("ObjectSpace derives scale-aware Dmax = 0.05 × S",()=>{
 const c=createObjectSpaceConnection({anchorId:"anchor:coin",parentObjectId:"room:one",anchorPosition:[0,0,0],scale:[2,1,1],ownerId:"tumbo"});
 assert.equal(objectSpaceDriftLimit([2,1,1]),0.1);
 assert.deepEqual(c.allowedDrift,[0.1,0.1,0.1]);
 assert.equal(c.coordinateFrame,"parent-local");
 assert.equal(c.parentObjectId,"room:one");
});
test("ObjectSpace radial drift uses the scale-aware envelope",()=>{
 const c=createObjectSpaceConnection({anchorId:"a",anchorPosition:[0,0,0],scale:[2,2,2]});
 assert.equal(isWithinScaleAwareDrift(c,[0.09,0,0]),true);
 assert.equal(isWithinScaleAwareDrift(c,[0.09,0.09,0]),false);
});
test("only the named owner can commit permanent relocation",()=>{
 const c=createObjectSpaceConnection({anchorId:"a",anchorPosition:[0,0,0],ownerId:"tumbo"});
 assert.equal(canCommitObjectRelocation(c,"tumbo"),true);
 assert.equal(canCommitObjectRelocation(c,"viewer"),false);
});
