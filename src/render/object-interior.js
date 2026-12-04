import { createObjectInteriorDescriptor, createInteriorContentIndex, SEAL_INTERIOR_SPEC } from "../domains/object-interior.js";

/**
 * Builds disposable interior presentation geometry around an existing
 * canonical object. Geometry is never written back to the world record.
 */
export function createObjectInteriorScene({ THREE, scene, record, position, accent = 0xd7b46a, documentRoot = globalThis.document } = {}) {
  if (!THREE?.Group || !THREE?.Mesh || !scene?.add) throw new TypeError("Three.js scene and geometry constructors are required");
  const descriptor = createObjectInteriorDescriptor(record);
  const contentIndex = createInteriorContentIndex(record);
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
  if (descriptor.archetype === "seal" || descriptor.archetype === "seal-coin") {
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
  // Information is spatialized into four inspectable regions. Each marker
  // carries the original read-only canonical entry in userData; no placeholder
  // content is invented when the record has no data.
  const contentRoot = new THREE.Group();
  contentRoot.name = `interior-content:${record.id}`;
  contentRoot.userData = { interiorContent: true, canonicalObjectId: record.id, schema: contentIndex.schema };
  const contentRegions = [];
  let contentPanel = null;
  let contentBody = null;
  let activeRegion = "information";
  const regionRadius = descriptor.archetype === "seal" || descriptor.archetype === "seal-coin"
    ? Math.max(0.55, g.chamberRadius * 0.72)
    : Math.max(0.8, (g.radius ?? 2.5) * 0.62);
  contentIndex.regions.forEach((region, regionIndex) => {
    const angle = (Math.PI * 2 * regionIndex) / 4 - Math.PI / 2;
    const anchor = new THREE.Group();
    anchor.name = `interior-region:${region.id}`;
    anchor.position.set(Math.cos(angle) * regionRadius, Math.sin(angle) * regionRadius, 0.22);
    anchor.userData = {
      interiorRegion: region.id,
      label: region.label,
      kind: region.kind,
      count: region.count,
      canonicalObjectId: record.id,
      entries: region.entries,
      readOnly: true,
    };
    const marker = addMesh(
      new THREE.SphereGeometry(region.count ? 0.13 : 0.07, 10, 8),
      makeMaterial(region.count ? 0xe4c27b : 0x52636a, region.count ? 1 : 0.38),
      `interior-region-marker:${region.id}`,
      false,
    );
    marker.position.copy(anchor.position);
    marker.userData = {
      ...marker.userData,
      interiorRegion: region.id,
      label: region.label,
      count: region.count,
      entries: region.entries,
      canonicalObjectId: record.id,
      readOnly: true,
    };
    contentRegions.push(Object.freeze({
      id: region.id, label: region.label, kind: region.kind,
      count: region.count, entries: region.entries,
      position: Object.freeze({x:anchor.position.x,y:anchor.position.y,z:anchor.position.z}),
    }));
    contentRoot.add(anchor);
  });
  group.add(contentRoot);
  if (documentRoot?.createElement && documentRoot?.body) {
    contentPanel = documentRoot.createElement("aside");
    contentPanel.id = `object-interior-content-${record.id.replace(/[^a-zA-Z0-9_-]/g,"-")}`;
    contentPanel.setAttribute("aria-label", `Contents of ${record.name ?? record.title ?? record.id}`);
    contentPanel.style.cssText = "position:fixed;right:16px;top:16px;z-index:1250;max-width:min(380px,calc(100vw - 32px));max-height:55vh;overflow:auto;padding:14px;border:1px solid #a88b55;border-radius:12px;background:#101a1eee;color:#f3e8c9;font:13px system-ui;box-shadow:0 8px 30px #0008";
    const heading = documentRoot.createElement("strong");
    heading.textContent = record.name ?? record.title ?? record.id;
    const nav = documentRoot.createElement("nav");
    nav.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:10px 0";
    contentBody = documentRoot.createElement("pre");
    contentBody.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:12px/1.5 system-ui";
    for (const region of contentIndex.regions) {
      const button = documentRoot.createElement("button");
      button.type = "button";
      button.textContent = `${region.label} (${region.count})`;
      button.setAttribute("aria-label", `Show ${region.label}, ${region.count} entries`);
      button.addEventListener("click", () => selectRegion(region.id));
      nav.append(button);
    }
    contentPanel.append(heading,nav,contentBody);
    documentRoot.body.append(contentPanel);
  }
  function selectRegion(regionId) {
    const region = contentIndex.regions.find((item)=>item.id===regionId);
    if (!region) return null;
    activeRegion = region.id;
    if (contentBody) {
      contentBody.textContent = region.count
        ? region.entries.map((entry,index)=>`${index+1}. ${typeof entry==="string" ? entry : JSON.stringify(entry,null,2)}`).join("\\n\\n")
        : `No canonical ${region.label.toLowerCase()} records are attached to this object yet.`;
    }
    return region;
  }
  selectRegion(activeRegion);
  scene.add(group);
  let disposed = false;
  return Object.freeze({
    descriptor,
    contentIndex,
    contentRegions: Object.freeze(contentRegions),
    selectRegion,
    get activeRegion() { return activeRegion; },
    group,
    colliders: Object.freeze(colliders),
    dispose() {
      if (disposed) return;
      disposed = true;
      group.parent?.remove(group);
      contentPanel?.remove?.();
      geometries.forEach((geometry) => geometry.dispose?.());
      materials.forEach((material) => material.dispose?.());
    },
  });
}

export { SEAL_INTERIOR_SPEC };
