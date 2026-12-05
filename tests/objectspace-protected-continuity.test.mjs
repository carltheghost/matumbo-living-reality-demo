import test from 'node:test';
import assert from 'node:assert/strict';
import {buildObjectSpaceRecord,createObjectSpaceConnection,isWithinScaleAwareDrift,OBJECT_SPACE_CONTENT_SCHEMA} from '../src/domains/object-space.js';
import {createHomeAnchor,compareAndSwapHomeAnchor,reconcileHomeAnchors} from '../src/domains/home-anchor.js';
import {createViewContextSnapshot,createViewContextUpdate,applyViewContextUpdate,assertViewContextPermission} from '../src/domains/view-context.js';

const objectId='obj_'+'1'.repeat(32), ownerId='owner';
test('moving the connection retains object identity and content references; radial drift stays bounded',()=>{
 const content={schema:OBJECT_SPACE_CONTENT_SCHEMA,objectId,items:[{kind:'evidence',id:'ev',sourceId:'source',label:'Evidence'},{kind:'object',id:'child',objectRef:'obj_'+'2'.repeat(32),label:'Child'}]};
 const connection=createObjectSpaceConnection({anchorId:'anchor',anchorPosition:[0,0,0],scale:[2,2,2],ownerId});
 const before=buildObjectSpaceRecord({objectId,connection,content});
 const after=buildObjectSpaceRecord({objectId,connection:{...connection,position:[0.05,0,0]},content:before.content});
 assert.equal(after.objectId,before.objectId);assert.deepEqual(after.content,before.content);
 assert.equal(isWithinScaleAwareDrift(connection,[0.05,0,0]),true);
 assert.equal(isWithinScaleAwareDrift(connection,[0.09,0.09,0]),false);
 assert.throws(()=>buildObjectSpaceRecord({objectId:'other',connection,content}),/same canonical object ID/);
});
test('home anchors reject observation as authority and enforce owner/revision CAS',()=>{
 const transform={position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:2,y:2,z:2}};
 const record={id:objectId,worldId:'world',worldVersion:'v1',ownerId,homeAnchor:{localTransform:transform}};
 const anchor=createHomeAnchor(record);
 const proposed={localTransform:{...transform,position:{x:1,y:0,z:0}}};
 assert.throws(()=>compareAndSwapHomeAnchor(anchor,proposed,{principalId:'other',expectedRevision:0}),/OWNER_REQUIRED/);
 assert.throws(()=>compareAndSwapHomeAnchor(anchor,proposed,{principalId:ownerId,expectedRevision:1}),/REVISION_CONFLICT/);
 const next=compareAndSwapHomeAnchor(anchor,proposed,{principalId:ownerId,expectedRevision:0});
 assert.equal(next.objectId,anchor.objectId);assert.equal(next.anchorId,anchor.anchorId);assert.equal(next.revision,1);
 const missing=reconcileHomeAnchors([{id:objectId,ownerId}],[{id:objectId,localTransform:transform}]);
 assert.equal(missing.anchors.length,0);assert.equal(missing.temporaryObservedFallback[0].authoritative,false);
});
test('ViewContext revisions are ordered and camera permission does not authorize content or object mutation',()=>{
 const options={worldVersion:'v1',objectIds:[objectId]};
 const snapshot=createViewContextSnapshot({worldId:'world',worldVersion:'v1',sessionId:'session',presenterId:'presenter',receiverId:null,cameraAuthority:'presenter',cameraMode:'presenter',viewRevision:0,camera:{position:{x:0,y:0,z:1},quaternion:{x:0,y:0,z:0,w:1},target:{x:0,y:0,z:0}},selectedObjectId:null},options);
 const update=createViewContextUpdate(snapshot,{selectedObjectId:objectId},options);
 const next=applyViewContextUpdate(snapshot,update,options);assert.equal(next.selectedObjectId,objectId);
 assert.throws(()=>applyViewContextUpdate(next,update,options),/stale or out-of-order/);
 assert.throws(()=>assertViewContextPermission('object.edit',['view:read','view:control']),/FORBIDDEN/);
 assert.throws(()=>assertViewContextPermission('content.resolve',['view:read','view:control']),/FORBIDDEN/);
});
