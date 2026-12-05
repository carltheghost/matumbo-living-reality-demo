import { REALITY_LENS_GROUPS } from '../domains/reality-lens-engine.js?v=20261204-reviewed-backlog1';

const SPACE_IDS = new Set(REALITY_LENS_GROUPS.map(group => group.id));
export const FEATURE_ROUTE_CONTEXT_KEYS = Object.freeze([
  'panel', 'person', 'node', 'draft', 'localDraft', 'draftSource', 'contract',
  'record', 'graph', 'journey', 'live', 'city', 'space',
]);

/** A new feature selection drops the previous owner's route arguments. */
export function featureNavigationUrl(href, featureId, spaceId = null) {
  if (typeof featureId !== 'string' || !featureId) throw new Error('Feature identity is required');
  if (spaceId !== null && (featureId !== 'reality-lens' || !SPACE_IDS.has(spaceId))) {
    throw new Error('Unknown Reality Lens space');
  }
  const url = new URL(href);
  FEATURE_ROUTE_CONTEXT_KEYS.forEach(key => url.searchParams.delete(key));
  url.searchParams.set('feature', featureId);
  if (spaceId !== null) url.searchParams.set('space', spaceId);
  url.hash = '';
  return url;
}

export function resolveRealityLensSpaceRoute(search) {
  const query = new URLSearchParams(search);
  if (!query.has('space')) return Object.freeze({ status: 'absent' });
  if (query.getAll('feature').length !== 1 || query.get('feature') !== 'reality-lens'
      || query.getAll('space').length !== 1 || !SPACE_IDS.has(query.get('space'))
      || FEATURE_ROUTE_CONTEXT_KEYS.some(key => key !== 'space' && query.has(key))) {
    return Object.freeze({ status: 'rejected' });
  }
  return Object.freeze({ status: 'valid', spaceId: query.get('space') });
}

/** Address/history adapter over the mounted navigator and native Assembly. */
export function createRealityLensNavigation({ getAssembly, getNavigator, windowRoot = globalThis.window } = {}) {
  return Object.freeze({
    navigateSpace(spaceId = null) {
      const url = featureNavigationUrl(windowRoot.location.href, 'reality-lens', spaceId);
      const navigator = getNavigator();
      navigator?.select('reality-lens', 'space', { updateLocation: false });
      navigator?.close();
      if (url.href !== windowRoot.location.href) windowRoot.history.pushState({ feature: 'reality-lens', space: spaceId }, '', url.href);
      return true;
    },
    restoreSpace() {
      const route = resolveRealityLensSpaceRoute(windowRoot.location.search);
      if (route.status === 'absent') return false;
      const assembly = getAssembly(), navigator = getNavigator();
      if (!assembly || !navigator) return false;
      // select() closes the previous feature through its original owner. It
      // cannot request provider data for a popstate, or mutate the address.
      navigator.select('reality-lens', 'popstate', { updateLocation: false });
      navigator.close();
      assembly.open({ lensMode: true });
      if (route.status === 'valid') assembly.openSpace(route.spaceId, { updateLocation: false });
      else assembly.overview();
      return true;
    },
  });
}

/** Frame existing native geometry without moving a feature or its timeline. */
export function frameNativeRealityGroup({ THREE, spatial, groupId, camera, controls,
  viewportWidth, viewportHeight, safeTop = 80, safeBottom = 80, safeSide = 20 } = {}) {
  const members = [...spatial.nodes.values()].filter(node => node.lensGroup === groupId && node.isTab);
  if (!members.length) return null;
  const bounds = new THREE.Box3();
  for (const node of members) {
    const geometry = node.tabMesh?.geometry;
    if (!geometry) continue;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const radius = geometry.boundingSphere.radius * (node.scale ?? 1) * (node.size ?? 1);
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('Space geometry must have finite bounds');
    const extent = new THREE.Vector3(radius, radius, radius);
    bounds.expandByPoint(node.position.clone().sub(extent));
    bounds.expandByPoint(node.position.clone().add(extent));
  }
  if (bounds.isEmpty()) return null;
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const height = Math.max(1, viewportHeight), width = Math.max(1, viewportWidth);
  const availableHeight = Math.max(height * .2, height - safeTop - safeBottom);
  const availableWidth = Math.max(width * .2, width - safeSide * 2);
  const tangent = Math.tan(camera.fov * Math.PI / 360);
  const vertical = Math.atan(tangent * availableHeight / height);
  const horizontal = Math.atan(tangent * availableWidth / height);
  const distance = Math.max(sphere.radius / Math.sin(vertical), sphere.radius / Math.sin(horizontal)) + .5;
  const boundedDistance = Math.min(controls.maxDistance ?? 220, Math.max(controls.minDistance ?? .45, distance));
  const outward = camera.position.clone().sub(controls.target);
  if (outward.lengthSq() < 1e-8) outward.set(54, 36, 164);
  outward.normalize().multiplyScalar(boundedDistance);
  const targetYOffset = (safeBottom - safeTop) / height * boundedDistance * tangent;
  const target = sphere.center.clone().addScaledVector(camera.up, -targetYOffset);
  return { target, position: target.clone().add(outward), distance: boundedDistance,
    capped: boundedDistance < distance, bounds, memberIds: members.map(node => node.feature.id) };
}
