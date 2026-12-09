/** Resolve only a known static route or an explicit same-origin host setting. */
export function canonicalProjectionControllerUrl({ pageUrl, configuredUrl = null } = {}) {
  let current;
  try { current = new URL(pageUrl); } catch { return null; }
  if (!['https:', 'http:'].includes(current.protocol)) return null;
  let target;
  if (configuredUrl !== null) {
    if (typeof configuredUrl !== 'string' || !configuredUrl.trim()) return null;
    try { target = new URL(configuredUrl, current); } catch { return null; }
    if (target.origin !== current.origin || target.username || target.password) return null;
  } else {
    const marker = '/services/vivo/web/phone/';
    const index = current.pathname.indexOf(marker);
    if (index < 0 || current.pathname.indexOf(marker, index + marker.length) >= 0) return null;
    target = new URL(current.pathname.slice(0, index) + '/index.html', current.origin);
  }
  target.hash = '';
  target.search = '';
  target.searchParams.set('feature', 'reality-lens');
  target.searchParams.set('projection-controller', '1');
  return target.href;
}
