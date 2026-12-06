/**
 * Object-native Original Seal viewer.
 *
 * The rendered coin is regenerated only from the canonical Object-One
 * record's immutable geometry generator/version/parameters and checked
 * against its topology hash and content-addressed GLB artifact. The viewer
 * adds no substitute coin geometry.
 */
import { geometryGeneratorRegistry } from "../domains/geometry-artifact-store.js";
import { sha256 } from "../domains/living-object-integrity.js";
import { ensureUniversalFamilyGenerators } from "../universal/universal-object-renderer.js";

const REGION_IDS = Object.freeze([
  "seal:ring:outer",
  "seal:ring:inner",
  "seal:chamber",
  "seal:core",
]);

function makeElement(documentRoot, tagName, className, text = "") {
  const element = documentRoot.createElement(tagName);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function safeJson(value) {
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > 2200 ? text.slice(0, 2200) + "\n… truncated for the in-object view" : text;
  } catch {
    return "[value is not JSON-renderable]";
  }
}

export function createCanonicalOriginalSealViewer({
  THREE,
  runtime,
  targets = [],
  documentRoot = globalThis.document,
  featureId = "original-seal",
  onStateChange = () => {},
} = {}) {
  if (!THREE?.BufferGeometry || !THREE?.BufferAttribute || !THREE?.Mesh || !THREE?.Group) {
    throw new TypeError("The existing Three.js renderer primitives are required");
  }
  if (!runtime?.objectRecord || !runtime?.getSnapshot || typeof runtime.inspectRegion !== "function") {
    throw new TypeError("A registered Original Seal world runtime is required");
  }
  if (!Array.isArray(targets)) throw new TypeError("The existing raycast target array is required");
  if (!documentRoot?.createElement) throw new TypeError("A document root is required to mount the in-object panel");

  const record = runtime.objectRecord;
  const worldSnapshot = runtime.getSnapshot();
  const regions = worldSnapshot.regions;
  const regionById = new Map(regions.map(region => [region.regionId, region]));
  if (regions.length !== REGION_IDS.length
      || REGION_IDS.some((regionId, index) => regions[index]?.regionId !== regionId)) {
    throw new Error("ORIGINAL_SEAL_VIEWER_REGION_DIRECTORY_INVALID");
  }

  let assembly = null;
  let featureRoot = null;
  let presentationGroup = null;
  let coinMesh = null;
  let panel = null;
  let statusNode = null;
  let contentNode = null;
  let backButton = null;
  let regionButtons = new Map();
  let activeRegionId = null;
  let currentView = null;
  let mounted = false;
  let geometryVerified = false;
  let mountPromise = null;
  let mountContext = null;
  let destroyed = false;
  let lastError = null;

  function notify() {
    if (!destroyed) onStateChange(getSnapshot());
  }

  // Selection may change while a neighbor remains live. Only an actual
  // surface-context reset invalidates this viewer, including leave-and-return.
  function readSurfaceContext(host) {
    const state = host.getSnapshot();
    return {
      active: state.active,
      mode: state.mode,
      workspaceId: state.reality?.activeId,
      revision: state.surfaceContextRevision,
    };
  }

  function contextIsCurrent(host, expected) {
    if (destroyed || !expected) return false;
    const current = readSurfaceContext(host);
    return current.active === true && current.mode === "present"
      && current.workspaceId === expected.workspaceId
      && current.revision === expected.revision;
  }

  function assertCurrentContext(host, expected) {
    if (destroyed) throw new Error("ORIGINAL_SEAL_VIEWER_DESTROYED");
    if (!contextIsCurrent(host, expected)) throw new Error("ORIGINAL_SEAL_VIEWER_CONTEXT_CHANGED");
  }

  function setStatus(message) {
    if (statusNode) statusNode.textContent = String(message);
  }

  function buildPanel() {
    const root = makeElement(documentRoot, "section", "original-seal-surface");
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Original Seal interior");
    root.style.cssText = [
      "box-sizing:border-box",
      "width:520px",
      "max-width:520px",
      "min-height:280px",
      "max-height:460px",
      "overflow:auto",
      "padding:16px",
      "border:1px solid rgba(217,174,96,.8)",
      "border-radius:18px",
      "background:rgba(5,15,24,.97)",
      "color:#f1e6ce",
      "font:13px/1.45 system-ui,sans-serif",
      "box-shadow:0 12px 44px rgba(0,0,0,.45)",
    ].join(";");

    const header = makeElement(documentRoot, "header", "original-seal-header");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px";
    const title = makeElement(documentRoot, "h2", "original-seal-title", "The Original Seal");
    title.style.cssText = "margin:0;font-size:18px;color:#e4c17a";
    const edition = makeElement(documentRoot, "span", "original-seal-edition", "ONE ORIGINAL");
    edition.style.cssText = "font-size:10px;letter-spacing:.12em;color:#d9ae60";
    header.append(title, edition);

    const identity = makeElement(
      documentRoot,
      "p",
      "original-seal-identity",
      "Canonical Object-One · " + record.identity.objectId,
    );
    identity.style.cssText = "margin:0 0 8px;color:#9db7c3;font:10px/1.4 ui-monospace,monospace;overflow-wrap:anywhere";

    statusNode = makeElement(documentRoot, "p", "original-seal-status", "Local HMAC-authenticated inspection session ready.");
    statusNode.setAttribute("role", "status");
    statusNode.setAttribute("aria-live", "polite");
    statusNode.style.cssText = "margin:8px 0;color:#b7d8c7;font-size:11px";

    const nav = makeElement(documentRoot, "nav", "original-seal-region-nav");
    nav.setAttribute("aria-label", "Original Seal interior regions");
    nav.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:10px 0";
    for (const region of regions) {
      const button = makeElement(documentRoot, "button", "original-seal-region", region.label);
      button.type = "button";
      button.dataset.regionId = region.regionId;
      button.style.cssText = "border:1px solid #7d6946;border-radius:999px;padding:6px 10px;background:#152b36;color:#f1e6ce;font-size:11px;cursor:pointer";
      button.addEventListener("click", () => {
        enterRegion(region.regionId).catch(error => {
          if (!contextIsCurrent(assembly, mountContext)) return;
          lastError = String(error?.message ?? error);
          setStatus("Inspection blocked: " + lastError);
          notify();
        });
      });
      regionButtons.set(region.regionId, button);
      nav.append(button);
    }

    backButton = makeElement(documentRoot, "button", "original-seal-back", "Exit interior");
    backButton.type = "button";
    backButton.disabled = true;
    backButton.style.cssText = "border:1px solid #526c79;border-radius:8px;padding:6px 10px;background:#0b1d28;color:#d8e9ef;cursor:pointer";
    backButton.addEventListener("click", () => {
      back().catch(error => {
        if (!contextIsCurrent(assembly, mountContext)) return;
        lastError = String(error?.message ?? error);
        setStatus("Navigation blocked: " + lastError);
        notify();
      });
    });

    contentNode = makeElement(documentRoot, "div", "original-seal-content");
    contentNode.style.cssText = "margin-top:10px;border-top:1px solid rgba(157,183,195,.25);padding-top:10px";
    root.append(header, identity, statusNode, nav, backButton, contentNode);
    return root;
  }

  function render() {
    if (!panel) return;
    const currentRegion = activeRegionId ? regionById.get(activeRegionId) : null;
    const nextRegion = activeRegionId
      ? regions.find(region => region.parentRegionId === activeRegionId)
      : regions[0];

    for (const region of regions) {
      const button = regionButtons.get(region.regionId);
      button.disabled = !(region.regionId === activeRegionId || region.regionId === nextRegion?.regionId);
      button.setAttribute("aria-pressed", String(region.regionId === activeRegionId));
      button.style.opacity = button.disabled ? "0.48" : "1";
    }

    backButton.disabled = !activeRegionId;
    backButton.textContent = currentRegion?.parentRegionId
      ? "← Back to " + (regionById.get(currentRegion.parentRegionId)?.label ?? "parent")
      : "Exit interior";

    if (!currentView) {
      contentNode.replaceChildren(makeElement(
        documentRoot,
        "p",
        "original-seal-empty-state",
        "Enter the Outer Ring to inspect the authenticated record. Each deeper region is reached through its parent.",
      ));
      setStatus("Registered · one object · four non-empty regions · inspect-only session authenticated.");
      return;
    }

    const authentication = currentView.snapshotAuthentication;
    setStatus(
      "HMAC-SHA-256 snapshot verified · revision " + currentView.viewRevision
      + " · " + currentView.contentCount + " entries · " + currentView.snapshotIntegrity,
    );
    contentNode.replaceChildren();
    const heading = makeElement(documentRoot, "h3", "original-seal-region-title", currentRegion?.label ?? currentView.regionId);
    heading.style.cssText = "margin:0 0 4px;color:#e4c17a;font-size:15px";
    const detail = makeElement(
      documentRoot,
      "p",
      "original-seal-region-detail",
      "Depth " + currentView.depth + " · " + currentView.navigationTarget
      + " · canonical mutation: " + String(currentView.canonicalMutation),
    );
    detail.style.cssText = "margin:0 0 8px;color:#9db7c3;font-size:10px";
    const auth = makeElement(
      documentRoot,
      "p",
      "original-seal-authentication",
      "Snapshot authentication: " + (authentication?.verified ? "verified" : "not verified")
      + " · world version " + String(authentication?.worldVersion ?? "unavailable"),
    );
    auth.style.cssText = "margin:0 0 8px;color:#a9d6bd;font-size:10px;overflow-wrap:anywhere";
    contentNode.append(heading, detail, auth);

    for (const item of currentView.content) {
      const article = makeElement(documentRoot, "article", "original-seal-content-item");
      article.style.cssText = "margin:8px 0;padding:8px;border:1px solid rgba(157,183,195,.18);border-radius:9px;background:rgba(20,39,50,.72)";
      const itemTitle = makeElement(documentRoot, "h4", "original-seal-content-label", String(item.label ?? item.contentId));
      itemTitle.style.cssText = "margin:0 0 3px;color:#e7d4ad;font-size:12px";
      const source = makeElement(
        documentRoot,
        "p",
        "original-seal-content-source",
        String(item.kind ?? "content") + " · " + String(item.sourcePath ?? "canonical record"),
      );
      source.style.cssText = "margin:0 0 5px;color:#8eabb9;font-size:9px;overflow-wrap:anywhere";
      const value = makeElement(documentRoot, "pre", "original-seal-content-value", safeJson(item.value));
      value.style.cssText = "margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:#d5e1e4;font:10px/1.35 ui-monospace,monospace";
      article.append(itemTitle, source, value);
      contentNode.append(article);
    }
  }

  async function enterRegion(regionId) {
    if (!mounted || destroyed) throw new Error("ORIGINAL_SEAL_VIEWER_NOT_MOUNTED");
    assertCurrentContext(assembly, mountContext);
    const region = regionById.get(regionId);
    if (!region) throw new Error("INTERIOR_REGION_NOT_FOUND");
    if (activeRegionId === regionId && currentView) return currentView;
    if (!activeRegionId && region.parentRegionId != null) {
      throw new Error("ORIGINAL_SEAL_OUTER_RING_MUST_BE_ENTERED_FIRST");
    }
    if (activeRegionId && region.parentRegionId !== activeRegionId) {
      throw new Error("ORIGINAL_SEAL_PARENT_REGION_REQUIRED");
    }
    const view = await runtime.inspectRegion(regionId);
    assertCurrentContext(assembly, mountContext);
    if (!view?.snapshotAuthentication?.verified || view.contentCount < 1
        || view.regionId !== regionId || view.objectId !== record.identity.objectId) {
      throw new Error("ORIGINAL_SEAL_AUTHENTICATED_REGION_SNAPSHOT_INVALID");
    }
    activeRegionId = regionId;
    currentView = view;
    lastError = null;
    render();
    notify();
    return view;
  }

  async function back() {
    if (!mounted || destroyed) throw new Error("ORIGINAL_SEAL_VIEWER_NOT_MOUNTED");
    assertCurrentContext(assembly, mountContext);
    if (!activeRegionId) return Object.freeze({ exited: true, currentRegionId: null });
    const currentRegion = regionById.get(activeRegionId);
    if (currentRegion?.parentRegionId) {
      const parent = await runtime.inspectRegion(currentRegion.parentRegionId);
      assertCurrentContext(assembly, mountContext);
      if (!parent?.snapshotAuthentication?.verified) throw new Error("ORIGINAL_SEAL_PARENT_SNAPSHOT_NOT_AUTHENTICATED");
      activeRegionId = parent.regionId;
      currentView = parent;
      render();
      notify();
      return parent;
    }
    runtime.exitRegion();
    activeRegionId = null;
    currentView = null;
    render();
    notify();
    return Object.freeze({ exited: true, currentRegionId: null });
  }

  async function mount(realityAssembly) {
    if (destroyed) throw new Error("ORIGINAL_SEAL_VIEWER_DESTROYED");
    if (!realityAssembly || typeof realityAssembly.getFeatureObject !== "function"
        || typeof realityAssembly.mountFeatureSurface !== "function"
        || typeof realityAssembly.getSnapshot !== "function") {
      throw new TypeError("The existing Reality Assembly surface adapter is required");
    }
    if (mounted && assembly === realityAssembly) {
      assertCurrentContext(assembly, mountContext);
      return true;
    }
    if (mountPromise) return mountPromise;
    const context = readSurfaceContext(realityAssembly);
    if (typeof context.workspaceId !== "string" || !Number.isSafeInteger(context.revision)) {
      throw new Error("ORIGINAL_SEAL_VIEWER_CONTEXT_UNAVAILABLE");
    }
    assertCurrentContext(realityAssembly, context);

    mountPromise = (async () => {
      const verification = await runtime.verify();
      assertCurrentContext(realityAssembly, context);
      if (!verification.ok || !verification.geometryVerified) {
        throw new Error("ORIGINAL_SEAL_WORLD_VERIFICATION_FAILED");
      }
      ensureUniversalFamilyGenerators();
      const generator = record.geometry?.generator;
      if (record.geometry?.family !== "token-coin"
          || generator?.id !== "matumbo.geometry.universal.token-coin"
          || generator?.version !== 1) {
        throw new Error("ORIGINAL_SEAL_RECORD_DOES_NOT_DECLARE_CANONICAL_COIN_GEOMETRY");
      }
      const generated = geometryGeneratorRegistry.generate(
        generator.id,
        generator.version,
        record.geometry.parameters,
      );
      const topologyHash = await sha256({
        positions: Array.from(generated.mesh.positions),
        indices: Array.from(generated.mesh.indices),
      });
      assertCurrentContext(realityAssembly, context);
      if (topologyHash !== record.geometry.topologyHash
          || generated.generator.family !== record.geometry.family) {
        throw new Error("ORIGINAL_SEAL_VIEWER_GEOMETRY_TOPOLOGY_MISMATCH");
      }

      const feature = realityAssembly.getFeatureObject(featureId);
      if (!feature?.root) throw new Error("ORIGINAL_SEAL_FEATURE_OBJECT_NOT_FOUND");
      featureRoot = feature.root;
      assembly = realityAssembly;
      mountContext = context;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(generated.mesh.positions, 3));
      if (generated.mesh.normals) {
        geometry.setAttribute("normal", new THREE.BufferAttribute(generated.mesh.normals, 3));
      } else {
        geometry.computeVertexNormals();
      }
      geometry.setIndex(new THREE.BufferAttribute(generated.mesh.indices, 1));
      geometry.computeBoundingSphere?.();

      const material = new THREE.MeshStandardMaterial({
        color: 0xd9ae60,
        metalness: 0.86,
        roughness: 0.24,
      });
      coinMesh = new THREE.Mesh(geometry, material);
      coinMesh.name = "Original Seal canonical coin mesh";
      coinMesh.castShadow = true;
      coinMesh.receiveShadow = true;
      coinMesh.userData = {
        ...(coinMesh.userData ?? {}),
        assemblyId: featureId,
        originalSeal: true,
        canonicalObjectId: record.identity.objectId,
        originalSealId: worldSnapshot.sealId,
        meshSource: "objectRecord.geometry.generator",
        viewerSource: "src/render/original-seal-viewer.js",
        geometry: {
          generatorId: generator.id,
          generatorVersion: generator.version,
          parameters: record.geometry.parameters,
          topologyHash: record.geometry.topologyHash,
          artifactContentHash: record.geometry.artifact.contentHash,
          artifactUri: record.geometry.artifact.uri,
        },
      };
      const transform = record.transform;
      coinMesh.position.set(transform.position.x, transform.position.y, transform.position.z);
      coinMesh.quaternion.set(
        transform.rotation.x,
        transform.rotation.y,
        transform.rotation.z,
        transform.rotation.w,
      );
      coinMesh.scale.set(transform.scale.x, transform.scale.y, transform.scale.z);

      presentationGroup = new THREE.Group();
      presentationGroup.name = "Original Seal viewer presentation transform";
      presentationGroup.position.set(0, 0, 0.82);
      presentationGroup.rotation.y = Math.PI / 2;
      presentationGroup.scale.setScalar(0.56);
      presentationGroup.userData = {
        presentationOnly: true,
        source: "src/render/original-seal-viewer.js",
        canonicalMeshTransformPreserved: true,
      };
      presentationGroup.add(coinMesh);
      featureRoot.add(presentationGroup);
      if (!targets.includes(coinMesh)) targets.push(coinMesh);

      panel = buildPanel();
      panel.hidden = false;
      const surfaceMounted = realityAssembly.mountFeatureSurface(featureId, panel);
      if (!surfaceMounted) throw new Error("ORIGINAL_SEAL_IN_OBJECT_SURFACE_MOUNT_FAILED");
      geometryVerified = true;
      mounted = true;
      lastError = null;
      render();
      notify();
      return true;
    })().catch(error => {
      if (contextIsCurrent(realityAssembly, context)) {
        lastError = String(error?.message ?? error);
        setStatus("Viewer mount failed: " + lastError);
        notify();
      }
      throw error;
    }).finally(() => {
      mountPromise = null;
    });
    return mountPromise;
  }

  function getSnapshot() {
    return Object.freeze({
      mounted,
      featureId,
      objectId: record.identity.objectId,
      sealId: worldSnapshot.sealId,
      geometryVerified,
      geometrySource: "objectRecord.geometry.generator",
      generatorId: record.geometry.generator.id,
      generatorVersion: record.geometry.generator.version,
      topologyHash: record.geometry.topologyHash,
      meshAttached: Boolean(coinMesh?.parent),
      activeRegionId,
      currentView: currentView ? Object.freeze({
        regionId: currentView.regionId,
        depth: currentView.depth,
        contentCount: currentView.contentCount,
        snapshotIntegrity: currentView.snapshotIntegrity,
        snapshotAuthenticated: currentView.snapshotAuthentication?.verified === true,
      }) : null,
      lastError,
    });
  }

  function destroy() {
    if (destroyed) return false;
    destroyed = true;
    assembly?.clearFeatureSurface?.(featureId, {closePanel:false});
    runtime.exitRegion();
    if (coinMesh) {
      const index = targets.indexOf(coinMesh);
      if (index >= 0) targets.splice(index, 1);
      coinMesh.geometry?.dispose?.();
      coinMesh.material?.dispose?.();
    }
    presentationGroup?.parent?.remove?.(presentationGroup);
    panel?.remove?.();
    mounted = false;
    activeRegionId = null;
    currentView = null;
    return true;
  }

  return Object.freeze({
    mount,
    enterRegion,
    back,
    getSnapshot,
    destroy,
    get mesh() { return coinMesh; },
    get panel() { return panel; },
  });
}

import { createOriginalSealViewer as createManifestOriginalSealViewer } from "./original-seal-manifest-viewer.js";
export { ORIGINAL_SEAL_ID, ORIGINAL_SEAL_PRESENTATION } from "./original-seal-manifest-viewer.js";
export function createOriginalSealViewer(options = {}) {
  return options.runtime ? createCanonicalOriginalSealViewer(options) : createManifestOriginalSealViewer(options);
}
