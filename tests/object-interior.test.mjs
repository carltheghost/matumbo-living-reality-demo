import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SEAL_INTERIOR_SPEC,
  createObjectInteriorDescriptor,
  isInteriorPathClear,
  createInteriorTransition,
} from "../src/domains/object-interior.js";

test("seal interior specification defines two rings, chamber and inner details",()=>{
  assert.equal(SEAL_INTERIOR_SPEC.archetype,"seal-coin");
  assert.equal(SEAL_INTERIOR_SPEC.geometry.ringCount,2);
  assert.ok(SEAL_INTERIOR_SPEC.geometry.outerRadius>SEAL_INTERIOR_SPEC.geometry.innerRadius);
  assert.ok(SEAL_INTERIOR_SPEC.geometry.innerRadius>SEAL_INTERIOR_SPEC.geometry.chamberRadius);
  assert.equal(SEAL_INTERIOR_SPEC.geometry.innerDetailCount,12);
  assert.equal(SEAL_INTERIOR_SPEC.navigation.cameraMode,"interior-orbit");
});

test("canonical rooms, relics, arenas and generic objects receive interior descriptors",()=>{
  for(const type of ["room","relic","arena","seal","ordinary-object"]){
    const descriptor=createObjectInteriorDescriptor({id:`canonical:${type}`,type});
    assert.equal(descriptor.objectId,`canonical:${type}`);
    assert.equal(descriptor.canonicalRecordUnchanged,true);
    assert.ok(descriptor.geometry);
  }
});

test("interior descriptor accepts explicit canonical interior overrides",()=>{
  const descriptor=createObjectInteriorDescriptor({
    id:"seal:one",
    type:"collectible",
    interior:{archetype:"seal-coin",geometry:{outerRadius:3.1}},
  });
  assert.equal(descriptor.geometry.outerRadius,3.1);
  assert.equal(descriptor.geometry.innerRadius,SEAL_INTERIOR_SPEC.geometry.innerRadius);
});

test("rejects malformed canonical identity and invalid geometry",()=>{
  assert.throws(()=>createObjectInteriorDescriptor({type:"seal"}),/stable id/);
  assert.throws(()=>createObjectInteriorDescriptor({id:"seal",interior:{archetype:"seal",geometry:{outerRadius:-1}}}),/positive finite/);
});

test("swept interior path permits the central aperture but rejects solid ring intersections",()=>{
  const ring=[{x:0,y:2.4,z:0,radius:0.24}];
  assert.equal(isInteriorPathClear({x:0,y:0,z:3},{x:0,y:0,z:0},ring,0.18),true);
  assert.equal(isInteriorPathClear({x:0,y:2.4,z:3},{x:0,y:2.4,z:0},ring,0.18),false);
});

test("interior collision rejects clipping with clearance radius",()=>{
  const wall=[{x:0,y:0,z:0,radius:0.5}];
  assert.equal(isInteriorPathClear({x:-2,y:0,z:0},{x:2,y:0,z:0},wall,0.2),false);
  assert.equal(isInteriorPathClear({x:-2,y:2,z:0},{x:2,y:2,z:0},wall,0.2),true);
});

test("interior path helper rejects invalid endpoints and solids",()=>{
  assert.throws(()=>isInteriorPathClear({x:0,y:0,z:0},{x:NaN,y:0,z:0},[]),/finite/);
  assert.throws(()=>isInteriorPathClear({x:0,y:0,z:0},{x:1,y:0,z:0},[{x:0,y:0,z:0,radius:-1}]),/non-negative radius/);
});

test("smooth transition interpolates and completes with reduced-motion support",()=>{
  const transition=createInteriorTransition({from:{x:0,y:0,z:3},to:{x:0,y:0,z:0},durationMs:900});
  assert.deepEqual(transition.sample(0),{x:0,y:0,z:3,complete:false});
  assert.deepEqual(transition.sample(900),{x:0,y:0,z:0,complete:true});
  const reduced=createInteriorTransition({from:{x:0,y:0,z:3},to:{x:0,y:0,z:0},durationMs:900,reducedMotion:true});
  assert.equal(reduced.durationMs,160);
});
