/** Panel space manager — every floating 2D panel lives in its own simulated
 * space: fully draggable in 3D (plane + depth), small by default, and
 * materialized only through interaction (the translation-on-interact law:
 * closed until touched, only appears when needed).
 *
 * - Drag the grip to move a panel anywhere in the field (up / down /
 *   left / right). Shift-drag, mouse-wheel over the grip, or a two-pointer
 *   touch drag moves it in depth (back / forward); closer panels grow,
 *   farther panels shrink and dim.
 * - Panels open as small chips. Click / tap the grip to expand
 *   (materialize); click again to minimize. Each panel keeps its own
 *   independent transform, restored across sessions from local storage.
 * - Desktop only (viewport wider than 700px). On narrow viewports this
 *   module stays inert so the mobile panel manager keeps its
 *   one-panel-at-a-time behavior untouched.
 * - The 3D world (reality assembly LOD / spring-open) is not touched.
 *
 * Projection only: this moves 2D overlay elements. It changes no ledger,
 * identity, signing, settlement, wallet, custody, or authority state.
 */

/* ------------------------------------------------------------------ */
/* Pure geometry helpers (unit-tested).                                */
/* ------------------------------------------------------------------ */

/** Presentation only: opening a feature does not replace the canonical world. */
export function clampSurface(x, y, width, height, viewportWidth, viewportHeight) {
  return { x: Math.max(8, Math.min(x, Math.max(8, viewportWidth - width - 8))), y: Math.max(8, Math.min(y, Math.max(8, viewportHeight - height - 42))) };
}

export const PANEL_WIDTH_MIN = 220;
export const PANEL_HEIGHT_MIN = 160;

export function clampSurfaceSize(width,height,viewportWidth,viewportHeight) {
  const vw=Number.isFinite(Number(viewportWidth))?Number(viewportWidth):1024;
  const vh=Number.isFinite(Number(viewportHeight))?Number(viewportHeight):768;
  const maxWidth=Math.max(PANEL_WIDTH_MIN,Math.min(1200,vw*.8,vw-24));
  const maxHeight=Math.max(PANEL_HEIGHT_MIN,Math.min(900,vh*.8,vh-54));
  const nextWidth=Number.isFinite(Number(width))?Number(width):PANEL_WIDTH_MIN;
  const nextHeight=Number.isFinite(Number(height))?Number(height):PANEL_HEIGHT_MIN;
  return {
    width:Math.round(Math.max(PANEL_WIDTH_MIN,Math.min(nextWidth,maxWidth))),
    height:Math.round(Math.max(PANEL_HEIGHT_MIN,Math.min(nextHeight,maxHeight))),
  };
}

const PANEL_ARRANGEMENTS = new Set(["free","left","right","top","bottom","front","back"]);
export function normalizePanelArrangement(value) {
  const normalized=String(value??"free").trim().toLowerCase();
  return PANEL_ARRANGEMENTS.has(normalized)?normalized:"free";
}
import { isControllerOwnedPanel } from './panel-controller-ownership.js';

export const PANEL_DEPTH_MIN = -800;
export const PANEL_DEPTH_MAX = 500;
const PANEL_PERSPECTIVE = 1400;

/** Depth axis in px: positive = toward the viewer (closer), negative = away. */
export function clampDepth(z) {
  const n = Number(z);
  if (!Number.isFinite(n)) return 0;
  return Math.max(PANEL_DEPTH_MIN, Math.min(PANEL_DEPTH_MAX, n));
}

/** Perspective scale for a depth value: closer grows, farther shrinks. */
export function depthScale(z) {
  const c = clampDepth(z);
  return PANEL_PERSPECTIVE / (PANEL_PERSPECTIVE - c);
}

/** Subtle depth cue: farther panels dim slightly. */
export function depthBrightness(z) {
  const c = clampDepth(z);
  return Math.max(0.75, Math.min(1.12, 1 + c / 4500));
}

/** CSS transform for an independent panel transform {x, y, z}. */
export function composePanelTransform(x, y, z) {
  return `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0px) scale(${depthScale(z).toFixed(4)})`;
}

/* ------------------------------------------------------------------ */
/* Panel discovery (stub-testable).                                    */
/* ------------------------------------------------------------------ */

const EXTRA_PANEL_IDS = ['gesture-input-panel', 'media-preview', 'city-journey', 'hint'];

/** Every floating panel/tab: all asides plus the non-aside overlays. */
export function collectPanelDescriptors(documentRoot) {
  const out = [];
  const seen = new Set();
  const push = (el) => {
    if (!el || seen.has(el) || el.getAttribute?.('data-panel-space-ignore') === 'true' || isControllerOwnedPanel(el)) return;
    if (['portal-return-console','cube-dive-hud'].includes(el.id) || el.classList?.contains?.('assembly-directory') || el.classList?.contains?.('tl-panel')) return;
    seen.add(el);
    out.push({ id: el.id || el.getAttribute?.('data-panel-space-title') || '(panel)', el });
  };
  if (documentRoot && typeof documentRoot.querySelectorAll === 'function') {
    const asides = documentRoot.querySelectorAll('aside');
    for (const el of asides) push(el);
    for (const el of documentRoot.querySelectorAll('[data-floating-panel="true"]')) push(el);
  }
  if (documentRoot && typeof documentRoot.getElementById === 'function') {
    for (const id of EXTRA_PANEL_IDS) push(documentRoot.getElementById(id));
  }
  return out;
}

/** Human label for a panel's drag grip. */
export function panelTitle(el) {
  if (!el) return 'Panel';
  try {
    const explicit = el.getAttribute?.('data-panel-space-title');
    if (explicit?.trim()) return explicit.trim().slice(0,64);
    const labelled = el.getAttribute && el.getAttribute('aria-label');
    if (labelled && labelled.trim()) return labelled.trim().slice(0, 64);
    const head = el.querySelector && el.querySelector('h2, h3');
    const text = head && head.textContent && head.textContent.trim();
    if (text) return text.slice(0, 64);
  } catch { /* ignore and fall through */ }
  const id = (el.id || '').replace(/[-_]+/g, ' ').trim();
  return id ? id.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Panel';
}

/**
 * Visibility across the panel open mechanisms: `hidden`, the feature-shell
 * `.open` class, `<details>` `open`, and class-driven display (asset-launch).
 */
export function isPanelVisible(el, view) {
  if (!el) return false;
  if (el.hidden === true) return false;
  if (el.id === 'feature-shell') return !!(el.classList && el.classList.contains('open'));
  if (el.tagName === 'DETAILS') return el.open !== false;
  if (view && typeof view.getComputedStyle === 'function') {
    try {
      const cs = view.getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    } catch { /* ignore */ }
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Per-panel persisted space (best-effort local storage).              */
/* ------------------------------------------------------------------ */

const STORE_KEY = 'matumbo.panelSpace.v2';
const LEGACY_STORE_KEY = 'matumbo.panelSpace.v1';
const Z_BASE = 2200;
const PANEL_GUTTER = 18;
const RIGHT_RAIL_GUTTER = 116;

function readJson(view,key){
  try{
    const raw=view?.localStorage?.getItem?.(key);
    if(!raw)return {};
    const data=JSON.parse(raw);
    return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  }catch{return {};}
}

function readStore(view){
  const legacy=readJson(view,LEGACY_STORE_KEY);
  const modern=readJson(view,STORE_KEY);
  const merged={...legacy};
  for(const [id,value] of Object.entries(modern))merged[id]={...(merged[id]||{}),...(value||{})};
  return merged;
}

function writeStore(view,data){
  try{
    if(!view?.localStorage)return;
    view.localStorage.setItem(STORE_KEY,JSON.stringify(data));
    const legacy={};
    for(const [id,value] of Object.entries(data||{}))legacy[id]={x:value.x,y:value.y,z:value.z};
    view.localStorage.setItem(LEGACY_STORE_KEY,JSON.stringify(legacy));
  }catch{}
}

/* ------------------------------------------------------------------ */
/* Manager                                                             */
/* ------------------------------------------------------------------ */

const NARROW_QUERY = '(max-width:700px)';

const PANEL_SPACE_CSS = `
.surface-grip{display:flex;align-items:center;gap:8px;flex-shrink:0;padding:6px 8px;border-bottom:1px solid rgba(120,160,190,.25);touch-action:none;color:#d9eeff;font:12px system-ui;background:rgba(10,25,38,.35);border-radius:10px 10px 0 0;user-select:none;-webkit-user-select:none}
.surface-grip-toggle{flex:1;min-width:0;display:flex;align-items:center;gap:8px;overflow:hidden;color:inherit;background:transparent;border:0;padding:6px 4px;cursor:grab;font:inherit;text-align:left}
.surface-grip-toggle:active{cursor:grabbing}
.surface-grip-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.surface-grip-depth{flex:none;opacity:.55;font-size:10px;white-space:nowrap}
.surface-grip-action{flex:none;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#8fd8f2;border:1px solid rgba(120,180,220,.35);border-radius:6px;padding:3px 8px;white-space:nowrap}
.surface-grip-center{flex:none;color:inherit;background:#15283b;border:1px solid #68859e;border-radius:6px;padding:5px 9px;cursor:pointer;font-size:11px}
[data-panel-space]{transform-origin:0 0;transition-property:opacity !important}
[data-panel-space][data-compact="true"]{width:auto !important;max-width:min(340px,calc(100vw - 16px)) !important}
[data-panel-space][data-compact="true"] > :not(.surface-grip){display:none !important}
/* An expanded (materialized) console must never swallow the world: it stays
   bounded so the 3D field remains visible and interactive around it. */
[data-panel-space]:not([data-compact="true"]){max-width:min(80vw,calc(100vw - 16px)) !important;max-height:80vh !important}
@keyframes panelSpaceIn{from{opacity:0}to{opacity:1}}
.panel-space-appearing{animation:panelSpaceIn .18s ease-out}
#hint[data-panel-space]{cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
.surface-mini-cube{position:relative;width:42px;height:42px;flex:none;transform-style:preserve-3d;transform:rotateX(-18deg) rotateY(28deg);animation:panel-space-cube-spin 6s linear infinite;perspective:520px}
.surface-mini-face{position:absolute;inset:0;border:1px solid rgba(153,238,255,.55);border-radius:6px;background:linear-gradient(145deg,rgba(111,225,255,.34),rgba(8,26,36,.92));box-shadow:inset 0 0 14px rgba(103,224,255,.12),0 0 15px rgba(103,224,255,.09);backface-visibility:hidden}
.surface-mini-face--front{transform:translateZ(21px)}
.surface-mini-face--back{transform:rotateY(180deg) translateZ(21px)}
.surface-mini-face--right{transform:rotateY(90deg) translateZ(21px)}
.surface-mini-face--left{transform:rotateY(-90deg) translateZ(21px)}
.surface-mini-face--top{transform:rotateX(90deg) translateZ(21px)}
.surface-mini-face--bottom{transform:rotateX(-90deg) translateZ(21px)}
.surface-mini-mark{position:absolute;inset:0;display:grid;place-items:center;color:#e9fdff;font-size:13px;line-height:1;text-shadow:0 0 12px rgba(117,232,255,.82)}
@keyframes panel-space-cube-spin{0%{transform:rotateX(-18deg) rotateY(0deg)}50%{transform:rotateX(-18deg) rotateY(180deg)}100%{transform:rotateX(-18deg) rotateY(360deg)}}
.panel-space-resize{position:absolute;z-index:20;width:16px;height:16px;margin:-4px;background:transparent;border:0;padding:0;touch-action:none}
.panel-space-resize[data-dir="n"]{top:0;left:50%;transform:translate(-50%,-30%);cursor:ns-resize}
.panel-space-resize[data-dir="s"]{bottom:0;left:50%;transform:translate(-50%,30%);cursor:ns-resize}
.panel-space-resize[data-dir="e"]{top:50%;right:0;transform:translate(30%,-50%);cursor:ew-resize}
.panel-space-resize[data-dir="w"]{top:50%;left:0;transform:translate(-30%,-50%);cursor:ew-resize}
.panel-space-resize[data-dir="ne"]{top:0;right:0;transform:translate(30%,-30%);cursor:nesw-resize}
.panel-space-resize[data-dir="nw"]{top:0;left:0;transform:translate(-30%,-30%);cursor:nwse-resize}
.panel-space-resize[data-dir="se"]{bottom:0;right:0;transform:translate(30%,30%);cursor:nwse-resize}
.panel-space-resize[data-dir="sw"]{bottom:0;left:0;transform:translate(-30%,30%);cursor:nesw-resize}
.panel-space-dragging *,.panel-space-resizing *{user-select:none!important;-webkit-user-select:none!important}
@media(prefers-reduced-motion:reduce){.surface-mini-cube{animation:none}}
.surface-grip-arrange,.surface-grip-close{min-height:44px;min-width:44px;border:1px solid #68859e;border-radius:6px;background:#15283b;color:inherit;font-size:11px;padding:5px}
.surface-grip-close{color:#ffd5dc;font-size:18px}
.surface-grip{flex-wrap:wrap}
[data-panel-space][data-compact="true"]>.surface-grip{max-width:260px}
[data-panel-space][data-compact="true"] .surface-grip-center,[data-panel-space][data-compact="true"] .surface-grip-arrange{display:none}
.surface-mini-cube{width:28px;height:28px}
.surface-mini-face--front{transform:translateZ(14px)}
.surface-mini-face--back{transform:rotateY(180deg) translateZ(14px)}
.surface-mini-face--right{transform:rotateY(90deg) translateZ(14px)}
.surface-mini-face--left{transform:rotateY(-90deg) translateZ(14px)}
.surface-mini-face--top{transform:rotateX(90deg) translateZ(14px)}
.surface-mini-face--bottom{transform:rotateX(-90deg) translateZ(14px)}
[data-panel-space][data-compact="true"] .surface-grip-toggle{min-height:48px}
[data-panel-space][data-compact="true"]{overflow:visible!important}
.panel-space-resize:focus-visible{outline:3px solid #ffe3a0;background:#26526a}
@media(pointer:coarse){.panel-space-resize{width:44px;height:44px}}
`;

export function mountCenteredSurfaces(documentRoot = document, view = window) {
  const noop = () => {};
  if (!documentRoot || !view) return noop;
  const mq = typeof view.matchMedia === 'function' ? view.matchMedia(NARROW_QUERY) : null;
  const isNarrow = () => (mq ? mq.matches : (typeof view.innerWidth === 'number' ? view.innerWidth : 1024) <= 700);
  const raf = typeof view.requestAnimationFrame === 'function'
    ? view.requestAnimationFrame.bind(view)
    : (fn) => setTimeout(fn, 16);

  let active = false;
  let teardownActive = null;

  const viewport = () => ({
    w: typeof view.innerWidth === 'number' ? view.innerWidth : 1024,
    h: typeof view.innerHeight === 'number' ? view.innerHeight : 768,
  });

  function applyTransform(rec) {
    const { x, y, z } = rec.state;
    if (rec.spatialAttached || !rec.alive) return;
    rec.el.style.transform = composePanelTransform(x, y, z);
    rec.el.style.zIndex = String(rec.state.zIndex || Z_BASE);
    rec.el.style.filter = z === 0 ? '' : `brightness(${depthBrightness(z).toFixed(3)})`;
  }

  function persist(ctx){
    const data={...ctx.store};
    for(const rec of ctx.recs)if(rec.placed)data[rec.id]={
      x:Math.round(rec.state.x),y:Math.round(rec.state.y),z:Math.round(rec.state.z),
      width:rec.state.width,height:rec.state.height,compact:rec.compact,
      arrangement:rec.arrangement,zIndex:rec.state.zIndex,
    };
    ctx.store=data;writeStore(view,data);
  }
  function persistSoon(ctx){
    if(!ctx.alive||ctx.saveTimer)return;
    ctx.saveTimer=setTimeout(()=>{ctx.saveTimer=0;if(ctx.alive)persist(ctx);},250);
  }

  function dimensions(rec){
    const v=viewport();
    return rec.compact
      ? {width:Math.min(260,v.w-16),height:76}
      : {width:rec.state.width||320,height:rec.state.height||220};
  }

  function clampPosition(rec){
    const d=dimensions(rec);
    const scale=depthScale(rec.state.z);
    const v=viewport();
    const p=clampSurface(rec.state.x,rec.state.y,d.width*scale,d.height*scale,v.w,v.h);
    rec.state.x=p.x;
    rec.state.y=p.y;
  }

  function bringFront(rec,ctx){
    if(!rec?.placed||rec.spatialAttached||!rec.alive)return;
    rec.state.zIndex=++ctx.zCounter;
    rec.el.style.zIndex=String(rec.state.zIndex);
    persistSoon(ctx);
  }

  function setCompact(rec, on, ctx) {
    if (rec.spatialAttached || !rec.alive) return;
    if (!rec.compactible) return;
    if (on) {
      // Compact applies even before placement: a console that materializes
      // must be small from its very first visible frame.
      rec.el.setAttribute('data-compact', 'true');
      if(rec.el.style.height!=='auto')rec.el.style.height='auto';
    } else {
      if (!rec.placed) return; // cannot measure an unplaced panel; stay a chip
      rec.el.removeAttribute('data-compact');
      rec.el.style.width=rec.state.width+'px';rec.el.style.height=rec.state.height+'px';
    }
    rec.compact=!!on;
    if (rec.actionEl) rec.actionEl.textContent = on ? 'Open' : 'Minimize';
    if (rec.toggleBtn) rec.toggleBtn.setAttribute('aria-expanded', String(!on));
    if (!on && rec.placed) {
      // The grown panel must stay in reach.
      const r = rec.el.getBoundingClientRect();
      const v = viewport();
      const p = clampSurface(rec.state.x, rec.state.y, r.width, r.height, v.w, v.h);
      rec.state.x = p.x; rec.state.y = p.y;
      applyTransform(rec);
    }
    if (ctx) persistSoon(ctx);
  }

  function toggleCompact(rec, ctx) {
    setCompact(rec, rec.el.getAttribute('data-compact') !== 'true', ctx);
  }

  function recenter(rec, ctx) {
    if (!rec.alive || rec.spatialAttached || !rec.placed || !rec.home) return;
    const r = rec.el.getBoundingClientRect();
    const v = viewport();
    const p = clampSurface(rec.home.x, rec.home.y, r.width, r.height, v.w, v.h);
    rec.state.x = p.x; rec.state.y = p.y; rec.state.z = 0;rec.arrangement='free';
    if(rec.arrange)rec.arrange.value='free';bringFront(rec,ctx);
    applyTransform(rec);
    persistSoon(ctx);
  }

  function placePanel(rec, ctx) {
    const el = rec.el;
    if (!rec.alive || rec.spatialAttached || rec.placed || !isPanelVisible(el, view)) return false;
    const compact=el.getAttribute('data-compact')==='true',inlineHeight=el.style.height;
    if(compact){el.removeAttribute('data-compact');el.style.height='';}
    const r = el.getBoundingClientRect();
    if(compact){el.setAttribute('data-compact','true');el.style.height=inlineHeight;}
    if (!r || (r.width === 0 && r.height === 0)) return false; // not laid out yet; caller retries
    const saved = ctx.store[rec.id] || {};
    const v = viewport();
    const sx = Number(saved.x);
    const sy = Number(saved.y);
    rec.home = { x: r.left, y: r.top };
    const st = el.style;
    st.position = 'fixed'; st.left = '0px'; st.top = '0px';
    st.right = 'auto'; st.bottom = 'auto'; st.margin = '0px';
    rec.placed = true;
    const p = clampSurface(Number.isFinite(sx) ? sx : r.left, Number.isFinite(sy) ? sy : r.top, r.width, r.height, v.w, v.h);
    const size=clampSurfaceSize(saved.width ?? r.width,saved.height ?? r.height,v.w,v.h);
    rec.state = { x:p.x,y:p.y,z:clampDepth(saved.z||0),width:size.width,height:size.height,zIndex:++ctx.zCounter };
    rec.arrangement=normalizePanelArrangement(saved.arrangement);
    if(rec.arrange)rec.arrange.value=rec.arrangement;
    applyTransform(rec);
    if (rec.compactible) setCompact(rec, saved.compact!==false, null); // small by default; interaction materializes
    el.classList.add('panel-space-appearing');
    setTimeout(() => el.classList.remove('panel-space-appearing'), 260);
    persistSoon(ctx);
    return true;
  }

  function requestPlace(rec, ctx, attempt = 0) {
    if (!rec.alive || rec.spatialAttached || rec.placed || rec.placeQueued) return;
    rec.placeQueued = true;
    raf(() => {
      rec.placeQueued = false;
      if (!rec.alive || rec.spatialAttached || rec.placed || !isPanelVisible(rec.el, view)) return;
      if (placePanel(rec, ctx)) return; // placed and chipped
      // Layout was not ready (zero rect): retry with backoff instead of
      // giving up forever. Any later visibility signal also re-arms this.
      if (attempt < 10) {
        setTimeout(() => requestPlace(rec, ctx, attempt + 1), 150);
      }
    });
  }

  function reconcilePanel(rec, ctx) {
    if (rec.spatialAttached || !rec.alive) return;
    const visible = isPanelVisible(rec.el, view);
    const was = rec.wasVisible === true;
    rec.wasVisible = visible;
    if (!visible) return;
    if (!rec.placed) {
      // Visible but not yet in panel space: chip it immediately so it is
      // small from the first frame, then place it (with retries).
      if (rec.compactible) setCompact(rec, true, ctx);
      requestPlace(rec, ctx);
      return;
    }
    // Reopening preserves this window's current position, dimensions and compact state.
    if (!was) { clampPosition(rec); bringFront(rec,ctx); applyTransform(rec); }
  }

  function attachPlaneDepthDrag(rec, ctx, handle, { tapToggles }) {
    const pointers = new Map();
    const listen=(type,fn,options)=>{handle.addEventListener(type,fn,options);rec.cleanup.push(()=>handle.removeEventListener(type,fn,options));};
    let drag = null;
    let suppressClick = false;
    listen('pointerdown', (e) => {
      if (!rec.alive || rec.spatialAttached || !rec.placed) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { handle.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const avgY = [...pointers.values()].reduce((a, p) => a + p.y, 0) / pointers.size;
      drag = {
        depth: !!e.shiftKey || pointers.size > 1,
        startX: e.clientX, startY: e.clientY, startAvgY: avgY,
        ox: rec.state.x, oy: rec.state.y, oz: rec.state.z, moved: false,
      };
      handle.style.cursor = drag.depth ? 'ns-resize' : 'grabbing';
      e.preventDefault();
    });
    listen('pointermove', (e) => {
      if (!drag || !rec.alive || rec.spatialAttached || !pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
      if (drag.depth || pointers.size > 1) {
        // Depth: drag up to pull closer, down to push away. Full 3D freedom.
        const avgY = [...pointers.values()].reduce((a, p) => a + p.y, 0) / pointers.size;
        rec.state.z = clampDepth(drag.oz + (drag.startAvgY - avgY) * 2);
      } else {
        const r = rec.el.getBoundingClientRect();
        const v = viewport();
        const p = clampSurface(drag.ox + dx, drag.oy + dy, r.width, r.height, v.w, v.h);
        rec.state.x = p.x; rec.state.y = p.y;
      }
      rec.arrangement='free';
      applyTransform(rec);
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (!drag) return;
      const wasTap = !drag.moved && !drag.depth && e.type !== 'pointercancel';
      suppressClick = true;
      drag = null;
      handle.style.cursor = '';
      if (wasTap && tapToggles && !e.shiftKey) {
        suppressClick = true;
        toggleCompact(rec, ctx);
      } else {
        persistSoon(ctx);
      }
    };
    listen('pointerup', end);
    listen('pointercancel', end);
    if (tapToggles) {
      listen('click', (e) => {
        if (!rec.alive || rec.spatialAttached) return;
        if (suppressClick && e.detail !== 0) { suppressClick = false; return; }
        toggleCompact(rec, ctx); // keyboard activation
      });
      listen('dblclick', (e) => e.preventDefault());
      listen('wheel', (e) => {
        if (!rec.alive || rec.spatialAttached || !rec.placed) return;
        // Wheel over the grip travels in depth; panel content keeps scrolling.
        e.preventDefault();
        rec.state.z = clampDepth(rec.state.z - e.deltaY * 1.2);
        applyTransform(rec);
        persistSoon(ctx);
      }, { passive: false });
    }
  }

  function arrange(rec,ctx,value){
    if (!rec.alive || rec.spatialAttached || !rec.placed) return;
    const arrangement=normalizePanelArrangement(value);
    const v=viewport(),d=dimensions(rec);
    rec.arrangement=arrangement;
    if(arrangement==='left'){
      rec.state.x=PANEL_GUTTER;
      rec.state.y=Math.max(48,(v.h-d.height)/2);
    }else if(arrangement==='right'){
      rec.state.x=Math.max(PANEL_GUTTER,v.w-d.width-RIGHT_RAIL_GUTTER);
      rec.state.y=Math.max(48,(v.h-d.height)/2);
    }else if(arrangement==='top'){
      rec.state.x=Math.max(PANEL_GUTTER,(v.w-d.width)/2);
      rec.state.y=56;
    }else if(arrangement==='bottom'){
      rec.state.x=Math.max(PANEL_GUTTER,(v.w-d.width)/2);
      rec.state.y=Math.max(48,v.h-d.height-58);
    }else if(arrangement==='front'){
      rec.state.z=PANEL_DEPTH_MAX;
    }else if(arrangement==='back'){
      rec.state.z=PANEL_DEPTH_MIN;
    }
    clampPosition(rec);
    bringFront(rec,ctx);
    applyTransform(rec);
    if(rec.arrange)rec.arrange.value=arrangement;
    persistSoon(ctx);
  }

  function createMiniCube(rec){
    const cube=documentRoot.createElement('span');
    cube.className='surface-mini-cube';
    cube.setAttribute('aria-hidden','true');
    const faces=[
      ['front',rec.icon],
      ['back','⌖'],
      ['right','T'],
      ['left','Ω'],
      ['top','✦'],
      ['bottom','▦'],
    ];
    for(const [name,mark] of faces){
      const face=documentRoot.createElement('span');
      face.className='surface-mini-face surface-mini-face--'+name;
      const symbol=documentRoot.createElement('span');
      symbol.className='surface-mini-mark';
      symbol.textContent=mark;
      face.appendChild(symbol);
      cube.appendChild(face);
    }
    return cube;
  }

  function createGrip(rec,ctx){
    const grip=documentRoot.createElement('div');
    grip.className='surface-grip';

    const toggle=documentRoot.createElement('button');
    toggle.type='button';
    toggle.className='surface-grip-toggle';
    toggle.title=rec.title+' — drag to move; Shift-drag or wheel for depth';
    toggle.setAttribute('aria-label',rec.title+' — drag to move');

    const cube=createMiniCube(rec);
    const label=documentRoot.createElement('span');
    label.className='surface-grip-label';
    label.textContent=rec.title;
    toggle.append(cube,label);

    const action=documentRoot.createElement('span');
    action.className='surface-grip-action';
    action.textContent='Open';

    const center=documentRoot.createElement('button');
    center.type='button';
    center.className='surface-grip-center';
    center.textContent='Center panel';
    center.title='Return this panel to its designed position';
    center.setAttribute('aria-label','Center '+rec.title);

    const arrangeSelect=documentRoot.createElement('select');
    arrangeSelect.className='surface-grip-arrange';
    arrangeSelect.title='Arrange panel';
    arrangeSelect.setAttribute('aria-label','Arrange '+rec.title);
    for(const value of ['free','left','right','top','bottom','front','back']){
      const option=documentRoot.createElement('option');
      option.value=value;
      option.textContent=value==='free'?'Free':value.charAt(0).toUpperCase()+value.slice(1);
      arrangeSelect.appendChild(option);
    }
    arrangeSelect.value=rec.arrangement;

    const close=documentRoot.createElement('button');
    close.type='button';
    close.className='surface-grip-close';
    close.textContent='×';
    close.title='Close panel';
    close.setAttribute('aria-label','Close '+rec.title);

    grip.append(toggle,action,center,arrangeSelect,close);

    center.addEventListener('click',()=>recenter(rec,ctx));
    arrangeSelect.addEventListener('change',()=>arrange(rec,ctx,arrangeSelect.value));
    close.addEventListener('click',(event)=>{
      event.preventDefault?.();
      event.stopPropagation?.();
      if(rec.spatialAttached||!rec.alive)return;
      try{rec.hide();}catch{rec.el.hidden=true;}
      rec.wasVisible=false;
      persistSoon(ctx);
    });

    attachPlaneDepthDrag(rec,ctx,toggle,{tapToggles:true});

    rec.grip=grip;
    rec.toggleBtn=toggle;
    rec.actionEl=action;
    rec.center=center;
    rec.arrange=arrangeSelect;
    rec.close=close;
    return grip;
  }

  function addResizeHandles(rec,ctx){
    rec.resizeHandles=[];
    for(const dir of ['n','s','e','w','ne','nw','se','sw']){
      const handle=documentRoot.createElement('button');
      handle.type='button';
      handle.className='panel-space-resize';
      handle.setAttribute('data-panel-space-resize',dir);
      handle.setAttribute('data-dir',dir);
      handle.setAttribute('aria-label','Resize '+rec.title+' '+dir);
      handle.tabIndex=dir==='se'?0:-1;
      const start=(e)=>{
        if(!rec.alive||rec.spatialAttached||!rec.placed||rec.compact)return;
        if(e.pointerType==='mouse'&&e.button!==0)return;
        try{handle.setPointerCapture?.(e.pointerId);}catch{}
        rec.resize={
          pointerId:e.pointerId,dir,startX:e.clientX,startY:e.clientY,
          x:rec.state.x,y:rec.state.y,width:rec.state.width,height:rec.state.height,
        };
        ctx.activeResize=rec;
        rec.el.classList.add('panel-space-resizing');
        bringFront(rec,ctx);
        e.preventDefault?.();
        e.stopPropagation?.();
      };
      const move=(e)=>{
        const r=rec.resize;
        if(!rec.alive||rec.spatialAttached||!r||r.pointerId!==e.pointerId)return;
        const scale=depthScale(rec.state.z),dx=(e.clientX-r.startX)/scale,dy=(e.clientY-r.startY)/scale;
        let x=r.x,y=r.y,w=r.width,h=r.height;
        if(dir.includes('e'))w=r.width+dx;
        if(dir.includes('s'))h=r.height+dy;
        if(dir.includes('w')){w=r.width-dx;x=r.x+dx;}
        if(dir.includes('n')){h=r.height-dy;y=r.y+dy;}
        const size=clampSurfaceSize(w,h,viewport().w,viewport().h);
        if(dir.includes('w'))x=r.x+(r.width-size.width)*scale;
        if(dir.includes('n'))y=r.y+(r.height-size.height)*scale;
        rec.state.width=size.width;
        rec.state.height=size.height;
        rec.state.x=x;
        rec.state.y=y;
        rec.arrangement='free';
        rec.el.style.width=size.width+'px';
        rec.el.style.height=size.height+'px';
        clampPosition(rec);
        applyTransform(rec);
        e.preventDefault?.();
        e.stopPropagation?.();
      };
      const end=(e)=>{
        if(!rec.resize||rec.resize.pointerId!==e.pointerId)return;
        try{handle.releasePointerCapture?.(e.pointerId);}catch{}
        rec.resize=null;
        ctx.activeResize=null;
        rec.el.classList.remove('panel-space-resizing');
        persistSoon(ctx);
        e.stopPropagation?.();
      };
      handle.addEventListener('keydown',event=>{
        if(rec.spatialAttached||!rec.alive||rec.compact||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
        event.preventDefault();const step=event.shiftKey?40:10;
        const size=clampSurfaceSize(rec.state.width+(event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0),rec.state.height+(event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0),viewport().w,viewport().h);
        Object.assign(rec.state,size);rec.el.style.width=size.width+'px';rec.el.style.height=size.height+'px';clampPosition(rec);applyTransform(rec);persistSoon(ctx);
      });
      handle.addEventListener('pointerdown',start);
      handle.addEventListener('pointermove',move);
      handle.addEventListener('pointerup',end);
      handle.addEventListener('pointercancel',end);
      rec.resizeHandles.push(handle);
      rec.el.appendChild(handle);
    }
  }

  function attachPanelGrip(rec,ctx){
    if(rec.grip||rec.isHint||rec.spatialAttached)return;
    const grip=createGrip(rec,ctx),el=rec.el;
    const summary=el.tagName==='DETAILS'?el.querySelector('summary'):null;
    if(summary&&summary.parentNode===el)summary.after(grip);
    else if(typeof el.prepend==='function')el.prepend(grip);else el.insertBefore(grip,el.firstChild);
    addResizeHandles(rec,ctx);
  }

  function setupPanel(desc, ctx) {
    const el = desc.el;
    const isHint = el.id === 'hint';
    const spatialAttached = el.getAttribute?.('data-lens-surface-attached') === 'true';
    const rec = {
      id:desc.id,el,title:panelTitle(el),icon:el.getAttribute?.('data-panel-space-icon')||'◈',alive:true,compact:true,arrangement:'free',resizeHandles:[],cleanup:[],
      hide:()=>{const tabs=view.__TUMBO_TAB_DOCK__?.engine||view.__tabEngine;if(tabs?.isActive?.(desc.id))tabs.deactivate(desc.id);else if(typeof el.close==='function')el.close();else if(el.id==='feature-shell')el.classList.remove('open');else if(el.tagName==='DETAILS')el.open=false;else el.hidden=true;},
      state: { x:0,y:0,z:0,width:320,height:220,zIndex:Z_BASE },
      home: null, placed: false, placeQueued: false,
      wasVisible: isPanelVisible(el, view),
      originalCssText: el.style ? el.style.cssText : '',
      spatialAttached,
      isHint,
      grip: null, toggleBtn: null, actionEl: null,
      compactible: !isHint && el.id !== 'city-journey',
    };
    if (!spatialAttached && !isHint) attachPanelGrip(rec, ctx);
    else if (isHint) {
      attachPlaneDepthDrag(rec, ctx, el, { tapToggles: false });
    }
    if (spatialAttached) {
      // Reality Assembly can mount before this manager starts on a direct-link
      // load. Never re-chip or overlay a panel already parented to its object.
      el.removeAttribute('data-panel-space');
      el.removeAttribute('data-compact');
      el.classList.remove('panel-space-appearing');
    } else {
      el.setAttribute('data-panel-space', 'managed');
    }
    rec.onContentPointerDown=()=>bringFront(rec,ctx);
    el.addEventListener?.('pointerdown',rec.onContentPointerDown);
    ctx.recs.push(rec);
    ctx.byEl.set(el, rec);
    if (rec.wasVisible && !rec.spatialAttached) requestPlace(rec, ctx);
    return rec;
  }

  function activate() {
    const styleEl = documentRoot.createElement('style');
    styleEl.setAttribute('data-panel-space-style', 'true');
    styleEl.textContent = PANEL_SPACE_CSS;
    (documentRoot.head || documentRoot).appendChild(styleEl);

    const ctx = {
      recs: [], byEl: new Map(), store: readStore(view), saveTimer: 0, styleEl, zCounter:Z_BASE, alive:true,
    };
    for (const desc of collectPanelDescriptors(documentRoot)) {
      try { setupPanel(desc, ctx); } catch { /* one bad panel never breaks the field */ }
    }

    const retire=(rec)=>{
      rec.alive=false;for(const remove of rec.cleanup)remove();rec.cleanup=[];rec.el.removeEventListener?.('pointerdown',rec.onContentPointerDown);
      rec.grip?.remove?.();for(const handle of rec.resizeHandles)handle.remove?.();
      if(rec.spatialAttached)return;
      rec.el.removeAttribute('data-panel-space');rec.el.removeAttribute('data-compact');
      rec.el.classList.remove('panel-space-appearing');rec.el.style.cssText=rec.originalCssText;
    };
    const discover=()=>{
      const descriptors=collectPanelDescriptors(documentRoot),live=new Set(descriptors.map(d=>d.el));
      for(const desc of descriptors)if(!ctx.byEl.has(desc.el))try{setupPanel(desc,ctx);}catch{}
      for(const rec of [...ctx.recs])if(!live.has(rec.el)){retire(rec);ctx.byEl.delete(rec.el);ctx.recs.splice(ctx.recs.indexOf(rec),1);}
    };
    const onMutations = (mutations) => {
      if(!ctx.alive)return;
      if((mutations||[]).some(m=>m.type==='childList'||m.attributeName==='data-floating-panel'))discover();
      let reconcileAll = false;
      for (const m of mutations || []) {
        const t = m.target;
        if (!t) continue;
        if (t === documentRoot.body || t === documentRoot.documentElement) { reconcileAll = true; continue; }
        const rec = ctx.byEl.get(t);
        if (rec) { if (rec.alive && !rec.spatialAttached) reconcilePanel(rec, ctx); continue; }
        // feature-shell's .open class drives asset-launch visibility via a
        // sibling selector, so its class change reconciles the whole field.
        if (t.id === 'feature-shell') reconcileAll = true;
      }
      if (reconcileAll) for (const rec of ctx.recs) reconcilePanel(rec, ctx);
    };

    const onMaterializeRealityLensPanel = (event) => {
      const panelId = String(event?.detail?.panelId ?? '');
      const rec = ctx.recs.find((candidate) => candidate.id === panelId);
      if (!rec || !rec.alive || rec.spatialAttached) return;
      const anchorX = Number(event?.detail?.anchorX);
      const anchorY = Number(event?.detail?.anchorY);
      const hasAnchor = Number.isFinite(anchorX) && Number.isFinite(anchorY);
      const shouldAnchor = hasAnchor && (event?.detail?.forceAnchor === true || (!rec.placed && !ctx.store[rec.id]));
      const materialize = (attempt = 0) => {
        if (!rec.alive || rec.spatialAttached) return;
        if (!isPanelVisible(rec.el, view)) return;
        if (rec.placed) {
          if(rec.compactible&&rec.el.getAttribute('data-compact')==='true')setCompact(rec,false,ctx);
          if (shouldAnchor) {
            if(rec.state.z!==0){rec.state.z=0;applyTransform(rec);}
            const rect = rec.el.getBoundingClientRect();
            const point = clampSurface(anchorX + 24, anchorY - rect.height / 2, rect.width, rect.height, viewport().w, viewport().h);
            if(Math.abs(rec.state.x-point.x)>.65||Math.abs(rec.state.y-point.y)>.65){
              rec.state.x = point.x;
              rec.state.y = point.y;
              rec.home = { x: point.x, y: point.y };
              applyTransform(rec);
            }
          }
          return;
        }
        requestPlace(rec, ctx);
        if (attempt < 6) raf(() => materialize(attempt + 1));
      };
      materialize();
    };
    documentRoot.addEventListener?.('matumbo:reality-lens-materialize', onMaterializeRealityLensPanel);
    const onRealityLensAttachment = (event) => {
      const rec = ctx.recs.find((candidate) => candidate.id === String(event?.detail?.panelId ?? ''));
      if (!rec || !rec.alive) return;
      rec.spatialAttached = event?.detail?.attached === true;
      if (rec.spatialAttached) {
        for(const remove of rec.cleanup)remove();rec.cleanup=[];
        rec.grip?.remove?.();rec.grip=null;for(const handle of rec.resizeHandles)handle.remove?.();rec.resizeHandles=[];rec.resize=null;
        rec.el.removeAttribute('data-panel-space');
        rec.el.removeAttribute('data-compact');
        rec.el.classList.remove('panel-space-appearing');
      } else {
        if(!rec.placed)rec.originalCssText=rec.el.style.cssText;
        rec.el.setAttribute('data-panel-space', 'managed');
        attachPanelGrip(rec, ctx);
        if (rec.placed) applyTransform(rec);
        reconcilePanel(rec, ctx);
      }
    };
    documentRoot.addEventListener?.('matumbo:reality-lens-surface-attachment', onRealityLensAttachment);

    const MO = view.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    let observer = null;
    if (MO && documentRoot.documentElement) {
      observer = new MO(onMutations);
      observer.observe(documentRoot.documentElement, {
        subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open','class','style','data-floating-panel'],
      });
    }

    const onResize = () => {
      const v = viewport();
      for (const rec of ctx.recs) {
        if (rec.spatialAttached) continue;
        if (!rec.placed || !isPanelVisible(rec.el, view)) continue;
        const r = rec.el.getBoundingClientRect();
        const p = clampSurface(rec.state.x, rec.state.y, r.width, r.height, v.w, v.h);
        rec.state.x = p.x; rec.state.y = p.y;
        applyTransform(rec);
      }
    };
    if (typeof view.addEventListener === 'function') view.addEventListener('resize', onResize);

    return function teardown() {
      if(ctx.saveTimer)persist(ctx);
      ctx.alive=false;
      if (observer) observer.disconnect();
      documentRoot.removeEventListener?.('matumbo:reality-lens-materialize', onMaterializeRealityLensPanel);
      documentRoot.removeEventListener?.('matumbo:reality-lens-surface-attachment', onRealityLensAttachment);
      if (typeof view.removeEventListener === 'function') view.removeEventListener('resize', onResize);
      if (ctx.saveTimer) { clearTimeout(ctx.saveTimer); ctx.saveTimer = 0; }
      for(const rec of ctx.recs)retire(rec);
      if (styleEl.remove) styleEl.remove();
    };
  }

  const syncMode = () => {
    const narrow = isNarrow();
    if (narrow && active) {
      if (teardownActive) teardownActive();
      teardownActive = null; active = false;
    } else if (!narrow && !active) {
      teardownActive = activate();
      active = true;
    }
  };

  if (typeof view.addEventListener === 'function') view.addEventListener('resize', syncMode);
  if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', syncMode);
  syncMode();

  return function destroy() {
    if (typeof view.removeEventListener === 'function') view.removeEventListener('resize', syncMode);
    if (mq && typeof mq.removeEventListener === 'function') mq.removeEventListener('change', syncMode);
    if (teardownActive) teardownActive();
    teardownActive = null; active = false;
  };
}
