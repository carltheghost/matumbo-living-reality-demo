import { mountOurplaceStudio } from './ourplace-studio.js?v=20261204-reviewed-backlog1';
import { mountCreatorAssetInspector } from './creator-asset-inspector.js';

/** Add source planning and asset inspection inside the existing Creator object. */
export function mountCreatorStudioTools({
  host,
  documentRoot = globalThis.document,
  windowRoot = globalThis.window,
  getActor = () => 'u:you',
  getDesign = () => null,
} = {}) {
  if (!host || !documentRoot) throw new Error('Creator tools need the existing NFT Atelier host.');
  const root = documentRoot.createElement('details');
  root.setAttribute('data-creator-studio-tools', '');
  const summary = documentRoot.createElement('summary');
  summary.textContent = 'Sources & assets';
  const content = documentRoot.createElement('div');
  content.setAttribute('data-creator-studio-content', '');
  root.append(summary, content);
  host.append(root);
  const style = documentRoot.createElement('style');
  style.textContent = '[data-creator-studio-tools]{margin-top:16px;border-top:1px solid #73c7ec44;padding-top:8px;min-width:0}[data-creator-studio-tools]>summary{cursor:pointer;min-height:44px;padding:12px 0;font:600 14px system-ui;color:#d9f2fa}[data-creator-studio-content]{display:grid;gap:16px;min-width:0}[data-creator-studio-tools] button,[data-creator-studio-tools] input,[data-creator-studio-tools] select,[data-creator-studio-tools] summary{min-height:44px}[data-creator-studio-tools] :focus-visible{outline:2px solid #91e4ff;outline-offset:2px}';
  (documentRoot.head || host).append(style);
  let studio = null, inspector = null, disposed = false;
  function unmount() {
    inspector?.dispose();
    studio?.dispose();
    inspector = studio = null;
    content.replaceChildren();
  }
  function synchronize() {
    if (disposed) return;
    if (!root.open) { unmount(); return; }
    if (studio) { studio.refresh(); inspector.refresh(); return; }
    studio = mountOurplaceStudio({ host: content, documentRoot, windowRoot, getActor, getDesign, onBack: close });
    inspector = mountCreatorAssetInspector({ host: content, documentRoot, windowRoot, getActor });
  }
  function close() { root.open = false; unmount(); summary.focus(); }
  root.addEventListener('toggle', synchronize);
  return Object.freeze({
    root,
    open() { if (disposed) return; root.open = true; synchronize(); },
    close,
    refresh: synchronize,
    getStudio: () => studio?.studio ?? null,
    dispose() {
      if (disposed) return;
      disposed = true;
      unmount();
      root.removeEventListener('toggle', synchronize);
      root.remove();
      style.remove();
    },
  });
}
