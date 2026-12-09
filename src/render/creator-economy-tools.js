import { mountOurplaceEconomy } from './ourplace-economy.js';

/** Creator/economic content remains inside the existing NFT Atelier owner. */
export function mountCreatorEconomyTools({ host, runtime, error = null, applyDesign, onNavigate,
  documentRoot = globalThis.document, windowRoot = globalThis.window } = {}) {
  if (!host || !documentRoot) throw new Error('Creator economics need the existing NFT Atelier host');
  const root = documentRoot.createElement('details');
  root.setAttribute('data-creator-economy-tools', '');
  const summary = documentRoot.createElement('summary');
  summary.textContent = 'Creator & economic rehearsals';
  summary.style.cssText = 'min-height:44px;padding:12px 0;cursor:pointer;font:600 14px system-ui';
  const content = documentRoot.createElement('div');
  content.style.minWidth = '0';
  const status = documentRoot.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('data-creator-economy-storage', '');
  status.style.overflowWrap = 'anywhere';
  root.append(summary, status, content);
  host.append(root);
  let tools = null, disposed = false;
  function refresh() {
    if (disposed) return;
    const snapshot = runtime?.snapshot();
    status.textContent = error ? `Economic history unavailable: ${error.message ?? error}. Existing world contents remain available.`
      : `Local rehearsal · ${snapshot?.storageStatus ?? 'unavailable'} · ${snapshot?.restoreStatus ?? 'no verified checkpoint'}. Rewards require an exact funded receipt.`;
    if (root.open && tools) tools.refresh();
  }
  function synchronize() {
    if (disposed) return;
    if (root.open && runtime && !error && !tools) {
      tools = mountOurplaceEconomy({ host: content, runtime, applyDesign, onNavigate, documentRoot, windowRoot });
    }
    tools?.setActive(root.open);
    refresh();
  }
  root.addEventListener('toggle', synchronize);
  refresh();
  return Object.freeze({
    root, refresh,
    open(tab=null) {
      if(disposed)return false;
      if(tab!==null&&!['creator','compute','services','markets','credit','proof'].includes(tab))throw new Error('Unknown Creator economic section');
      root.open=true;synchronize();if(tab&&tools)tools.selectTab(tab);return Boolean(tools);
    },
    close() { root.open = false; tools?.setActive(false); },
    applyRestoredDesign() {
      if (!runtime || disposed || error) return false;
      const snapshot = runtime.snapshot();
      if (snapshot.restoreStatus !== 'restored-validated-local-bundle' || !snapshot.designSession.undoDepth) return false;
      try {
        const effect = applyDesign(snapshot.designSession.descriptor);
        if (!effect?.applied) throw new Error(effect?.reason ?? 'Current object owner could not restore the reviewed design');
        return true;
      } catch (failure) {
        status.textContent = `Saved design needs review: ${failure.message}. No new design or payment was authorized.`;
        return false;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tools?.dispose();
      root.removeEventListener('toggle', synchronize);
      root.remove();
    },
  });
}
