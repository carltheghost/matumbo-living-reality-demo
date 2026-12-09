// Production sender -> platform fixture -> real receiver page -> production
// Reality Lens iframe. Cast/Presentation platform connections are fixtures;
// the renderer, canonical objects, host, runtime, snapshot/digest and messaging
// code are the deployed application. This is not physical TV certification.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const require = createRequire(process.env.MATUMBO_NODE_DEPENDENCIES ?? new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");
const base = new URL(process.env.MATUMBO_PREVIEW_URL ?? "http://127.0.0.1:8123/index.html");
const local = ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname);
assert.ok(local || (base.origin === "https://carltheghost.github.io" && base.pathname.startsWith("/matumbo-living-reality-demo/")), "Only loopback or the existing Living Reality Pages site is accepted");
const expectedBuild = process.env.MATUMBO_EXPECTED_BUILD ?? null;
if (!local) assert.match(expectedBuild ?? "", /^[0-9a-f]{40}$/, "Live receiver proof requires the expected commit");
const evidenceDir = resolve(process.env.MATUMBO_RECEIVER_EVIDENCE ?? "artifacts/receiver-world");
await mkdir(evidenceDir, { recursive: true });
const result = { schema: "matumbo.objectspace-receiver-browser/1", base: base.href, expectedBuild,
  physicalHardwareTested: false, transport: "explicit platform fixture", fullProductionChild: true, passed: false, cases: [] };
const save = () => writeFile(resolve(evidenceDir, "result.json"), JSON.stringify(result, null, 2) + "\n");
const browser = await chromium.launch({ headless: true,
  ...(process.env.MATUMBO_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MATUMBO_CHROMIUM_EXECUTABLE } : {}),
  args: ["--no-sandbox"] });

function senderFixture({ receiverId, sessionId }) {
  if (new URLSearchParams(location.search).get("object-space-receiver") === "1") return;
  window.__TV_TEST_PUBLISHED__ = [];
  window.__MATUMBO_GET_SESSION_CONTEXT__ = () => ({ authenticated: true,
    sessionId: "fixture:phone-session", presenterId: "fixture:phone-owner", principalId: "fixture:phone-owner",
    expiresAt: Date.now() + 600000 });
  const capture = snapshot => { window.__TV_TEST_PUBLISHED__.push(structuredClone(snapshot)); };
  window.__MATUMBO_PRESENTATION_ENDPOINTS__ = [{
    id: receiverId,
    async connect() { return true; }, async disconnect() {},
    async bindSnapshot(snapshot) {
      return { ...snapshot, sessionId, receiverId,
        viewContext: { ...snapshot.viewContext, sessionId, receiverId } };
    },
    async verifyBinding(source, bound) {
      return bound.sessionId === sessionId && bound.receiverId === receiverId && bound.presenterId === source.presenterId;
    },
    async publishSnapshot(snapshot) { capture(snapshot); },
    async publishUpdate(snapshot) { capture(snapshot); },
  }];
}

function receiverPlatformFixture({ transport, receiverId, sessionId, objectId }) {
  if (new URLSearchParams(location.search).get("object-space-receiver") === "1") {
    window.__TV_TEST_POINTER__ = null;
    window.__TV_TEST_KEYS__ = [];
    // Observe trusted input before the native canvas gesture owners consume
    // their events. This observer never prevents or redispatches input.
    window.addEventListener("pointerdown", event => {
      window.__TV_TEST_POINTER__ = { pointerType: event.pointerType, trusted: event.isTrusted,
        targetTag: event.target?.tagName, targetId: event.target?.id,
        isWorldCanvas: event.target === window.__TUMBO_WORLD_RENDERER__?.domElement };
    }, { capture: true });
    window.addEventListener("keydown", event => {
      const key = { key: event.key, trusted: event.isTrusted, targetTag: event.target?.tagName,
        targetId: event.target?.id, defaultPreventedBefore: event.defaultPrevented };
      window.__TV_TEST_KEYS__.push(key);
      setTimeout(() => { key.defaultPreventedAfter = event.defaultPrevented; }, 0);
    }, { capture: true });
    window.addEventListener("matumbo:object-space-runtime-ready", () => {
      if (!window.__TUMBO_CANONICAL_OBJECT_RECORDS__) return;
      if (!window.__TV_TEST_MOVEMENT_EVENTS__) {
        window.__TV_TEST_MOVEMENT_EVENTS__ = [];
        for (const type of ["interior-enter-start", "interior-entered", "interior-exit-start", "interior-exit-blocked", "interior-exited", "interior-transition-cancelled"]) {
          window.__TUMBO_WORLD_MOVEMENT__?.subscribe(type, event => {
            const camera = window.__TUMBO_WORLD_CAMERA__, controls = window.__TUMBO_WORLD_CONTROLS__;
            window.__TV_TEST_MOVEMENT_EVENTS__.push({ type, detail: event.detail,
              camera: camera?.position?.toArray(), target: controls?.target?.toArray(),
              minDistance: controls?.minDistance, maxDistance: controls?.maxDistance });
          });
        }
      }
      if (!window.__TV_TEST_RENDERER_AT_BOOT__) window.__TV_TEST_RENDERER_AT_BOOT__ = window.__TUMBO_WORLD_RENDERER__;
      if (!window.__TV_TEST_CAMERA_AT_BOOT__) window.__TV_TEST_CAMERA_AT_BOOT__ = window.__TUMBO_WORLD_CAMERA__;
      if (!window.__TV_TEST_CANONICAL_AT_BOOT__) {
        const record = window.__TUMBO_CANONICAL_OBJECT_RECORDS__.find(record => (record.identity?.objectId ?? record.id ?? record.objectId) === objectId);
        window.__TV_TEST_CANONICAL_AT_BOOT__ = record ? JSON.stringify(record) : null;
      }
    });
    return;
  }
  window.__TV_TEST_MESSAGES__ = [];
  window.__TV_TEST_PLATFORM_ACKS__ = [];
  const recordAck = (data, delivery) => window.__TV_TEST_PLATFORM_ACKS__.push({
    ...delivery, message: typeof data === 'string' ? JSON.parse(data) : structuredClone(data),
  });
  window.addEventListener("message", event => {
    const frame = document.querySelector("#full-world");
    if (event.origin !== location.origin || event.source !== frame?.contentWindow ||
      !event.data?.type?.startsWith("matumbo:receiver-")) return;
    window.__TV_TEST_MESSAGES__.push({ type: event.data.type, revision: event.data.revision ?? null,
      sessionId: event.data.sessionId ?? null, receiverId: event.data.receiverId ?? null,
      contentDigest: event.data.contentDigest ?? null, reason: event.data.reason ?? null,
      fallbackHiddenBeforeDelivery: document.querySelector("#fallback")?.hidden ?? null });
  });
  if (transport === "cast") {
    const context = {
      addCustomMessageListener(namespace, handler) {
        window.__TV_TEST_RECEIVE__ = snapshot => handler({ data: { type: "snapshot", snapshot }, senderId: "fixture:cast-sender" });
      },
      getSenders: () => [{ senderId: "fixture:cast-sender" }],
      sendCustomMessage(namespace, senderId, data) { recordAck(data, { namespace, senderId }); },
      removeCustomMessageListener() {}, start() {}, stop() {},
    };
    window.cast = { framework: { CastReceiverContext: { getInstance: () => context } } };
  } else {
    const connection = { id: sessionId, state: "connected",
      addEventListener(type, handler) {
        if (type === "message") window.__TV_TEST_RECEIVE__ = snapshot => handler({ data: JSON.stringify(snapshot) });
      },
      send(data) { recordAck(data, { connectionId: this.id }); },
      terminate() { this.state = "closed"; },
    };
    Object.defineProperty(navigator, "presentation", { configurable: true, value: {
      receiver: { connectionList: Promise.resolve({ connections: [connection], addEventListener() {} }) },
    } });
  }
  window.__TV_TEST_PLATFORM__ = { transport, receiverId, sessionId, fixture: true };
}

// Pass this function to child.evaluate(). It only reads existing production
// geometry, records, camera and native resolution APIs; it changes no selection,
// camera, world data, visibility, focus or input state.
async function findNativeBlockPointerTarget() {
  const THREE = await import(new URL("./vendor/three-r179.1/build/three.module.js", location.href).href);
  const native = window.__TUMBO_BLOCK_WORLD__;
  const camera = window.__TUMBO_WORLD_CAMERA__;
  const canvas = window.__TUMBO_WORLD_RENDERER__?.domElement;
  const world = window.__TUMBO_WORLD__;
  const scene = world?.parent ?? world;
  const records = new Map((window.__TUMBO_CANONICAL_OBJECT_RECORDS__ ?? []).map(record => [
    record.identity?.objectId ?? record.objectId ?? record.id, record,
  ]));
  if (!native?.layer || !camera || !canvas || !scene) return { candidate: null, reason: "production-world-unavailable" };
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return { candidate: null, reason: "canvas-has-no-viewport" };
  const visible = object => {
    for (let node = object; node; node = node.parent) if (node.visible === false) return false;
    return true;
  };
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const meshes = [], candidates = [], visited = new Set();
  scene.traverse(node => { if (node.isMesh && visible(node)) meshes.push(node); });
  native.layer.traverse(node => {
    if (!node.isMesh || !visible(node) || node.userData.blockWorldLid
      || node.userData.blockWorldContentSelectable) return;
    const block = native.resolveTarget(node);
    const record = records.get(block?.id);
    // A real authored block with own contents also exercises local ObjectSpace
    // entry after the native pointer selection, independent of the sender ID.
    if (!block || visited.has(block.id) || record?.kind !== "semantic-block"
      || !Array.isArray(record.contents) || record.contents.length === 0) return;
    visited.add(block.id);
    candidates.push({ id: block.id, mesh: node });
  });
  const raycaster = new THREE.Raycaster();
  const point = new THREE.Vector3(), pointer = new THREE.Vector2();
  let visiblePoints = 0, unobstructedPoints = 0;
  for (const candidate of candidates) for (const y of [-0.14, 0, 0.14]) {
    candidate.mesh.localToWorld(point.set(0, y, 0));
    point.project(camera);
    if (point.z < -1 || point.z > 1 || Math.abs(point.x) > 0.92 || Math.abs(point.y) > 0.92) continue;
    visiblePoints++;
    const u = (point.x + 1) / 2, v = (1 - point.y) / 2;
    const x = bounds.left + u * bounds.width, screenY = bounds.top + v * bounds.height;
    if (document.elementFromPoint(x, screenY) !== canvas) continue;
    unobstructedPoints++;
    raycaster.setFromCamera(pointer.set(point.x, point.y), camera);
    // A conservative ray through all visible geometry prevents selecting
    // through a nearer object or decorative cover. The native resolver must
    // identify the exact whole block, not a nested content target.
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit || native.resolveContentTarget(hit.object) || native.resolveTarget(hit.object)?.id !== candidate.id) continue;
    return { candidate: { id: candidate.id, u, v, hitDistance: hit.distance },
      diagnostics: { nativeCandidates: candidates.length, visiblePoints, unobstructedPoints } };
  }
  return { candidate: null, reason: "no-unobstructed-canonical-block-point",
    diagnostics: { nativeCandidates: candidates.length, visiblePoints, unobstructedPoints } };
}


async function receiverDiagnostics(page) {
  return page.evaluate(() => {
    const frame = document.querySelector("#full-world"), child = frame?.contentWindow;
    const inside = child?.__TUMBO_OBJECT_SPACE__?.getInsideSnapshot?.();
    return { status: document.querySelector("#status")?.textContent ?? null,
      fallbackVisible: document.querySelector("#fallback") ? !document.querySelector("#fallback").hidden : null,
      frameUrl: frame?.src ?? null, frameVisibility: frame?.style?.visibility ?? null,
      messages: window.__TV_TEST_MESSAGES__ ?? [],
      platformAcknowledgements: window.__TV_TEST_PLATFORM_ACKS__ ?? [],
      receiver: child?.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__?.getSnapshot?.() ?? null,
      runtime: inside ? { inside: inside.inside, depth: inside.depth, objectPath: inside.objectPath,
        regionId: inside.current?.regionId ?? inside.current?.region?.id ?? null } : null,
      runtimeState: child?.__MATUMBO_RUNTIME__?.getState?.() ?? null,
      runtimeBanner: child?.document?.querySelector("#runtime-status-message")?.textContent ?? null,
      runtimeDetails: child?.document?.querySelector("#runtime-status-details")?.textContent ?? null,
      assemblyActive: child?.__TUMBO_REALITY_ASSEMBLY__?.active ?? null,
      movementEvents: child?.__TV_TEST_MOVEMENT_EVENTS__ ?? [],
      nativeConsoleOpen: child?.__TUMBO_BLOCK_WORLD__?.getSnapshot?.().opened ?? null,
      movementCamera: child?.__TUMBO_WORLD_CAMERA__?.position?.toArray?.() ?? null,
      input: { activeTag: child?.document?.activeElement?.tagName ?? null,
        activeId: child?.document?.activeElement?.id ?? null,
        keys: child?.__TV_TEST_KEYS__ ?? [], pointer: child?.__TV_TEST_POINTER__ ?? null } };
  }).catch(error => ({ diagnosticError: String(error.message) }));
}

function assertPlatformAcknowledgement(diagnostics, snapshot, transport, expectedCount = 1) {
  const matches = diagnostics.platformAcknowledgements.filter(({ message }) =>
    message.type === 'matumbo:presentation-applied' && message.viewRevision === snapshot.viewRevision);
  assert.equal(matches.length, expectedCount, 'Receiver must acknowledge each exact application or retry');
  for (const receipt of matches) {
    assert.deepEqual(receipt.message, { type: 'matumbo:presentation-applied', sessionId: snapshot.sessionId,
      receiverId: snapshot.receiverId, presenterId: snapshot.presenterId,
      viewRevision: snapshot.viewRevision, contentDigest: snapshot.contentDigest });
    if (transport === 'cast') {
      assert.equal(receipt.senderId, 'fixture:cast-sender', 'Cast receipt must target the authenticated sender');
      assert.equal(receipt.namespace, 'urn:x-cast:com.matumbo.objectspace.v1');
    } else assert.equal(receipt.connectionId, snapshot.sessionId);
  }
  return matches.at(-1);
}

try {
  for (const device of [
    { name: "desktop", viewport: { width: 1365, height: 900 }, isMobile: false, hasTouch: false, reducedMotion: "no-preference" },
    { name: "phone-reduced-motion", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" },
  ]) for (const transport of ["cast", "presentation"]) {
    const name = device.name + "-" + transport;
    const entry = { name, stage: "start", device, transportFixture: transport, passed: false, pageErrors: [] };
    result.cases.push(entry); await save();
    const contextOptions = { viewport: device.viewport, isMobile: device.isMobile,
      hasTouch: device.hasTouch, reducedMotion: device.reducedMotion };
    const context = await browser.newContext(contextOptions);
    const receiverContext = await browser.newContext(contextOptions);
    entry.independentStorageContexts = true;
    // Keep all world bytes on the selected deployment. Third-party providers
    // and hardware SDK network calls are outside this fixture's scope.
    const routePublicWorld = route => {
      const url = new URL(route.request().url());
      return url.origin === base.origin || ["data:", "blob:"].includes(url.protocol) ? route.continue() : route.abort();
    };
    await context.route("**/*", routePublicWorld);
    await receiverContext.route("**/*", routePublicWorld);
    const sender = await context.newPage(), receiver = await receiverContext.newPage();
    sender.on("pageerror", error => entry.pageErrors.push({ page: "sender", message: error.message }));
    receiver.on("pageerror", error => entry.pageErrors.push({ page: "receiver", message: error.message }));
    try {
      if (expectedBuild) {
        const buildUrl = new URL("./build.txt", base); buildUrl.searchParams.set("receiver-proof", String(Date.now()));
        const response = await context.request.get(buildUrl.href, { timeout: 20000 });
        entry.observedBuild = (await response.text()).trim(); entry.buildStatus = response.status(); await save();
        assert.equal(entry.buildStatus, 200); assert.equal(entry.observedBuild, expectedBuild);
      }
      const receiverId = transport === "cast" ? "cast-receiver" : "presentation-projector";
      const sessionId = "fixture:" + name;
      await sender.addInitScript(senderFixture, { receiverId, sessionId });
      entry.stage = "sender-boot"; await save();
      await sender.goto(new URL("./index.html", base).href, { waitUntil: "domcontentloaded", timeout: 60000 });
      await sender.waitForFunction(() => window.__TUMBO_OBJECT_SPACE_PRESENTATION__?.enterSelected &&
        window.__TUMBO_WORLD_RENDERER__?.isWebGLRenderer && window.__TUMBO_CANONICAL_OBJECT_RECORDS__?.length,
        null, { timeout: 90000 });
      await sender.waitForFunction(() => ["ready", "error"].includes(window.__MATUMBO_RUNTIME__?.getState?.()),
        null, { timeout: 90000 });
      entry.senderRuntime = await sender.evaluate(() => ({ state: window.__MATUMBO_RUNTIME__?.getState?.(),
        banner: document.querySelector("#runtime-status-message")?.textContent ?? null,
        details: document.querySelector("#runtime-status-details")?.textContent ?? null }));
      await save();
      assert.equal(entry.senderRuntime.state, "ready", "production sender runtime did not finish bootstrap");
      entry.stage = "sender-open-canonical-object"; await save();
      const source = await sender.evaluate(async () => {
        window.__TUMBO_REALITY_ASSEMBLY__?.close?.();
        const records = window.__TUMBO_CANONICAL_OBJECT_RECORDS__;
        const candidates = window.__TUMBO_OBJECT_SPACE_SMOKE_CANDIDATES__ ?? [];
        const objectId = candidates.find(id => {
          const record = records.find(record => (record.identity?.objectId ?? record.id ?? record.objectId) === id);
          return record?.kind === "semantic-block" && !record.parentObjectId && !record.identity?.parentObjectId;
        }) ?? candidates.find(id => {
          const record = records.find(record => (record.identity?.objectId ?? record.id ?? record.objectId) === id);
          return record && !record.originalSeal && !record.seal?.enabled && record.type !== "original-seal";
        });
        if (!objectId) throw new Error("NO_PUBLIC_CANONICAL_OBJECT_FOR_RECEIVER_ACCEPTANCE");
        await window.__TUMBO_OBJECT_SPACE_PRESENTATION__.enterSelected(objectId);
        return { objectId, canonicalRecord: JSON.stringify(records.find(record =>
          (record.identity?.objectId ?? record.id ?? record.objectId) === objectId)),
          host: window.__TUMBO_OBJECT_SPACE_PRESENTATION__.snapshot(),
          publisher: window.__MATUMBO_OBJECT_SPACE_PRESENTATION_PUBLISHER__?.getSnapshot?.() };
      });
      await sender.waitForFunction(id => window.__TV_TEST_PUBLISHED__?.some(snapshot => !snapshot.clearInterior &&
        snapshot.objectSpace?.objectId === id), source.objectId, { timeout: 15000 });
      const snapshot = await sender.evaluate(id => window.__TV_TEST_PUBLISHED__.filter(snapshot =>
        !snapshot.clearInterior && snapshot.objectSpace?.objectId === id).at(-1), source.objectId);
      entry.source = { objectId: source.objectId, schema: snapshot.schema, revision: snapshot.viewRevision,
        regionId: snapshot.interior.regionId, contentCount: snapshot.interior.content.length,
        contentDigest: snapshot.contentDigest, worldId: snapshot.worldId, worldVersion: snapshot.worldVersion };
      await save();
      assert.equal(snapshot.receiverId, receiverId); assert.equal(snapshot.sessionId, sessionId);
      assert.equal(snapshot.readOnly, true); assert.equal(snapshot.canonicalMutation, false);

      await receiver.addInitScript(receiverPlatformFixture, { transport, receiverId, sessionId, objectId: source.objectId });
      entry.stage = "receiver-parent-boot"; await save();
      await receiver.goto(new URL(transport === "cast" ? "./cast-receiver.html" : "./presentation-receiver.html", base).href,
        { waitUntil: "domcontentloaded", timeout: 60000 });
      await receiver.waitForFunction(() => typeof window.__TV_TEST_RECEIVE__ === "function", null, { timeout: 15000 });
      entry.beforeDelivery = await receiverDiagnostics(receiver); await save();
      assert.equal(entry.beforeDelivery.fallbackVisible, true);
      entry.stage = "production-child-apply"; await save();
      const started = Date.now();
      await receiver.evaluate(snapshot => window.__TV_TEST_RECEIVE__(snapshot), snapshot);
      await receiver.waitForFunction(revision => {
        const frame = document.querySelector("#full-world");
        return (frame?.contentWindow?.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__?.getSnapshot?.().appliedRevision === revision &&
          document.querySelector("#fallback")?.hidden === true) || window.__TV_TEST_MESSAGES__?.some(message =>
            message.type === "matumbo:receiver-snapshot-rejected" && message.revision === revision);
      }, snapshot.viewRevision, { timeout: 90000 });
      await receiver.waitForFunction(() => ["ready", "error"].includes(
        document.querySelector("#full-world")?.contentWindow?.__MATUMBO_RUNTIME__?.getState?.()),
        null, { timeout: 90000 });
      entry.bootAndApplyMs = Date.now() - started;
      entry.applied = await receiverDiagnostics(receiver); await save();
      entry.parentLayout = await receiver.evaluate(() => ({ viewport: innerWidth,
        documentWidth: document.documentElement.scrollWidth }));
      assert.ok(entry.parentLayout.documentWidth <= entry.parentLayout.viewport + 1, "receiver page overflowed the phone viewport");
      assert.equal(entry.applied.runtimeState, "ready", "production receiver runtime did not finish bootstrap");
      assert.equal(entry.applied.assemblyActive, false, "receiver startup overlay obscured the canonical world");
      const acknowledgement = entry.applied.messages.find(message => message.type === "matumbo:receiver-snapshot-applied" &&
        message.revision === snapshot.viewRevision);
      assert.ok(acknowledgement, "actual child acknowledgement was not observed: " +
        JSON.stringify(entry.applied.messages.filter(message => message.revision === snapshot.viewRevision)));
      assert.equal(acknowledgement.sessionId, sessionId); assert.equal(acknowledgement.receiverId, receiverId);
      assert.equal(acknowledgement.contentDigest, snapshot.contentDigest);
      entry.appliedPlatformAcknowledgement = assertPlatformAcknowledgement(entry.applied, snapshot, transport);
      assert.equal(acknowledgement.fallbackHiddenBeforeDelivery, false, "fallback cleared before its exact digest was acknowledged");
      assert.equal(entry.applied.fallbackVisible, false); assert.equal(entry.applied.receiver.transformEnabled, false);
      const child = receiver.frames().find(frame => frame.url().includes("object-space-receiver=1"));
      assert.ok(child, "the full-world iframe did not load the production application");
      await child.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      entry.production = await child.evaluate(objectId => {
        const renderer = window.__TUMBO_WORLD_RENDERER__, camera = window.__TUMBO_WORLD_CAMERA__;
        const controls = window.__TUMBO_WORLD_CONTROLS__, runtime = window.__TUMBO_OBJECT_SPACE__;
        const record = window.__TUMBO_CANONICAL_OBJECT_RECORDS__.find(record => (record.identity?.objectId ?? record.id ?? record.objectId) === objectId);
        const gl = renderer.getContext();
        return { webglRenderer: renderer.isWebGLRenderer, canvasConnected: renderer.domElement.isConnected,
          sameRenderer: renderer === window.__TV_TEST_RENDERER_AT_BOOT__, sameCamera: camera === window.__TV_TEST_CAMERA_AT_BOOT__,
          webglVersion: gl.getParameter(gl.VERSION), runtimeDepth: runtime.getInsideSnapshot().depth,
          runtimeObjectId: runtime.getInsideSnapshot().objectPath.at(-1)?.objectId,
          canonicalRecordUnchanged: JSON.stringify(record) === window.__TV_TEST_CANONICAL_AT_BOOT__,
          reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
          camera: { position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
            quaternion: { x: camera.quaternion.x, y: camera.quaternion.y, z: camera.quaternion.z, w: camera.quaternion.w },
            target: { x: controls.target.x, y: controls.target.y, z: controls.target.z } },
          renderCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      }, source.objectId);
      await receiver.screenshot({ path: resolve(evidenceDir, name + "-applied.png"), fullPage: true }); await save();
      assert.equal(entry.production.webglRenderer, true); assert.equal(entry.production.canvasConnected, true);
      assert.equal(entry.production.sameRenderer, true); assert.equal(entry.production.sameCamera, true);
      assert.equal(entry.production.runtimeObjectId, source.objectId); assert.ok(entry.production.runtimeDepth >= 1);
      assert.equal(entry.production.canonicalRecordUnchanged, true);
      entry.sameCanonicalRecordAcrossDevices = await child.evaluate(({ objectId, canonicalRecord }) =>
        JSON.stringify(window.__TUMBO_CANONICAL_OBJECT_RECORDS__.find(record =>
          (record.identity?.objectId ?? record.id ?? record.objectId) === objectId)) === canonicalRecord,
        { objectId: source.objectId, canonicalRecord: source.canonicalRecord });
      assert.equal(entry.sameCanonicalRecordAcrossDevices, true, "independent world boots changed the authored canonical record");
      assert.equal(entry.production.reducedMotion, device.reducedMotion === "reduce");
      for (const field of ["position", "target"]) for (const axis of ["x", "y", "z"]) {
        assert.ok(Math.abs(entry.production.camera[field][axis] - snapshot.viewContext.camera[field][axis]) < 0.001,
          "production camera did not retain the canonical presenter " + field + "." + axis);
      }

      entry.visibleInterior = await child.evaluate(async objectId => {
        const THREE = await import(new URL("./vendor/three-r179.1/build/three.module.js", location.href).href);
        const camera = window.__TUMBO_WORLD_CAMERA__, scene = window.__TUMBO_WORLD__.parent;
        const canvas = window.__TUMBO_WORLD_RENDERER__.domElement, bounds = canvas.getBoundingClientRect();
        const canvasAt = point => document.elementFromPoint(bounds.left + (point.x + 1) * bounds.width / 2,
          bounds.top + (1 - point.y) * bounds.height / 2) === canvas;
        scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
        const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const group = scene.getObjectByName("object-interior:" + objectId);
        const items = [], labels = new Map();
        const isVisible = object => {
          for (let parent = object; parent; parent = parent.parent) if (!parent.visible) return false;
          return object.material?.visible !== false && (object.material?.opacity ?? 1) > 0;
        };
        group?.traverse(object => {
          if (object.userData?.interiorContentItem) items.push(object);
          if (object.isSprite && object.name.startsWith("interior-artifact-label:")) labels.set(object.userData.contentId, object);
        });
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        const proof = items.filter(item => item.userData.present && /^contents\[/.test(item.userData.sourcePath ?? "")).map(item => {
          const label = labels.get(item.userData.contentId);
          const position = item.getWorldPosition(new THREE.Vector3()).project(camera);
          let labelFullyInFrame = false, labelUnobstructed = false, labelPosition = null;
          if (label) {
            const center = label.getWorldPosition(new THREE.Vector3()), scale = label.getWorldScale(new THREE.Vector3());
            labelPosition = center.clone().project(camera).toArray();
            const points = [center.clone().project(camera)];
            for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) points.push(
              center.clone().addScaledVector(right, scale.x * x).addScaledVector(up, scale.y * y).project(camera));
            labelFullyInFrame = points.every(point => Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z >= -1 && point.z <= 1);
            labelUnobstructed = points.every(canvasAt);
          }
          return { contentId: item.userData.contentId, sourcePath: item.userData.sourcePath, label: item.userData.label,
            artifactVisible: isVisible(item) && frustum.intersectsObject(item) && Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1 && position.z >= -1 && position.z <= 1,
            labelVisible: !!label && isVisible(label) && frustum.intersectsSprite(label) && labelFullyInFrame,
            artifactUnobstructed: canvasAt(position), labelUnobstructed,
            artifactNdc: position.toArray(), labelNdc: labelPosition };
        });
        return { mounted: !!group, artifactCount: items.length, labelCount: labels.size, presentCanonicalContent: proof };
      }, source.objectId);
      await save();
      assert.equal(entry.visibleInterior.mounted, true);
      assert.ok(entry.visibleInterior.presentCanonicalContent.some(item => item.artifactVisible && item.labelVisible && item.artifactUnobstructed && item.labelUnobstructed),
        "the actual camera must show present canonical content and its complete world-anchored label: " + JSON.stringify(entry.visibleInterior));

      entry.stage = "exact-applied-revision-retry"; await save();
      const beforeRetry = await receiverDiagnostics(receiver);
      // A sender that lost its outer transport receipt retries the retained
      // canonical envelope. Re-acknowledge actual prior application without
      // replaying navigation, changing contents, or hiding the visible world.
      await receiver.evaluate(snapshot => window.__TV_TEST_RECEIVE__(snapshot), snapshot);
      entry.retry = await receiverDiagnostics(receiver); await save();
      entry.retryPlatformAcknowledgement = assertPlatformAcknowledgement(entry.retry, snapshot, transport, 2);
      assert.equal(entry.retry.fallbackVisible, false);
      assert.deepEqual(entry.retry.runtime, beforeRetry.runtime);
      assert.deepEqual(entry.retry.movementEvents, beforeRetry.movementEvents, "Exact retry must not replay world navigation");
      assert.equal(entry.retry.messages.some(message => message.type === "matumbo:receiver-snapshot-rejected"
        && message.revision === snapshot.viewRevision), false, "Exact applied retry was rejected as stale");

      entry.stage = "sender-exit-and-receiver-clear"; await save();
      await sender.evaluate(() => window.__TUMBO_OBJECT_SPACE_PRESENTATION__.exit());
      await sender.waitForFunction(revision => window.__TV_TEST_PUBLISHED__?.some(snapshot => snapshot.clearInterior &&
        snapshot.viewRevision > revision), snapshot.viewRevision, { timeout: 15000 });
      const clear = await sender.evaluate(() => window.__TV_TEST_PUBLISHED__.filter(snapshot => snapshot.clearInterior).at(-1));
      await receiver.evaluate(snapshot => window.__TV_TEST_RECEIVE__(snapshot), clear);
      await receiver.waitForFunction(revision => {
        const child = document.querySelector("#full-world")?.contentWindow;
        return child?.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__?.getSnapshot?.().appliedRevision === revision &&
          child?.__TUMBO_OBJECT_SPACE__?.getInsideSnapshot?.().depth === 0 && document.querySelector("#fallback")?.hidden === true;
      }, clear.viewRevision, { timeout: 20000 });
      entry.clear = await receiverDiagnostics(receiver); await save();
      const clearAck = entry.clear.messages.find(message => message.type === "matumbo:receiver-snapshot-applied" && message.revision === clear.viewRevision);
      assert.equal(clearAck?.contentDigest, clear.contentDigest);
      entry.clearPlatformAcknowledgement = assertPlatformAcknowledgement(entry.clear, clear, transport);
      assert.equal(clearAck?.fallbackHiddenBeforeDelivery, true,
        "the previously acknowledged world remains visible while the clear revision applies");
      assert.equal(entry.clear.receiver.selectedObjectId, null); assert.equal(entry.clear.receiver.transformEnabled, false);

      entry.stage = "receiver-local-input"; await save();
      await child.evaluate(() => {
        window.__TV_TEST_POINTER__ = null;
        window.__TV_TEST_KEYS__ = [];
      });
      const canvasHandle = await child.evaluateHandle(() => window.__TUMBO_WORLD_RENDERER__.domElement);
      const canvasBounds = await canvasHandle.asElement().boundingBox();
      await canvasHandle.dispose();
      assert.ok(canvasBounds, "the production canvas has no touchable viewport");
      entry.nativePointerTarget = await child.evaluate(findNativeBlockPointerTarget);
      await save();
      assert.ok(entry.nativePointerTarget.candidate, JSON.stringify(entry.nativePointerTarget));
      const picked = entry.nativePointerTarget.candidate;
      const focusPoint = { x: canvasBounds.x + picked.u * canvasBounds.width, y: canvasBounds.y + picked.v * canvasBounds.height };
      if (device.hasTouch) await receiver.touchscreen.tap(focusPoint.x, focusPoint.y);
      else await receiver.mouse.click(focusPoint.x, focusPoint.y);
      entry.pointer = await child.evaluate(() => window.__TV_TEST_POINTER__); await save();
      assert.equal(entry.pointer?.trusted, true);
      assert.equal(entry.pointer?.pointerType, device.hasTouch ? "touch" : "mouse");
      assert.equal(entry.pointer?.isWorldCanvas, true, "trusted input did not reach the production world canvas");
      assert.equal(await child.evaluate(() => document.activeElement === window.__TUMBO_WORLD_RENDERER__.domElement),
        true, "touching the world canvas did not give it keyboard focus");
      entry.nativeSelection = await child.evaluate(() => ({
        native: window.__TUMBO_BLOCK_WORLD__.getSnapshot().selectedId,
        movement: window.__TUMBO_WORLD_MOVEMENT__.getSnapshot().viewContext.selectedObjectId,
        receiver: window.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__.getSnapshot().selectedObjectId,
      }));
      await save();
      for (const value of Object.values(entry.nativeSelection)) assert.equal(value, picked.id,
        "trusted native selection must reach the existing movement owner and receiver");
      await receiver.keyboard.press("Enter");
      await child.waitForFunction(id => window.__TUMBO_OBJECT_SPACE__?.getInsideSnapshot?.().objectPath?.at(-1)?.objectId === id,
        picked.id, { timeout: 15000 });
      entry.keyboardEntered = await child.evaluate(() => window.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__.getSnapshot());
      await receiver.keyboard.press("Escape");
      await child.waitForFunction(() => window.__TUMBO_OBJECT_SPACE__?.getInsideSnapshot?.().depth === 0, null, { timeout: 15000 });
      entry.keyboardExited = await child.evaluate(() => window.__MATUMBO_OBJECT_SPACE_WORLD_RECEIVER__.getSnapshot());
      entry.keyboardEvents = await child.evaluate(() => window.__TV_TEST_KEYS__);
      await save();
      assert.equal(entry.keyboardEntered.transformEnabled, false); assert.equal(entry.keyboardExited.runtimeDepth, 0);
      assert.ok(entry.keyboardEvents.some(event => event.key === "Enter" && event.trusted));
      assert.ok(entry.keyboardEvents.some(event => event.key === "Escape" && event.trusted));
      assert.deepEqual(entry.pageErrors, [], "production app raised an uncaught browser error");
      entry.stage = "complete"; entry.passed = true; await save();
    } catch (error) {
      entry.error = String(error.stack ?? error);
      entry.failure = await receiverDiagnostics(receiver);
      await sender.screenshot({ path: resolve(evidenceDir, name + "-sender-failure.png"), fullPage: true }).catch(() => {});
      await receiver.screenshot({ path: resolve(evidenceDir, name + "-receiver-failure.png"), fullPage: true }).catch(() => {});
      await save(); throw error;
    } finally { await context.close(); await receiverContext.close(); }
  }
  result.passed = true; await save();
} finally { await browser.close(); await save(); }
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
