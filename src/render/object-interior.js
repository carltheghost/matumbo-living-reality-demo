import { createObjectInteriorDescriptor, SEAL_INTERIOR_SPEC } from "../domains/object-interior.js";

/**
 * Builds disposable interior presentation geometry around an existing
 * canonical object. Geometry is never written back to the world record.
 */
export function createObjectInteriorScene({ THREE, scene, record, position, accent = 0xd7b46a } = {}) {
  if (!THREE?.Group || !THREE?.Mesh || !scene?.add) throw new TypeError("Three.js scene and geometry constructors are required");
  const descriptor = createObjectInteriorDescriptor(record);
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
  scene.add(group);
  let disposed = false;
  return Object.freeze({
    descriptor,
    group,
    colliders: Object.freeze(colliders),
    dispose() {
      if (disposed) return;
      disposed = true;
      group.parent?.remove(group);
      geometries.forEach((geometry) => geometry.dispose?.());
      materials.forEach((material) => material.dispose?.());
    },
  });
}

export { SEAL_INTERIOR_SPEC };
