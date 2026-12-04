/**
 * Stage 3 — spatial information artifacts for the existing Three.js scene.
 * Every artifact carries a canonical content reference. Geometry is a view,
 * never a substitute for the source record.
 */
export function createInformationArtifacts({
  THREE,
  contentItems,
  origin = { x: 0, y: 0, z: 0 },
  radius = 2.4,
  onInspect = null,
  objectId,
  regionId,
} = {}) {
  if (!THREE?.Group || !THREE?.Mesh || !THREE?.SphereGeometry || !THREE?.MeshStandardMaterial) {
    throw new TypeError("Existing Three.js namespace required");
  }
  if (!Array.isArray(contentItems) || contentItems.length === 0) {
    throw new Error("EMPTY_OBJECT_INTERIOR: cannot mount an empty information space");
  }
  const root = new THREE.Group();
  root.name = "object-information:" + objectId + ":" + regionId;
  root.userData = { objectId, regionId, presentationOnly: true };
  const count = contentItems.length;
  const artifactRadius = Math.max(0.12, Math.min(0.34, 1.4 / Math.sqrt(count)));
  const geometry = new THREE.SphereGeometry(artifactRadius, 12, 8);
  const materials = new Map();
  const positions = [];
  const palette = { evidence: 0x65d6c7, history: 0xd9b46b, object: 0x9d9cff };
  let disposed = false;

  contentItems.forEach((item, index) => {
    if (!item || typeof item.id !== "string" || !["evidence", "history", "object"].includes(item.kind)) {
      throw new TypeError("Spatial artifact must reference canonical ObjectSpace content");
    }
    const angle = (Math.PI * 2 * index) / count;
    const position = {
      x: origin.x + Math.cos(angle) * radius,
      y: origin.y + Math.sin(index * 1.618) * 0.24,
      z: origin.z + Math.sin(angle) * radius,
    };
    positions.push(position);
    const color = palette[item.kind];
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.35 });
      materials.set(color, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x, position.y, position.z);
    mesh.name = "information-artifact:" + item.id;
    mesh.userData = {
      canonicalObjectId: objectId,
      regionId,
      contentId: item.id,
      contentKind: item.kind,
      sourceId: item.sourceId ?? item.eventId ?? item.objectRef,
      inspectable: true,
      presentationOnly: true,
    };
    mesh.userData.onInspect = () => onInspect?.(item, mesh.userData);
    root.add(mesh);
  });

  return Object.freeze({
    group: root,
    positions: Object.freeze(positions),
    inspect(mesh) {
      if (disposed || !mesh?.userData?.inspectable || !root.children.includes(mesh)) return false;
      mesh.userData.onInspect?.();
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.clear();
      geometry.dispose();
      for (const material of materials.values()) material.dispose();
      materials.clear();
    },
    getSnapshot: () => Object.freeze({ objectId, regionId, artifactCount: count, disposed }),
  });
}
