import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "../vendor/three-r179.1/build/three.module.js";
import { createLivingRealityProjection } from "../src/core/demo-projection.js";
import { createObjectInteriorScene } from "../src/render/object-interior.js";
import { isInteriorPathClear } from "../src/domains/object-interior.js";
import { createWorldMovement } from "../src/render/world-movement.js";
import { createObjectSpaceRuntime } from "../src/render/object-space-runtime.js";

// Execute the production mount adapter, with the real public record, runtime,
// movement owner and Three geometry. A mounted count alone missed this defect.
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const mountSource = main.slice(main.indexOf("  mountInterior(record, manifest,"), main.indexOf("\n  onSnapshot: ({reason,snapshot})"));

function labelDocument() {
  return { createElement() { return { width: 0, height: 0, getContext() {
    return { clearRect() {}, fillRect() {}, fillText() {} };
  } }; } };
}

function fullyVisibleSprite(sprite, camera) {
  const center = sprite.getWorldPosition(new THREE.Vector3()).applyMatrix4(camera.matrixWorldInverse);
  const scale = sprite.getWorldScale(new THREE.Vector3());
  return [-1, 1].every(x => [-1, 1].every(y => {
    const corner = new THREE.Vector3(center.x + x * scale.x / 2, center.y + y * scale.y / 2, center.z)
      .applyMatrix4(camera.projectionMatrix);
    return Math.abs(corner.x) < 0.95 && Math.abs(corner.y) < 0.95 && corner.z >= -1 && corner.z <= 1;
  }));
}

for (const viewport of [{ name: "desktop", width: 1308, height: 786 }, { name: "narrow phone", width: 320, height: 844 }]) {
  test("production generic entry shows real canonical content and its label on " + viewport.name, async t => {
    const previousDocument = globalThis.document;
    globalThis.document = labelDocument();
    t.after(() => { if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument; });
    const world = createLivingRealityProjection().world;
    const record = world.entities.find(item => item.kind === "semantic-block" && item.contents?.length);
    const unchangedRecord = JSON.stringify(record);
    const scene = new THREE.Scene(), position = new THREE.Vector3(-7.8, 0.07, -3.2);
    const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    object.position.copy(position); scene.add(object);
    const camera = new THREE.PerspectiveCamera(52, viewport.width / viewport.height, 0.1, 220);
    camera.position.set(0, 10, 190);
    const controls = { target: new THREE.Vector3(), enabled: true, minDistance: 7, maxDistance: 65,
      update() { camera.lookAt(this.target); camera.updateMatrixWorld(true); }, addEventListener() {}, removeEventListener() {} };
    const worldVersion = "framing-public-world";
    const movement = createWorldMovement({ THREE, camera, controls, worldVersion,
      documentRoot: { addEventListener() {}, removeEventListener() {} },
      getObjectIndex: () => ({ worldVersion, objectIds: new Set([record.id]) }),
      resolveObjectPosition: () => position.clone(),
    });
    let mounted, geometry;
    const context = { THREE, scene, protectedInspectionHost: null, canonicalObjectIdOf: value => value.id,
      canonicalObjectRecords: world.entities, raycastTargets: [object],
      resolveMovementObjectPosition: () => position.clone(), resolveCanonicalSceneObject: () => object,
      objectSpaceWorldVersion: worldVersion, worldMovement: movement,
      createObjectInteriorScene: options => (mounted = createObjectInteriorScene(options)),
    };
    const adapter = runInNewContext("({" + mountSource + "})", context);
    const runtime = createObjectSpaceRuntime({ movement, worldVersion, reducedMotion: true,
      resolveRecord: id => id === record.id ? record : null,
      getSessionContext: () => movement.getSessionContext(),
      mountInterior(...args) { return geometry = adapter.mountInterior(...args); },
    });
    const timer = setInterval(() => movement.update(0.05), 2);
    t.after(() => { clearInterval(timer); runtime.destroy(); movement.destroy(); object.geometry.dispose(); object.material.dispose(); });
    await runtime.enterInside(record.id);
    controls.update(); scene.updateMatrixWorld(true);
    assert.equal(runtime.getInsideSnapshot().mountedArtifactCount, 11);
    assert.equal(isInteriorPathClear(geometry.entry, geometry.inside, geometry.solids, geometry.clearanceRadius), true);
    const artifact = mounted.group.getObjectsByProperty("isMesh", true).find(node =>
      node.userData.interiorContentItem && node.userData.present === true && node.userData.sourcePath === "contents[0]");
    assert.ok(artifact, "the public object's own contents must remain the source of the spatial artifact");
    const label = mounted.group.getObjectByName("interior-artifact-label:" + artifact.userData.contentId);
    assert.ok(label?.isSprite, "the actual world-anchored artifact label must be constructed");
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    assert.equal(frustum.intersectsObject(artifact), true, "mounted canonical content is outside the production camera frustum");
    assert.equal(frustum.intersectsSprite(label), true, "the canonical content label is behind or outside the camera");
    assert.equal(fullyVisibleSprite(label, camera), true, "the whole world-anchored label must fit the narrow viewport");
    const localCamera = mounted.group.worldToLocal(camera.position.clone());
    const { radius, height } = mounted.descriptor.geometry;
    assert.ok(Math.hypot(localCamera.x, localCamera.z) + geometry.clearanceRadius < radius, "framing must stay inside the existing cylindrical shell");
    assert.ok(localCamera.y >= geometry.clearanceRadius && localCamera.y <= height - geometry.clearanceRadius);
    assert.equal(isInteriorPathClear(geometry.inside, { x: position.x - radius, y: position.y + height / 2, z: position.z }, geometry.solids, geometry.clearanceRadius), false, "solid wall collision must still block travel");
    assert.equal(JSON.stringify(record), unchangedRecord);
    assert.notEqual(await runtime.exitInside(), false, "the existing exterior return must stay collision-clear");
    assert.equal(object.visible, true);
    assert.equal(mounted.group.parent, null);
    assert.equal(JSON.stringify(record), unchangedRecord);
  });
}

test("Seal keeps its existing vertical ring and navigation geometry", () => {
  const scene = new THREE.Scene();
  const interior = createObjectInteriorScene({ THREE, scene, record: { id: "seal:framing", type: "seal", name: "Original seal" }, position: new THREE.Vector3() });
  assert.equal(interior.descriptor.geometry.chamberDepth, 1.15);
  assert.ok(interior.contentRegions.every(region => region.position.z === 0.22));
  assert.equal(interior.initialView ?? null, null);
  interior.dispose();
});
