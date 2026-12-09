/* Reality .25 uses the existing Reality Lens object and its reading surface.
 * The pinned model is a local simulation, not another world renderer. */
import { RealityField } from '../../vendor/matumbo-living-reality-25/reality-field.js';

const OWNER = 'reality-lens';
const PANEL_ID = 'matumbo-reality25';
const ATTACHMENT_EVENT = 'matumbo:reality-lens-surface-attachment';
const FIELD_SEEDS = [['R01','R07'],['R07','R15'],['R15','R18'],['R02','R10'],['R10','R16'],['R05','R11']];
const mounted = new WeakMap();

export function mountReality25Bridge({ documentRoot = globalThis.document, windowRoot = globalThis.window,
  getAssembly = () => windowRoot?.__TUMBO_REALITY_ASSEMBLY__ } = {}) {
  if (!documentRoot?.body) throw new Error('Reality .25 needs the existing page');
  if (mounted.has(documentRoot)) return mounted.get(documentRoot);

  // Retain the command deck's click seam and put its visible entry in the
  // existing Lens directory, without a floating launcher over the world.
  const launcher = documentRoot.createElement('button');
  launcher.id = 'matumbo-reality25-launcher'; launcher.type = 'button'; launcher.hidden = true;
  launcher.textContent = 'Reality .25 · local field'; launcher.setAttribute('aria-controls', PANEL_ID);
  launcher.setAttribute('aria-expanded', 'false');
  const notice = documentRoot.createElement('p');
  notice.id = 'matumbo-reality25-notice'; notice.hidden = true; notice.setAttribute('role', 'status');
  const style = documentRoot.createElement('style');
  style.textContent = `
#matumbo-reality25[hidden],#matumbo-reality25-notice[hidden],#matumbo-reality25-launcher[hidden]{display:none!important}
#reality-assembly #matumbo-reality25-launcher{min-height:44px;width:100%;margin-top:6px;flex:none}
#matumbo-reality25{min-width:0;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
#matumbo-reality25 header{display:flex;align-items:center;justify-content:space-between;gap:12px}
#matumbo-reality25 h2{font-size:24px;margin:0}
#matumbo-reality25 p{margin:12px 0}
#matumbo-reality25 button,#matumbo-reality25 summary{min-height:44px;padding:10px;cursor:pointer;font:inherit;color:inherit}
#matumbo-reality25 button{border:1px solid #9acada66;border-radius:6px;background:#10232a}
#matumbo-reality25 button:focus-visible,#matumbo-reality25 summary:focus-visible{outline:2px solid #9ce7e4;outline-offset:2px}
#matumbo-reality25 [aria-pressed=true]{border-color:#efd18c;background:#40351f}
#matumbo-reality25 [data-actions]{display:flex;flex-wrap:wrap;gap:8px}
#matumbo-reality25 [data-realities]{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px}
#matumbo-reality25 [data-output]{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,monospace}
#matumbo-reality25-notice{position:fixed;right:16px;bottom:16px;z-index:12000;max-width:min(420px,calc(100vw - 32px));padding:14px;border:1px solid #9acada66;border-radius:8px;background:#10232a;color:#e4f3f4;font:16px/1.5 system-ui,sans-serif}
`;
  documentRoot.head.append(style); documentRoot.body.append(launcher, notice);
  let field = null, panel = null, attachedHost = null, returnFocus = null, state = 'idle', error = null;
  let disposed = false, opened = false, autoTimer = null, autoRequested = false, attempts = 0, admissionObserver = null;
  const removers = [];
  const listen = (target, name, handler, options) => {
    target?.addEventListener?.(name, handler, options);
    removers.push(() => target?.removeEventListener?.(name, handler, options));
  };
  const query = selector => panel?.querySelector(selector);
  const attached = () => panel?.getAttribute('data-lens-surface-attached') === 'true';
  const assemblyRoot = () => documentRoot.querySelector('#reality-assembly');
  function placeLauncher() {
    const directory = assemblyRoot()?.querySelector('.assembly-directory');
    if (!directory || disposed) return false;
    if (launcher.parentNode !== directory) directory.append(launcher);
    launcher.hidden = false; admissionObserver?.disconnect(); admissionObserver = null;
    return true;
  }
  function report(message) { error = message; notice.textContent = message; notice.hidden = false; }
  function render(receipt) {
    if (!field || !panel) return;
    const stats = field.stats(), selected = field.session.currentRealityId;
    query('[data-stats]').textContent = `${stats.realities} directions · ${stats.activeConnections} active links · ${stats.folds} folds · ${stats.events} events · ${stats.totalTicks} total ticks`;
    query('[data-selection]').textContent = selected
      ? `${selected} · ${field.getReality(selected).address.label} · local tick ${field.getReality(selected).timeline.tick}`
      : 'NUCLEUS · shared reference [0, 0, 0]';
    for (const button of panel.querySelectorAll('[data-reality]')) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-reality') === selected));
    }
    if (receipt !== undefined) query('[data-output]').textContent = typeof receipt === 'string' ? receipt : JSON.stringify(receipt, null, 2);
  }
  function ensurePanel() {
    if (panel) return;
    field = new RealityField();
    for (const [from, to] of FIELD_SEEDS) field.connect(from, to);
    field.fold('R01', 'R18');
    panel = documentRoot.createElement('section'); panel.id = PANEL_ID; panel.hidden = true;
    panel.setAttribute('aria-label', 'Reality .25 local field');
    panel.innerHTML = `<header><h2>Reality .25</h2><button type="button" data-close aria-label="Close Reality .25">Close</button></header>
      <p>Local field simulation inside Reality Lens. Its 18 directions, links and events stay in this page.</p>
      <p data-stats></p><p data-selection></p>
      <div data-actions><button type="button" data-fold>Fold R07 ↔ R18</button><button type="button" data-pulse>Pulse R07</button>
      <button type="button" data-step>Step field</button><button type="button" data-trace>Trace R01 → R18</button><button type="button" data-nucleus>Return to nucleus</button></div>
      <details><summary>Inspect the 18 directions</summary><div data-realities></div></details>
      <pre data-output role="status" aria-live="polite">Local field ready. Select an action to inspect its receipt.</pre>`;
    for (const reality of field.realties.values()) {
      const button = documentRoot.createElement('button'); button.type = 'button';
      button.setAttribute('data-reality', reality.id); button.setAttribute('aria-pressed', 'false');
      button.textContent = `${reality.id} · ${reality.address.label}`;
      listen(button, 'click', () => act(() => field.enter(reality.id)));
      query('[data-realities]').append(button);
    }
    listen(query('[data-close]'), 'click', close);
    listen(query('[data-fold]'), 'click', () => act(() => field.fold('R07', 'R18')));
    listen(query('[data-pulse]'), 'click', () => act(() => field.emit('R07', { type: 'pulse' })));
    listen(query('[data-step]'), 'click', () => act(() => { field.step(.5); return field.stats(); }));
    listen(query('[data-trace]'), 'click', () => act(() => field.trace('R01', 'R18')));
    listen(query('[data-nucleus]'), 'click', () => act(() => field.returnToNucleus()));
    documentRoot.body.append(panel); render();
  }
  function act(operation) {
    if (!opened || !attached() || disposed) return false;
    try { render(operation()); return true; }
    catch (failure) { render(`Field action unavailable: ${failure.message}`); return false; }
  }
  function open() {
    if (disposed) return false;
    const host = getAssembly();
    if (!host?.getFeatureObject?.(OWNER)?.root || typeof host.focusFeature !== 'function' || typeof host.mountFeatureSurface !== 'function') {
      state = 'unavailable'; report('Reality Lens is still loading. Open Reality .25 again when the world is ready.'); return false;
    }
    if (opened && attachedHost === host && attached()) return true;
    ensurePanel(); returnFocus = documentRoot.activeElement; panel.hidden = false; state = 'opening';
    try {
      if (host.focusFeature(OWNER) === false || host.mountFeatureSurface(OWNER, panel) !== true || !attached()) {
        throw new Error('The existing Lens object could not attach its field controls.');
      }
      attachedHost = host; opened = true; state = 'attached'; error = null; notice.hidden = true;
      launcher.setAttribute('aria-expanded', 'true'); render();
      assemblyRoot()?.querySelector('[data-directory-close]')?.click();
      query('[data-close]').focus({ preventScroll: true });
      return true;
    } catch (failure) {
      panel.hidden = true;
      if (attached()) host.clearFeatureSurface?.(OWNER, {closePanel:false});
      attachedHost = null; opened = false; state = 'unavailable';
      report(failure.message); return false;
    }
  }
  function cancelAutoOpen() {
    autoRequested = false;
    if (autoTimer !== null) (windowRoot?.clearTimeout ?? clearTimeout)(autoTimer);
    autoTimer = null;
  }
  function close() {
    cancelAutoOpen(); notice.hidden = true;
    const host = attachedHost, wasOpen = opened;
    attachedHost = null; opened = false; state = disposed ? 'destroyed' : field ? 'closed' : 'idle';
    launcher.setAttribute('aria-expanded', 'false');
    if (panel) { panel.hidden = true; if (host && attached()) host.clearFeatureSurface?.(OWNER, {closePanel:false}); }
    if (wasOpen) {
      const root = assemblyRoot();
      const focusTarget = [returnFocus, root?.querySelector('[data-directory-toggle]'), root?.querySelector('[data-quick-search]')]
        .find(candidate => candidate?.getClientRects?.().length);
      if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });
    }
    return wasOpen;
  }
  listen(launcher, 'click', open);
  listen(documentRoot, ATTACHMENT_EVENT, event => {
    if (event.detail?.panelId !== PANEL_ID || event.detail.attached !== false) return;
    // Another owner may take the reading surface. Hide only our returned DOM;
    // a later Close must not clear that neighbor's newly attached controls.
    attachedHost = null; opened = false; state = disposed ? 'destroyed' : 'closed';
    if (panel) panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
  });
  listen(documentRoot, 'keydown', event => {
    if (opened && event.key === 'Escape' && event.target?.closest?.(`#${PANEL_ID}`)) {
      event.preventDefault(); event.stopImmediatePropagation(); close();
    }
  }, true);
  listen(windowRoot, 'pagehide', event => { if (event.persisted) close(); else api.destroy(); });
  const api = Object.freeze({ open, close,
    getSnapshot: () => Object.freeze({ state, opened: opened && attached(), loaded: Boolean(field), owner: OWNER,
      projection: 'existing-reality-lens-surface', simulation: true, persistence: 'page-session', error,
      field: field ? field.snapshot() : null }),
    destroy() {
      if (disposed) return; disposed = true; close();
      admissionObserver?.disconnect(); admissionObserver = null;
      for (const remove of removers.splice(0)) remove();
      panel?.remove(); launcher.remove(); notice.remove(); style.remove(); mounted.delete(documentRoot);
    },
  });
  mounted.set(documentRoot, api);
  if (!placeLauncher()) {
    const Observer = windowRoot?.MutationObserver;
    if (typeof Observer === 'function') {
      admissionObserver = new Observer(placeLauncher);
      admissionObserver.observe(documentRoot.body, { childList: true, subtree: true });
    }
  }
  // A legacy explicit feature URL may arrive before the host finishes loading.
  // Retry that request only; ordinary page load starts no model or timer.
  autoRequested = new URLSearchParams(windowRoot?.location?.search ?? '').get('feature') === 'reality-25';
  function autoOpen() {
    autoTimer = null;
    if (!autoRequested || disposed) return;
    if (open()) { autoRequested = false; return; }
    if (++attempts < 120) autoTimer = (windowRoot?.setTimeout ?? setTimeout)(autoOpen, 250);
    else autoRequested = false;
  }
  if (autoRequested) autoOpen();
  return api;
}

if (globalThis.document?.body && globalThis.window && !globalThis.window.__TUMBO_REALITY25__) {
  globalThis.window.__TUMBO_REALITY25__ = mountReality25Bridge();
}
