import { createObjectInteriorDescriptor, createInteriorContentIndex, SEAL_INTERIOR_SPEC } from "../domains/object-interior.js";
import { assertProtectedContentIndex } from "./contextual-content-client.js";
import { isProtectedObjectRecord } from "./protected-objectspace-runtime-bridge.js";

/**
 * Builds disposable interior presentation geometry around an existing
 * canonical object. Geometry is never written back to the world record.
 */
export function createObjectInteriorScene({ THREE, scene, record, position, accent = 0xd7b46a, onContentTarget = null, contentIndex:contentIndexOverride = null, focusContentId = null, autoMount = true } = {}) {
  if (!THREE?.Group || !THREE?.Mesh || !scene?.add) throw new TypeError("Three.js scene and geometry constructors are required");
  const descriptor = createObjectInteriorDescriptor(record);
  if(isProtectedObjectRecord(record)&&contentIndexOverride?.protected!==true)throw new Error("PROTECTED_OBJECT_SPACE_REQUIRES_AUTHENTICATED_INSPECTION");
  const contentIndex = contentIndexOverride ?? createInteriorContentIndex(record);
  if(contentIndex.protected===true){assertProtectedContentIndex(contentIndex);if(contentIndex.objectId!==record.id)throw new Error("PROTECTED_INTERIOR_OWNER_MISMATCH");}
  if (!position || ![position.x, position.y, position.z].every(Number.isFinite)) {
    throw new TypeError("canonical object world position is required");
  }
  const group = new THREE.Group();
  group.name = `object-interior:${record.id}`;
  group.position.set(position.x, position.y, position.z);
  group.userData = {
    objectInterior: true,
    canonicalObjectId: record.id,
    schema: descriptor.schema,
    localOnly: true,
    simulation: true,
  };
  const geometries = [];
  const materials = [];
  const textures = [];
  const colliders = [];
  const makeMaterial = (color, opacity = 1, side = THREE.DoubleSide) => {
    const material = new THREE.MeshStandardMaterial({ color, metalness: 0.72, roughness: 0.28, transparent: opacity < 1, opacity, side });
    materials.push(material);
    return material;
  };
  const addMesh = (geometry, material, name, solid = false) => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.movementSolid = solid;
    group.add(mesh);
    return mesh;
  };
  const g = descriptor.geometry;
  const seal = descriptor.archetype === "seal" || descriptor.archetype === "seal-coin";
  // Stay in the lower open corridor used by the existing entry/return sweep;
  // moving the observer to the wall-collider midline would block its return.
  const contentHeight = (g.height ?? 2.5) * 0.2;
  // This is a local rendering pose, consumed by the existing movement owner.
  // Generic rooms surround the observer horizontally; the Seal retains its
  // vertical aperture and its existing navigation pose.
  const initialView = seal ? null : Object.freeze({
    position: Object.freeze({ x: 0, y: contentHeight, z: Math.min(0.4, (g.radius ?? 2.5) * 0.16) }),
    target: Object.freeze({ x: 0, y: contentHeight, z: 0 }),
  });
  if (seal) {
    const outer = addMesh(
      new THREE.TorusGeometry(g.outerRadius, g.outerTubeRadius, 16, 96),
      makeMaterial(accent),
      "seal-outer-ring",
      true,
    );
    const inner = addMesh(
      new THREE.TorusGeometry(g.innerRadius, g.innerTubeRadius, 14, 80),
      makeMaterial(0xc9a75e),
      "seal-inner-ring",
      true,
    );
    // Torus plane is XY; its normal is +Z, leaving the central aperture
    // aligned with the Z-axis entry corridor.
    const chamber = addMesh(
      new THREE.CylinderGeometry(g.chamberRadius, g.chamberRadius, g.chamberDepth, 64, 1, true),
      makeMaterial(0x3a6e72, 0.28, THREE.DoubleSide),
      "seal-inner-chamber",
      false,
    );
    chamber.rotation.x = Math.PI / 2;
    for (let i = 0; i < (g.innerDetailCount ?? 12); i++) {
      const angle = (Math.PI * 2 * i) / (g.innerDetailCount ?? 12);
      const detail = addMesh(
        new THREE.SphereGeometry(0.075, 8, 8),
        makeMaterial(0xe5cc8c),
        `seal-inner-detail-${i + 1}`,
        true,
      );
      detail.position.set(Math.cos(angle) * (g.innerRadius - 0.34), Math.sin(angle) * (g.innerRadius - 0.34), 0);
    }
    const relief = addMesh(
      new THREE.CylinderGeometry(g.chamberRadius * 0.48, g.chamberRadius * 0.48, 0.08, 48),
      makeMaterial(0x92764a),
      "seal-center-relief",
      true,
    );
    relief.rotation.x = Math.PI / 2;
    relief.position.z = -g.chamberDepth * 0.38;
    // Collision approximation for ring tubes and inner relief. A narrow
    // central entry corridor remains open; no invisible wall blocks entry.
    const ringSolids = (radius, tubeRadius, count = 48) => {
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count;
        colliders.push(Object.freeze({
          x: Math.cos(a) * radius,
          y: Math.sin(a) * radius,
          z: 0,
          radius: tubeRadius,
        }));
      }
    };
    ringSolids(g.outerRadius, g.outerTubeRadius);
    ringSolids(g.innerRadius, g.innerTubeRadius);
    colliders.push(Object.freeze({ x: 0, y: 0, z: -g.chamberDepth * 0.38, radius: g.chamberRadius * 0.48 }));
  } else {
    // Generic room/relic/arena interior: open cylindrical shell with a
    // declared doorway. Host may supply additional collision solids.
    const radius = g.radius ?? 2.5;
    const height = g.height ?? 2.5;
    const wall = addMesh(
      new THREE.CylinderGeometry(radius, radius, height, 48, 1, true, Math.PI / 4, Math.PI * 1.5),
      makeMaterial(accent, 0.2, THREE.DoubleSide),
      `${descriptor.archetype}-interior-shell`,
      true,
    );
    wall.position.y = height / 2;
    for (let i = 0; i < 24; i++) {
      const a = (Math.PI * 2 * i) / 24;
      // Keep the +X doorway open in both visible shell and collision proxy.
      if (a < Math.PI / 4 || a > Math.PI * 7 / 4) continue;
      colliders.push(Object.freeze({ x: Math.cos(a) * radius, y: height / 2, z: Math.sin(a) * radius, radius: 0.16 }));
    }
  }
  // Information is spatialized into inspectable regions. Each marker
  // carries the original read-only canonical entry in userData; no placeholder
  // content is invented when the record has no data.
  const contentRoot = new THREE.Group();
  contentRoot.name = `interior-content:${record.id}`;
  contentRoot.userData = { interiorContent: true, canonicalObjectId: record.id, schema: contentIndex.schema };
  const contentRegions = [];
  const contentTargets = [];
  const contentTargetDisposers = [];
  const pendingContentTargets = [];
  let activeRegion = contentIndex.regions[0]?.id ?? "information";
  const regionRadius = seal
    ? Math.max(0.55, g.chamberRadius * 0.72)
    : Math.max(0.8, (g.radius ?? 2.5) * 0.62);
  const candidates = contentIndex.regions.flatMap((region, regionIndex) => region.entries.slice(0, 32).map((entry, entryIndex) => ({
    entry, regionIndex, entryIndex, id: String(entry?.id ?? entry?.contentId ?? `${region.id}:${entryIndex}`),
  })));
  const focused = candidates.find(item => item.id === focusContentId)
    ?? candidates.find(item => item.entry?.present !== false && item.entry?.sourcePath !== "identity" && item.id !== "canonical-identity")
    ?? candidates.find(item => item.entry?.present !== false)
    ?? candidates[0];
  const focusedRegionIndex = focused?.regionIndex ?? 0;
  const regionColors = { information: 0x9d8cf0, evidence: 0xe4c27b, history: 0x70c9d4, nested: 0x8dc58e, provenance: 0xc28cda, operations: 0xe39a6e };
  contentIndex.regions.forEach((region, regionIndex) => {
    const angle = (Math.PI * 2 * (regionIndex - (seal ? 0 : focusedRegionIndex))) / Math.max(1, contentIndex.regions.length) - Math.PI / 2;
    const anchor = new THREE.Group();
    anchor.name = `interior-region:${region.id}`;
    if (seal) anchor.position.set(Math.cos(angle) * regionRadius, Math.sin(angle) * regionRadius, 0.22);
    else anchor.position.set(Math.cos(angle) * regionRadius, contentHeight, Math.sin(angle) * regionRadius);
    anchor.userData = {
      interiorRegion: region.id, label: region.label, kind: region.kind, count: region.count,
      canonicalObjectId: record.id, entries: region.entries, readOnly: true,
    };
    const marker = addMesh(
      new THREE.SphereGeometry(region.count ? 0.13 : 0.07, 10, 8),
      makeMaterial(regionColors[region.id] ?? 0x52636a, region.count ? 1 : 0.38),
      `interior-region-marker:${region.id}`, false,
    );
    marker.position.copy(anchor.position);
    marker.userData = {
      ...marker.userData, interiorRegion: region.id, label: region.label, count: region.count,
      protected:contentIndex.protected===true,
      entries: region.entries, canonicalObjectId: record.id, readOnly: true,
    };
    contentTargets.push(marker);
    const disposeMarkerTarget = onContentTarget?.(marker);
    if (typeof disposeMarkerTarget === "function") contentTargetDisposers.push(disposeMarkerTarget);
    const contentIds = [];
    region.entries.slice(0, 32).forEach((entry, entryIndex) => {
      const item = entry && typeof entry === "object" ? entry : { value: entry };
      const contentId = String(item.id ?? item.contentId ?? `${region.id}:${entryIndex}`);
      const artifactGeometry = new THREE.OctahedronGeometry(0.055 + Math.min(entryIndex, 8) * 0.004, 0);
      geometries.push(artifactGeometry);
      const artifactMaterial = makeMaterial(regionColors[region.id] ?? 0xd7b46a, item.present === false ? 0.34 : 0.96);
      const artifact = new THREE.Mesh(artifactGeometry, artifactMaterial);
      artifact.name = `interior-artifact:${region.id}:${contentId}`;
      const orbit = 0.19 + (entryIndex % 4) * 0.075;
      const focusedEntryIndex = !seal && regionIndex === focusedRegionIndex ? focused?.entryIndex ?? 0 : 0;
      const phase = angle + (Math.PI * 2 * (entryIndex - focusedEntryIndex)) / Math.max(1, Math.min(region.entries.length, 32));
      if (seal) {
        artifact.position.set(
          anchor.position.x + Math.cos(phase) * orbit,
          anchor.position.y + Math.sin(phase) * orbit,
          anchor.position.z + 0.10 + Math.floor(entryIndex / 4) * 0.065,
        );
      } else {
        artifact.position.set(
          anchor.position.x + Math.cos(phase) * orbit,
          anchor.position.y + 0.24 + Math.floor(entryIndex / 4) * 0.065,
          anchor.position.z + Math.sin(phase) * orbit,
        );
      }
      artifact.userData = {
        interiorContentItem: true, canonicalObjectId: record.id, regionId: region.id,
        contentId, kind: String(item.kind ?? region.kind), label: String(item.label ?? item.title ?? contentId), present:item.present !== false,
        ...(contentIndex.protected===true?{protected:true}:{value:item.value ?? item.summary ?? item.detail ?? item,sourcePath:item.sourcePath ?? item.source ?? null}),readOnly:true,
        sourceRevision:contentIndex.sourceRevision??null,
        objectRevision: contentIndex.objectRevision ?? null, worldVersion: contentIndex.worldVersion ?? null, sessionId: contentIndex.sessionId ?? null,
      };
      contentRoot.add(artifact);
      contentTargets.push(artifact);
      contentIds.push(contentId);
      // Browser-only, world-anchored label: no fixed overlay or second UI surface.
      if (typeof document !== "undefined" && THREE.CanvasTexture && THREE.Sprite && typeof document.createElement === "function") {
        const canvas = document.createElement("canvas");
        canvas.width = 384; canvas.height = 96;
        const context = canvas.getContext?.("2d");
        if (context) {
          context.clearRect(0,0,canvas.width,canvas.height);
          context.fillStyle = "rgba(10,16,24,0.78)";
          context.fillRect(0,0,canvas.width,canvas.height);
          context.fillStyle = "#f2ead8";
          context.font = "26px sans-serif";
          context.textBaseline = "middle";
          context.fillText((String(item.label ?? item.title ?? contentId)+(item.present===false?" · unavailable":"")).slice(0,34),14,48);
          const texture = new THREE.CanvasTexture(canvas);
          if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
          const labelMaterial = new THREE.SpriteMaterial({ map:texture, transparent:true, depthTest:false });
          const labelSprite = new THREE.Sprite(labelMaterial);
          labelSprite.name = `interior-artifact-label:${contentId}`;
          labelSprite.position.set(artifact.position.x,artifact.position.y+(seal?0:0.18),artifact.position.z+(seal?0.15:0));
          labelSprite.scale.set(0.72,0.18,1);
          labelSprite.userData = { canonicalObjectId:record.id, contentId, readOnly:true };
          contentRoot.add(labelSprite);
          textures.push(texture); materials.push(labelMaterial);
        }
      }
      pendingContentTargets.push(artifact);
    });
    contentRegions.push(Object.freeze({
      id: region.id, label: region.label, kind: region.kind, count: region.count,
      entries: region.entries, contentIds: Object.freeze(contentIds),
      position: Object.freeze({x:anchor.position.x,y:anchor.position.y,z:anchor.position.z}),
    }));
    contentRoot.add(anchor);
  });
  group.add(contentRoot);
  function selectRegion(regionId) {
    const region = contentIndex.regions.find((item)=>item.id===regionId);
    if (!region) return null;
    activeRegion = region.id;
    return region;
  }
  selectRegion(activeRegion);
  let disposed = false;
  let mounted = false;
  function commit() {
    if (disposed) throw new Error("OBJECT_INTERIOR_RESOURCE_DISPOSED");
    if (mounted) return true;
    scene.add(group); mounted = true;
    for (const target of pendingContentTargets) {
      const disposeTarget = onContentTarget?.(target);
      if (typeof disposeTarget === "function") contentTargetDisposers.push(disposeTarget);
    }
    return true;
  }
  if (autoMount) commit();
  return Object.freeze({
    descriptor,
    initialView,
    contentIndex,
    commit,
    get mounted() { return mounted; },
    artifactCount:contentIndex.regions.reduce((total,region)=>total+(region.entries?.length??0),0),
    contentRegions: Object.freeze(contentRegions),
    selectRegion,
    get activeRegion() { return activeRegion; },
    group,
    colliders: Object.freeze(colliders),
    dispose() {
      if (disposed) return;
      disposed = true;
      group.parent?.remove(group);
      mounted = false;
      contentTargetDisposers.forEach(dispose => dispose());
      contentTargets.forEach(target => target.parent?.remove(target));
      geometries.forEach((geometry) => geometry.dispose?.());
      materials.forEach((material) => material.dispose?.());
      textures.forEach((texture) => texture.dispose?.());
    },
  });
}

export { SEAL_INTERIOR_SPEC };
