import { ensureTumboTokenFacade } from '../domains/token.js';

/** Mount existing token controls inside the current Asset Token surface.
 * All three views share the canonical engine; opening them never funds it. */
export function mountTokenOwnerTools({ documentRoot = globalThis.document, host } = {}) {
  if (!host) return Object.freeze({ destroy() {} });
  const root = documentRoot.createElement('details');
  root.dataset.tokenOwnerTools = 'true';
  const summary = documentRoot.createElement('summary');
  summary.textContent = 'Local balances, transfers & vault'; summary.style.minHeight = '44px';
  const boundary = documentRoot.createElement('p');
  boundary.textContent = 'Simulated points in this browser. These controls use the existing ledger; the allocation map above remains a read-only policy preview.';
  const status = documentRoot.createElement('p'); status.setAttribute('role', 'status');
  const content = documentRoot.createElement('div'); content.dataset.tokenOwnerContent = 'true';
  const style = documentRoot.createElement('style');
  style.textContent = '[data-token-owner-tools]{min-width:0;margin-top:12px;overflow-wrap:anywhere}[data-token-owner-tools] summary{cursor:pointer;display:flex;align-items:center;min-height:44px}[data-token-owner-tools] button,[data-token-owner-tools] input,[data-token-owner-tools] select{min-height:44px;box-sizing:border-box}[data-token-owner-content]>*{min-width:0}[data-token-owner-content] .tt-body,[data-token-owner-content] .tv-body{max-height:none;overflow:visible}[data-token-owner-content] .tt-head,[data-token-owner-content] .tv-head{cursor:default}[data-token-owner-content] #token-ticker{position:relative!important;inset:auto!important;transform:none!important;width:100%!important;max-width:100%!important}';
  root.append(summary, boundary, status, content, style); host.append(root);
  let disposed = false, loading = null, transfer = null, vault = null, tickerTeardown = null;
  const panels = [];
  function attach(panel, title, open) {
    if (!panel) throw new Error(`${title} did not mount`);
    panel.dataset.lensSurfaceAttached = 'true';
    if (panel.id) documentRoot.dispatchEvent(new CustomEvent('matumbo:reality-lens-surface-attachment', { detail: { panelId: panel.id, attached: true } }));
    panel.dataset.tokenEmbedded = 'true'; panel.removeAttribute('data-compact'); panel.removeAttribute('data-panel-space');
    Object.assign(panel.style, { position: 'relative', left: 'auto', right: 'auto', top: 'auto', bottom: 'auto', transform: 'none', width: '100%', height: 'auto', maxHeight: 'none', maxWidth: 'none', margin: '0', padding: '0', border: '0', borderRadius: '0', background: 'transparent', boxShadow: 'none', backdropFilter: 'none', overflow: 'visible', zIndex: 'auto' });
    for (const chrome of panel.querySelectorAll('.surface-grip,.surface-resize,#tt-close,#tt-minimize,.tv-head [data-act="min"]')) chrome.hidden = true;
    panel.hidden = false; panel.setAttribute('aria-hidden', 'false');
    const section = documentRoot.createElement('details'), label = documentRoot.createElement('summary'); label.textContent = title;
    section.dataset.tokenOwnerSection = title; section.addEventListener('toggle', () => { if (section.open && !disposed) open?.(); });
    section.append(label, panel); content.append(section); panels.push(panel);
  }
  async function load() {
    if (loading) return loading;
    status.textContent = 'Opening the existing local token controls…';
    loading = (async () => {
      const owner = ensureTumboTokenFacade();
      const modules = await Promise.all([
        import('../domains/token-transfers-ui.js'), import('../domains/token-vault-ui.js'), import('./token-ticker.js'),
      ]);
      if (disposed) return;
      transfer = modules[0].mountTokenTransferConsole({ documentRoot, embedded: true });
      vault = modules[1].mountTokenVaultUI({ embedded: true });
      if (transfer?.engine?.engine !== owner.engine || vault?.engine?.engine !== owner.engine) throw new Error('Token controls did not retain the canonical engine');
      tickerTeardown = modules[2].mountTokenTicker({ documentRoot });
      attach(documentRoot.getElementById('token-ticker'), 'Balances & receipts');
      attach(transfer.panel, 'Local transfers', () => transfer.open());
      attach(vault.panel, 'Vault & savings', () => vault.open());
      status.textContent = 'Local token controls ready. Funding and every transfer require their own explicit action.';
    })().catch(error => {
      transfer?.dispose?.(); vault?.dispose?.(); tickerTeardown?.();
      transfer = null; vault = null; tickerTeardown = null;
      for (const panel of panels.splice(0)) panel.remove(); content.replaceChildren(); loading = null;
      if (!disposed) status.textContent = `Token controls unavailable: ${error?.message ?? error}. Saved balances have not been replaced.`;
    });
    return loading;
  }
  const onToggle = () => { if (root.open && !disposed) void load(); };
  root.addEventListener('toggle', onToggle);
  return Object.freeze({
    getSnapshot: () => Object.freeze({ loaded: Boolean(transfer && vault), source: 'existing-token-owner', simulation: true }),
    destroy() {
      if (disposed) return; disposed = true; root.removeEventListener('toggle', onToggle);
      transfer?.dispose?.(); vault?.dispose?.(); tickerTeardown?.();
      for (const panel of panels.splice(0)) panel.remove(); root.remove();
    },
  });
}
