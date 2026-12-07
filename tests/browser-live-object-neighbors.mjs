// Real app and local Music authority; all user actions use native browser input.
// Diagnostic globals are read-only except this harness's own evidence/reference bag.
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {mkdir, readdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require = createRequire(process.env.MATUMBO_NODE_DEPENDENCIES ?? new URL('../package.json', import.meta.url));
const {chromium} = require('playwright');
const {expect} = require('playwright/test');
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const mode = process.env.MATUMBO_NEIGHBOR_BROWSER_DEVICE;
const modes = {
  mouse: {viewport: {width: 1365, height: 900}, isMobile: false, hasTouch: false, reducedMotion: 'no-preference'},
  keyboard: {viewport: {width: 1365, height: 900}, isMobile: false, hasTouch: false, reducedMotion: 'no-preference'},
  'touch-reduced-motion': {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, reducedMotion: 'reduce'},
};
assert.ok(Object.hasOwn(modes, mode), 'Set MATUMBO_NEIGHBOR_BROWSER_DEVICE to mouse, keyboard, or touch-reduced-motion');
const evidenceDirectory = process.env.MATUMBO_NEIGHBOR_BROWSER_EVIDENCE;
assert.ok(evidenceDirectory, 'A fresh evidence directory is required');
await mkdir(evidenceDirectory, {recursive: true});
assert.deepEqual(await readdir(evidenceDirectory), [], 'Refuse mixed or overwritten browser evidence');
const source = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: projectRoot, encoding: 'utf8'}).trim(),
  tree: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {cwd: projectRoot, encoding: 'utf8'}).trim(),
};
const checks = [];
const actions = [];
const errors = [];
const screenshots = [];
const evidenceErrors = [];
let stage = 'bootstrap';
let browser;
let context;
let page;
let cdp;
let fixture;
let replies;
let fixtureErrors = '';
let browserVersion = null;
let reachability = null;
let unreachableControl = null;
let status = 'FAIL';
let failure = null;
let screenshotIndex = 0;
const device = modes[mode];
const scrub = value => String(value).replace(/music-ticket=[^\s"'<>]+/g, 'music-ticket=[redacted]');
const now = () => performance.now();
const evidenceStarted = now();
const evidenceJournal = resolve(evidenceDirectory, 'progress.jsonl');
function recordEvidence(event) {
  // Persist already-observed results before a later browser call can stall.
  appendFileSync(evidenceJournal, JSON.stringify({elapsedMilliseconds:Math.round(now()-evidenceStarted),stage,...event}) + '\n');
}
function recordAction(action) { actions.push(action); recordEvidence({kind:'action',...action}); }
recordEvidence({kind:'started',device:mode,source});

async function bounded(promise, label, milliseconds = 20000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' timed out')), milliseconds);
    })]);
  } finally {clearTimeout(timer);}
}
async function nextReply() {
  const result = await bounded(replies.next(), 'Native Music fixture reply');
  assert.equal(result.done, false, 'Music fixture exited: ' + scrub(fixtureErrors));
  return JSON.parse(result.value);
}
async function fixtureCommand(operation) {
  fixture.stdin.write(JSON.stringify({operation}) + '\n');
  return nextReply();
}
function begin(name) {
  stage = name;
  console.error('[Live neighbors] ' + mode + ': ' + name);
  recordEvidence({kind:'stage',name});
}
function pass(name, details = {}) {
  const check={name,status:'PASS',...details};
  checks.push(check);recordEvidence({kind:'check',...check});
}
async function paint() {
  await bounded(page.evaluate(() => new Promise(resolvePaint => requestAnimationFrame(() => requestAnimationFrame(resolvePaint)))), 'Two browser animation frames', 8000);
}
async function assertWorldAlignment() {
  const alignment = await page.evaluate(() => {
    const world = document.getElementById('reality-assembly');
    if (!world || world.hidden) return null;
    const host = world.querySelector('.assembly-css3d-host');
    const frame = world.getBoundingClientRect(), surface = host.getBoundingClientRect();
    return {scrollLeft:world.scrollLeft,scrollTop:world.scrollTop,
      offsetX:surface.left-frame.left,offsetY:surface.top-frame.top};
  });
  assert.ok(!alignment || Object.values(alignment).every(value => Math.abs(value)<1),
    'Native input scrolled the world away from its canvas: ' + JSON.stringify(alignment));
}
async function snapshot() {
  return page.evaluate(() => {
    const assembly = window.__TUMBO_REALITY_ASSEMBLY__;
    const state = assembly.getSnapshot();
    const chess = window.__TUMBO_CHESS_ARENA__.getSnapshot();
    const music = window.__TUMBO_MUSIC_SURFACE__.getSnapshot();
    const describe = id => {
      const panel = document.getElementById(id);
      return {connected: Boolean(panel?.isConnected), hidden: panel?.hidden,
        attached: panel?.dataset.lensSurfaceAttached === 'true', parentClass: panel?.parentElement?.className,
        rect: panel?.getBoundingClientRect().toJSON()};
    };
    const geometry = id => {
      const object = state.objects.find(item => item.id === id);
      return object ? {id, position: object.position, shape: object.shape, size: object.size, locked: object.locked} : null;
    };
    return {
      selectedId: state.selectedId, active: state.active, liveSurfaces: state.liveSurfaces,
      focusIsolated: state.spatial?.focusIsolated, camera: state.camera,
      chess: {panel: describe('chess-console'), geometry: geometry('chess'), fen: chess.state.fen,
        mode: chess.mode, difficulty: chess.difficulty, resigned: chess.resigned,
        dimension: chess.dimension, sanLog: chess.sanLog,
        disclosureOpen: document.querySelector('#chess-console .chess-arena-moves')?.open},
      music: {panel: describe('youtube-player-console'), geometry: geometry('youtube'),
        open: music.open, attached: music.attached, identity: music.identity,
        queue: music.music.queue, favorites: music.music.favorites, interiorPath: music.interiorPath},
    };
  });
}
async function assertIdentity() {
  const continuity = await page.evaluate(() => {
    const before = window.__NEIGHBOR_REFERENCES__;
    const assembly = window.__TUMBO_REALITY_ASSEMBLY__;
    return {
      renderer: before.renderer === window.__TUMBO_WORLD_RENDERER__,
      camera: before.camera === window.__TUMBO_WORLD_CAMERA__,
      controls: before.controls === window.__TUMBO_WORLD_CONTROLS__,
      assembly: before.assembly === assembly,
      chessOwner: before.chessOwner === window.__TUMBO_CHESS_ARENA__,
      musicOwner: before.musicOwner === window.__TUMBO_MUSIC_SURFACE__,
      chessPanel: before.chessPanel === document.getElementById('chess-console'),
      musicPanel: before.musicPanel === document.getElementById('youtube-player-console'),
      chessRoot: before.chessRoot === assembly.getFeatureObject('chess').root,
      musicRoot: before.musicRoot === assembly.getFeatureObject('youtube').root,
      noDuplicateChess: document.querySelectorAll('#chess-console').length === 1,
      noDuplicateMusic: document.querySelectorAll('#youtube-player-console').length === 1,
    };
  });
  assert.ok(Object.values(continuity).every(Boolean), 'Owner/DOM/world identity changed: ' + JSON.stringify(continuity));
  return continuity;
}
async function expectSurface(featureId, panelId, present = true) {
  await expect.poll(async () => page.evaluate(({featureId, panelId}) => {
    const state = window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot();
    const entries = state.liveSurfaces;
    if (!Array.isArray(entries)) throw new Error('Expected read-only liveSurfaces diagnostic array');
    const matches = entries.filter(entry => entry.featureId === featureId && entry.panelId === panelId);
    const panel = document.getElementById(panelId);
    return {count: matches.length, attached: panel?.dataset.lensSurfaceAttached === 'true', hidden: panel?.hidden};
  }, {featureId, panelId}), {timeout: 15000}).toEqual(
    present ? {count: 1, attached: true, hidden: false} : {count: 0, attached: false, hidden: true},
  );
}
async function hit(locator, {requireFocus = false} = {}) {
  return locator.evaluateAll((elements,requireFocus) => {
    if (elements.length !== 1) return null;
    const [element] = elements;
    if (requireFocus && (document.activeElement !== element || element.matches(':disabled') || element.closest('[inert]'))) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!element.isConnected || rect.width < 4 || rect.height < 4 || style.visibility !== 'visible'
        || style.display === 'none' || element.closest('[hidden]')) return null;
    for (const yFraction of [.5, .25, .75]) for (const xFraction of [.5, .25, .75]) {
      const x = rect.left + rect.width * xFraction, y = rect.top + rect.height * yFraction;
      if (x < 1 || y < 1 || x >= innerWidth - 1 || y >= innerHeight - 1) continue;
      const actual = document.elementFromPoint(x, y);
      if (actual === element || element.contains(actual)) {
        return {x, y, width: rect.width, height: rect.height, rect: rect.toJSON()};
      }
    }
    return null;
  },requireFocus);
}
let tabRouteSequence = 0;
async function tabsTo(locator) {
  const deadline = now() + 90000, token = ++tabRouteSequence, visited = new Set();
  let key = null, forcedKey = null, reversed = false, routeScans = 0, presses = 0, shiftHeld = false;
  let observationMilliseconds = 0, keyMilliseconds = 0;
  try {
    while (presses < 180 && now() < deadline) {
      const observedAt = now();
      const route = await locator.evaluate((element,{token,forcedKey}) => {
        const active = document.activeElement;
        if (active === element) return {reached:true};
        const identify = current => {
          const parts=[];
          for(let node=current;node&&parts.length<8;node=node.parentElement){
            parts.push(node.id||node.tagName+':'+[...node.parentElement?.children??[]].indexOf(node));
            if(node.id)break;
          }
          return parts.join('/');
        };
        const world=document.getElementById('reality-assembly');
        const view=document.getElementById('assembly-view-controls');
        const inspector=world?.querySelector('.assembly-inspector');
        const signature=JSON.stringify([
          world?.hidden,world?.className,document.body.className,innerWidth,innerHeight,
          world?.querySelector('[data-object-id]')?.textContent,
          view?.hidden,world?.querySelector('.assembly-orbit-options')?.open,
          inspector?.hidden,world?.querySelector('.assembly-inspector-body')?.hidden,
          document.getElementById('chess-console')?.hidden,
          document.querySelector('#chess-console .chess-arena-moves')?.open,
          document.getElementById('youtube-player-console')?.hidden,
        ]);
        // This harness-owned bag stores observed DOM references only. It
        // never assigns focus, input values, camera state or application state.
        let cache=window.__NEIGHBOR_TAB_ROUTE__;
        const matchedRoute=cache?.token===token&&cache.target===element;
        const mismatch=Boolean(matchedRoute&&cache.expected&&cache.expected!==active);
        const stalled=Boolean(matchedRoute&&cache.start===active);
        const rescan=!matchedRoute||cache.signature!==signature||mismatch
          ||!cache.candidates.includes(active)||cache.candidates.some(node=>!node.isConnected);
        if(rescan){
          const candidates=[...document.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"],iframe')]
            .filter(node=>{
              if(node.tabIndex<0||node.matches(':disabled')||node.closest('[inert]')||!node.getClientRects().length)return false;
              if(getComputedStyle(node).visibility!=='visible')return false;
              const closed=node.closest('details:not([open])');
              return !closed||closed.querySelector(':scope > summary')?.contains(node);
            }).map((node,index)=>({node,index,order:node.tabIndex>0?node.tabIndex:Infinity}))
            .sort((a,b)=>a.order-b.order||a.index-b.index).map(item=>item.node);
          const from=candidates.indexOf(active),to=candidates.indexOf(element),length=candidates.length;
          const owner=node=>node?.closest('#assembly-view-controls,#chess-console,#youtube-player-console,.assembly-inspector,.assembly-header,.assembly-directory');
          const local=Boolean(owner(active)&&owner(active)===owner(element));
          const reverse=from>=0&&to>=0&&(local?to<from:(from-to+length)%length<(to-from+length)%length);
          cache={token,target:element,signature,candidates,key:reverse?'Shift+Tab':'Tab',local,expected:null};
          window.__NEIGHBOR_TAB_ROUTE__=cache;
        }
        if(forcedKey)cache.key=forcedKey;
        const {candidates}=cache,from=candidates.indexOf(active),to=candidates.indexOf(element),length=candidates.length;
        const step=cache.key==='Shift+Tab'?-1:1;
        const distance=from>=0&&to>=0?(step>0?to-from+length:from-to+length)%length:null;
        const owner=active?.closest('#chess-console,#youtube-player-console');
        const sensitive=node=>Boolean(node?.shadowRoot||node?.matches('iframe,input[type="radio"],[contenteditable="true"]')
          ||node?.closest('[data-quick-search],.assembly-directory'));
        let batch=1;
        // Native keys remain sequential. Group observations only through a
        // known same-owner corridor, away from its final four positions.
        // Owner boundaries, unknown focus and focus-sensitive controls use
        // single steps. A different actual endpoint invalidates the estimate.
        if(!mismatch&&owner&&from>=0&&distance>4&&!sensitive(active)){
          for(let offset=1;offset<=Math.min(4,distance-4);offset++){
            const next=candidates[(from+step*offset+length)%length];
            if(next.closest('#chess-console,#youtube-player-console')!==owner||sensitive(next))break;
            batch=offset;
          }
        }
        cache.start=active;
        cache.expected=from>=0?candidates[(from+step*batch+length)%length]:null;
        return {reached:false,key:cache.key,identity:identify(active),target:element.id||element.getAttribute('aria-label')||element.tagName,
          signature,rescan,mismatch,stalled,local:cache.local,candidateCount:length,distance,batch,expected:identify(cache.expected)};
      },{token,forcedKey});
      const observeMs=Math.round(now()-observedAt);observationMilliseconds+=observeMs;
      if(route.reached){
        if(presses)recordAction({kind:'native-tab-route',key,presses,reversed,routeScans,observationMilliseconds,keyMilliseconds});
        return presses;
      }
      const attemptedKey=key;key=route.key;
      if(route.rescan)routeScans++;
      // A no-progress mismatch must not erase the existing one-time native
      // reversal before repeat detection. Changed endpoints still replan.
      if(route.stalled&&presses&&!reversed){
        forcedKey=(attemptedKey??key)==='Tab'?'Shift+Tab':'Tab';reversed=true;visited.clear();
        recordEvidence({kind:'tab-route-reversal',presses,routeScans,fromKey:attemptedKey,toKey:forcedKey,active:route.identity});
        continue;
      }
      if(route.rescan){
        visited.clear();
        recordEvidence({kind:'tab-route-plan',presses,key,routeScans,candidates:route.candidateCount,
          local:route.local,active:route.identity,target:route.target,mismatch:route.mismatch,distance:route.distance});
      }
      if(visited.has(route.identity)&&!reversed){
        forcedKey=key==='Tab'?'Shift+Tab':'Tab';reversed=true;visited.clear();
        continue;
      }
      visited.add(route.identity);
      const keysAt=now(),before=presses,reverse=key==='Shift+Tab';
      // Holding native Shift across a reverse walk avoids repeated modifier
      // dispatches. Release it on direction change and on every exit path.
      if(shiftHeld&&!reverse){await page.keyboard.up('Shift');shiftHeld=false;}
      if(reverse&&!shiftHeld){shiftHeld=true;await page.keyboard.down('Shift');}
      for(let offset=0;offset<route.batch&&presses<180&&now()<deadline;offset++){
        await page.keyboard.press('Tab');presses++;
      }
      const keysMs=Math.round(now()-keysAt);keyMilliseconds+=keysMs;
      recordEvidence({kind:'native-tab-batch',presses,key,count:presses-before,planned:route.batch,
        from:route.identity,expected:route.expected,observeMilliseconds:observeMs,keyMilliseconds:keysMs});
    }
    unreachableControl=await controlDiagnostic(locator);
    throw new Error('Bounded native Tab traversal did not reach '+await locator.getAttribute('aria-label'));
  } finally {
    if(shiftHeld)await page.keyboard.up('Shift');
  }
}
async function controlDiagnostic(locator) {
  return locator.evaluate(element => {
    const describe = node => node ? {tag:node.tagName,id:node.id,class:node.className,
      label:node.getAttribute('aria-label'),text:node.textContent?.slice(0,100)} : null;
    const rect = element.getBoundingClientRect();
    const ancestors = [];
    for (let node=element;node&&ancestors.length<8;node=node.parentElement) {
      const style=getComputedStyle(node);
      ancestors.push({...describe(node),hidden:node.hidden,display:style.display,visibility:style.visibility,
        overflowY:style.overflowY,scrollTop:node.scrollTop,clientHeight:node.clientHeight,scrollHeight:node.scrollHeight});
    }
    return {target:describe(element),rect:rect.toJSON(),active:describe(document.activeElement),ancestors,
      centerHit:describe(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2))};
  });
}
async function controlScrollDirection(locator) {
  return locator.evaluate(element => {
    const panel = element.closest('#chess-console,#youtube-player-console,.assembly-inspector,#assembly-view-controls');
    if (!panel) return null;
    let top = 0, current = element;
    while (current && current !== panel) {top += current.offsetTop; current = current.offsetParent;}
    if (current !== panel) return null;
    const bottom = top + element.offsetHeight;
    const localCenterDelta = top + element.offsetHeight / 2 - (panel.scrollTop + panel.clientHeight / 2);
    return {panelId: panel.id, inspector: panel.classList.contains('assembly-inspector'),localCenterDelta,
      direction: top < panel.scrollTop ? -1 : bottom > panel.scrollTop + panel.clientHeight ? 1 : 0};
  });
}
async function nativeControlHit(locator) {
  let point = await hit(locator);
  if (point || mode === 'keyboard') return point;
  // Scroll only through real input on the current skin. An off-camera object
  // still needs the user-facing viewpoint controls below.
  for (let attempt = 0; attempt < 8 && !point; attempt++) {
    const scroll = await controlScrollDirection(locator);
    if (!scroll?.direction) break;
    const panel = scroll.inspector ? page.locator('.assembly-inspector') : page.locator('#' + scroll.panelId);
    if (!await scrollSkin(panel, scroll.direction, scroll.localCenterDelta)) break;
    point = await hit(locator);
  }
  return point;
}
async function stableControlHit(locator, label) {
  // The native scroll probe already observed a hit point. Reuse that first
  // sample; the second still follows two real animation frames below.
  let previous = await nativeControlHit(locator);
  const deadline = now() + 10000;
  while (now() < deadline) {
    await paint();
    const point = await hit(locator);
    if (point && previous && Math.abs(point.x - previous.x) < 4
        && Math.abs(point.y - previous.y) < 4) return point;
    previous = point;
  }
  unreachableControl = await controlDiagnostic(locator);
  throw new Error('Control did not become stably hit-testable: ' + label);
}
async function activate(locator, label) {
  const started = now();
  if (mode === 'keyboard') await tabsTo(locator);
  // Enter uses the focused owner, not screen coordinates. Observe focus and
  // an actual visible hit together; pointer/touch still require two stable
  // spatial samples before their coordinate-based activation.
  const point = mode === 'keyboard' ? await hit(locator,{requireFocus:true}) : await stableControlHit(locator, label);
  assert.ok(point, 'Control is not natively hit-testable: ' + label);
  if (mode === 'keyboard') await page.keyboard.press('Enter');
  else if (device.hasTouch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  recordAction({kind: 'activate', label, input: mode, milliseconds: Math.round(now() - started),
    target: {width: point.width, height: point.height}});
  await paint();
  await assertWorldAlignment();
}
async function typeInto(locator, value, label) {
  if (mode === 'keyboard') await tabsTo(locator);
  else {
    const point = await stableControlHit(locator, label);
    assert.ok(point, 'Text input is not reachable: ' + label);
    if (device.hasTouch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  }
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(value);
  await expect(locator).toHaveValue(value);
  await assertWorldAlignment();
  recordAction({kind: 'type', label, input: mode, characters: value.length});
}
async function selectFeature(featureId, query, name) {
  const assembly = page.locator('#reality-assembly');
  const directory = assembly.locator('[data-directory-toggle]');
  const quickSearch = assembly.locator('[data-quick-search]');
  if (mode === 'keyboard' && await quickSearch.isVisible()) {
    // The desktop search is already visible. Native form submission avoids
    // walking toward a hidden catalog field before opening its directory.
    await typeInto(quickSearch,query,'Find an object through desktop search');
    await activate(quickSearch,'Locate '+name);
  } else {
    if (await directory.getAttribute('aria-expanded') !== 'true') {
      if (await directory.isVisible()) await activate(directory, 'Find an object');
      else if (mode === 'keyboard') await tabsTo(assembly.locator('[data-search]'));
      else await activate(quickSearch, 'Find an object through desktop search');
    }
    await typeInto(assembly.locator('[data-search]'), query, 'Object directory search');
    await activate(assembly.getByRole('button', {name: 'Select ' + name, exact: true}), 'Select ' + name);
  }
  await page.waitForFunction(id => window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().selectedId === id, featureId);
  if(mode==='keyboard'&&['chess','youtube'].includes(featureId)){
    await expect.poll(()=>page.evaluate(id=>{
      const surface=window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().liveSurfaces.find(item=>item.featureId===id);
      return Boolean(surface&&document.getElementById(surface.panelId)?.contains(document.activeElement));
    },featureId)).toBe(true);
    recordEvidence({kind:'keyboard-entry-focus',featureId,insideExactOwner:true});
  }
}
async function screenshot(label) {
  const name = String(++screenshotIndex).padStart(2, '0') + '-' + label + '.png';
  await page.screenshot({path: resolve(evidenceDirectory, name), timeout: 30000,
    mask: [page.locator('[data-studio-note]'), page.locator('[data-music-invitation]')]});
  screenshots.push(name);
}
async function scrollSkin(panel, direction = 1, localCenterDelta = null) {
  const beforeScroll = await panel.evaluate(element => element.scrollTop);
  let requestedWheelDelta = null;
  const point = await panel.evaluate((element, direction) => {
    const rect = element.getBoundingClientRect();
    // Avoid the chess canvas, embedded player, text fields, and their own
    // wheel handlers. A real user can scroll the reading skin at its edge.
    for (const yFraction of direction > 0 ? [.7,.5,.3] : [.3,.5,.7]) {
      for (const xFraction of [.04,.96,.1,.9,.2,.8]) {
        const x = rect.left + rect.width * xFraction, y = rect.top + rect.height * yFraction;
        if (x < 2 || y < 2 || x >= innerWidth - 2 || y >= innerHeight - 2) continue;
        const actual = document.elementFromPoint(x,y);
        if (actual && (actual === element || element.contains(actual))
            && !actual.closest('canvas,iframe,input,textarea,select,[role="slider"],.assembly-orbit-dial,[contenteditable="true"]')) {
          return {x,y};
        }
      }
    }
    return null;
  }, direction);
  if (!point) return false;
  if (mode === 'keyboard') return false; // Tab focus performs native control scrolling.
  if (device.hasTouch) {
    const bounds = await panel.boundingBox();
    const upper = Math.max(8, bounds.y + 12), lower = Math.min(device.viewport.height - 8, bounds.y + bounds.height - 12);
    if (lower - upper < 60) return false;
    const x = point.x, start = point.y;
    const end = direction > 0 ? Math.max(upper, start - 240) : Math.min(lower, start + 240);
    if (Math.abs(end - start) < 35) return false;
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: start, id: 1, radiusX: 4, radiusY: 4, force: 1}]});
    try {
      for (let step = 1; step <= 8; step++) {
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: start + (end - start) * step / 8, id: 1, radiusX: 4, radiusY: 4, force: 1}]});
      }
    } finally {await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});}
  } else {
    // Wheel delta and scrollTop use local CSS pixels. Near the control,
    // shorten the last wheel step instead of overshooting it by 420px.
    requestedWheelDelta = Number.isFinite(localCenterDelta)
      ? Math.max(-420,Math.min(420,localCenterDelta)) : direction * 420;
    if (Math.abs(requestedWheelDelta) < .5) return false;
    direction = Math.sign(requestedWheelDelta);
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, requestedWheelDelta);
  }
  await paint();
  const afterScroll = await panel.evaluate(element => element.scrollTop);
  const delta = afterScroll - beforeScroll;
  recordAction({kind:'scroll-skin',panel:await panel.getAttribute('id'),input:mode,
    direction,localCenterDelta,requestedWheelDelta,beforeScroll,afterScroll,delta,progressed:direction*delta>.25});
  // A gesture intercepted by another control, or a panel already at its
  // boundary, must not trigger eight identical retries at every angle.
  return direction * delta > .25;
}

// Explore through the existing camera controls. This does not alter the scene
// through a diagnostic API or require a new test-only layout.
async function revealControl(targets, panel, requiredSelection, label) {
  const deadline = now() + 180000;
  const attempts = [];
  reachability = {label,attempts};
  const checkBudget = () => assert.ok(now()<deadline,
    'NATIVE_NEIGHBOR_UNREACHABLE: ' + label + ' exceeded its three-minute native navigation budget');
  const viewToggle = page.locator('#reality-assembly [data-view-controls-toggle]');
  async function hideView() {
    checkBudget();
    if (mode === 'keyboard') {
      // Music owns Escape while focus is inside its skin. Send the existing
      // toolbar dismissal only when camera chrome owns keyboard focus.
      const ownsFocus = await viewToggle.evaluate(toggle => toggle === document.activeElement
        || document.getElementById('assembly-view-controls').contains(document.activeElement));
      assert.equal(ownsFocus,true,'View controls must own focus before their Escape dismissal');
      const started = now();
      await page.keyboard.press('Escape');
      recordAction({kind:'key',label:'Hide viewpoint toolbar',input:mode,key:'Escape',
        milliseconds:Math.round(now()-started)});
      await paint();
      await assertWorldAlignment();
    } else await activate(viewToggle,'Hide viewpoint toolbar');
    await expect(viewToggle).toHaveAttribute('aria-expanded','false');
    await expect(page.locator('#assembly-view-controls')).toBeHidden();
    const current = await page.evaluate(() => {
      const {selectedId,active}=window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot();
      return {selectedId,active};
    });
    assert.deepEqual(current,{selectedId:requiredSelection,active:true},'Closing View changed object selection or left the assembly');
  }
  async function findTarget() {
    // Prefer any already-reachable control before scrolling or moving focus
    // to an earlier candidate. Resign can be visible while Moves is clipped.
    for (const target of targets) {
      checkBudget();
      const point = await hit(target.locator);
      if (point) return {...target,point};
    }
    for (const target of targets) {
      checkBudget();
      let point = await nativeControlHit(target.locator);
      if (!point && mode === 'keyboard' && await hit(panel) && await target.locator.isVisible()) {
        await tabsTo(target.locator);
        point = await hit(target.locator);
      }
      if (point) return {...target, point};
    }
    return null;
  }
  const direct = await findTarget();
  if (direct) return direct;
  const summary = page.locator('.assembly-orbit-options > summary');
  const options = page.locator('.assembly-orbit-options');
  if (await viewToggle.getAttribute('aria-expanded') !== 'true') await activate(viewToggle, 'Show viewpoint toolbar');
  if (!await options.evaluate(element => element.open)) await activate(summary, 'Viewpoint controls');
  const farther = options.getByRole('button', {name: 'Travel farther', exact: true});
  const turn = options.getByRole('button', {name: 'Turn viewpoint right', exact: true});
  // Leave the close reading distance using the same controls a person uses
  // before looking around for a neighbor. No camera state is assigned.
  for (let step = 0; step < 6; step++) {
    checkBudget();
    await activate(farther, 'Travel farther to see neighboring objects');
  }
  for (let ring = 0; ring < 4; ring++) {
    if (ring > 0) {
      if (await viewToggle.getAttribute('aria-expanded') !== 'true') await activate(viewToggle, 'Show viewpoint toolbar');
      await activate(farther, 'Travel farther');
      await activate(farther, 'Travel farther');
    }
    for (let turnIndex = 0; turnIndex < 24; turnIndex++) {
      checkBudget();
      const selectedId = await page.evaluate(() => window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().selectedId);
      assert.equal(selectedId, requiredSelection, 'Camera input changed selected object');
      // A visible neighbor can sit behind the open View sheet. Close the
      // sheet with its native trigger before trying the object's own control.
      if (await hit(panel) && await viewToggle.getAttribute('aria-expanded') === 'true') {
        await hideView();
      }
      const found = await findTarget();
      if (found) {
        reachability = {label, attempts, target: found.name, point: found.point};
        return found;
      }
      attempts.push({ring, turn: turnIndex, selectedId});
      if (await viewToggle.getAttribute('aria-expanded') !== 'true') await activate(viewToggle, 'Show viewpoint toolbar');
      await activate(turn, 'Turn viewpoint right');
    }
  }
  reachability = {label, attempts, snapshot: await snapshot()};
  throw new Error('NATIVE_NEIGHBOR_UNREACHABLE: ' + label + ' after bounded real viewpoint controls');
}

try {
  fixture = spawn(process.env.MATUMBO_PYTHON ?? 'python3', ['tests/music-browser-server.py'], {
    cwd: projectRoot, stdio: ['pipe', 'pipe', 'pipe'],
    env: {...process.env, YOUTUBE_API_KEY: '', OPENAI_API_KEY: ''},
  });
  fixture.stderr.on('data', data => {fixtureErrors = (fixtureErrors + data.toString()).slice(-65536);});
  fixture.on('error', error => {fixtureErrors += error.message;});
  replies = createInterface({input: fixture.stdout})[Symbol.asyncIterator]();
  const {base} = await nextReply();
  assert.equal(new URL(base).hostname, '127.0.0.1');
  browser = await chromium.launch({headless: true, chromiumSandbox: true,
    executablePath: process.env.MATUMBO_CHROMIUM_EXECUTABLE ?? '/opt/google/chrome/chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  browserVersion = browser.version();
  context = await browser.newContext(device);
  context.setDefaultTimeout(15000);
  page = await context.newPage();
  if (device.hasTouch) cdp = await context.newCDPSession(page);
  page.on('pageerror', error => errors.push(scrub(error.message)));
  await page.route('https://**', route => route.abort());
  await page.addInitScript(() => {
    window.__NEIGHBOR_INPUT_EVIDENCE__ = [];
    for (const kind of ['pointerdown', 'pointerup', 'click', 'keydown', 'touchstart', 'touchend']) {
      document.addEventListener(kind, event => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        const panel = target?.closest('#chess-console,#youtube-player-console');
        const control = target?.closest('button,summary,input,select,[role="slider"]');
        const log = window.__NEIGHBOR_INPUT_EVIDENCE__;
        log.push({kind, trusted: event.isTrusted, pointerType: event.pointerType ?? null,
          key: event.key ?? null, shiftKey: event.shiftKey ?? false, panelId: panel?.id ?? null,
          control: control?.getAttribute('aria-label') ?? control?.textContent?.slice(0,80) ?? null,
          selectedId: window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot().selectedId ?? null});
        if (log.length > 4000) log.shift();
      }, true);
    }
  });
  const ticket = await fixtureCommand('ticket');
  begin('authenticated Music bootstrap');
  await page.goto(ticket.url, {waitUntil: 'domcontentloaded', timeout: 60000});
  await page.waitForFunction(() => window.__TUMBO_MUSIC_SURFACE__ && window.__TUMBO_CHESS_ARENA__ && window.__TUMBO_REALITY_ASSEMBLY__, null, {timeout: 60000});
  const musicPanel = page.locator('#youtube-player-console');
  const chessPanel = page.locator('#chess-console');
  await expect(musicPanel.getByText('Owner connected · local service', {exact: true})).toBeVisible({timeout: 60000});
  assert.equal(new URL(page.url()).hash, '', 'Owner ticket fragment was not removed');
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), device.reducedMotion === 'reduce');
  const cookie = (await context.cookies()).find(item => item.name === 'matumbo_music_session');
  assert.ok(cookie?.httpOnly && cookie.sameSite === 'Strict');
  await expectSurface('youtube', 'youtube-player-console');
  pass('authenticated Music bootstrap and device preference');
  await page.evaluate(() => {
    const assembly = window.__TUMBO_REALITY_ASSEMBLY__;
    window.__NEIGHBOR_REFERENCES__ = {assembly, renderer: window.__TUMBO_WORLD_RENDERER__,
      camera: window.__TUMBO_WORLD_CAMERA__, controls: window.__TUMBO_WORLD_CONTROLS__,
      chessOwner: window.__TUMBO_CHESS_ARENA__, musicOwner: window.__TUMBO_MUSIC_SURFACE__,
      chessPanel: document.getElementById('chess-console'), musicPanel: document.getElementById('youtube-player-console'),
      chessRoot: assembly.getFeatureObject('chess').root, musicRoot: assembly.getFeatureObject('youtube').root};
  });
  await activate(musicPanel.locator('[data-music-view="queue"]'), 'Music Queue');
  await typeInto(musicPanel.getByLabel('Search music or paste a provider link', {exact: true}),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Local provider reference');
  await activate(musicPanel.getByRole('button', {name: 'Find / Add', exact: true}), 'Add local provider reference');
  await expect(musicPanel.getByRole('heading', {name: 'Queue · 1', exact: true})).toBeVisible();
  const musicBefore = (await snapshot()).music;
  pass('Music local queue prepared without playback');
  // Prepare unsaved local text before leaving Music; never refill it on return.
  await activate(musicPanel.locator('[data-music-view="playlists"]'), 'Music Playlists');
  await typeInto(musicPanel.getByLabel('Playlist name', {exact: true}), 'Neighbor continuity draft', 'Music playlist draft');

  begin('open Chess through the actual directory');
  await selectFeature('chess', 'chess', 'Scacci');
  await expectSurface('chess', 'chess-console');
  await expectSurface('youtube', 'youtube-player-console');
  await assertIdentity();
  pass('open unlocked Music remains attached while Chess opens');
  const moves = chessPanel.locator('.chess-arena-moves > summary');
  const firstMoves = await revealControl([{name: 'Chess moves disclosure', locator: moves}], chessPanel, 'chess', 'selected Chess disclosure');
  await activate(firstMoves.locator, firstMoves.name);
  await expect(chessPanel.locator('.chess-arena-moves')).toHaveAttribute('open', '');
  begin('lock Chess with the selected-object inspector');
  await activate(page.locator('#reality-assembly [data-clean]'), 'Open selected object inspector');
  await activate(page.locator('#reality-assembly [data-lock-toggle]'), 'Lock Chess');
  await expect.poll(async () => (await snapshot()).chess.geometry.locked).toBe(true);
  await activate(page.locator('#reality-assembly [data-clean]'), 'Close selected object inspector');
  const chessBefore = (await snapshot()).chess;
  pass('Chess disclosure and geometry lock use actual controls');

  begin('open Music while locked Chess stays live');
  // Observe the existing access revalidation, without logging a session body,
  // ticket, cookie or protected projection. Arm before native re-entry.
  const refreshObservation = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === new URL(page.url()).origin
      && url.pathname === '/api/music/spaces/session' && response.request().method() === 'GET';
  }, {timeout:90000}).then(response => ({method:'GET',path:new URL(response.url()).pathname,status:response.status()}))
    .catch(error => ({error:scrub(error.message)}));
  await selectFeature('youtube', 'youtube', 'YouTube');
  const refreshResponse = await refreshObservation;
  assert.deepEqual(refreshResponse,{method:'GET',path:'/api/music/spaces/session',status:200},
    'Explicit Music re-entry must refresh current owner access');
  await page.waitForFunction(() => {
    const diagnostic = window.__TUMBO_MUSIC_SURFACE__.getSnapshot().interior;
    return diagnostic.status === 'ready' && diagnostic.role === 'owner';
  });
  await expect(musicPanel.getByLabel('Playlist name', {exact:true})).toHaveValue('Neighbor continuity draft');
  await expectSurface('youtube', 'youtube-player-console');
  await expectSurface('chess', 'chess-console');
  await assertIdentity();
  const retained = await snapshot();
  assert.equal(retained.selectedId, 'youtube');
  assert.deepEqual(retained.chess.geometry, chessBefore.geometry);
  assert.equal(retained.chess.fen, chessBefore.fen);
  assert.equal(retained.chess.disclosureOpen, true);
  assert.deepEqual(retained.music.identity, musicBefore.identity);
  assert.deepEqual(retained.music.queue, musicBefore.queue);
  pass('locked Chess retains panel, owner, root, state, geometry and live attachment');
  pass('Music playlist draft survives explicit re-entry with refreshed owner access',
    {refresh:refreshResponse,authority:{status:'ready',role:'owner'}});
  await screenshot('music-with-retained-chess');

  begin('native input into nonselected Chess');
  const neighborAssembly = page.locator('#reality-assembly');
  if (mode === 'keyboard' && await neighborAssembly.evaluate(el => el.classList.contains('assembly-directory-open'))) {
    // The directory can remain open after desktop quick search. Dismiss it as
    // a person would before tabbing to View; do not assign focus or camera state.
    const insideSurface = await page.evaluate(() => Boolean(document.activeElement
      ?.closest('#youtube-player-console,#chess-console')));
    if (insideSurface) {
      await activate(neighborAssembly.locator('[data-directory-close]'), 'Close object directory');
    } else {
      const started = now();
      await page.keyboard.press('Escape');
      recordAction({kind:'key',label:'Close object directory',input:mode,key:'Escape',
        milliseconds:Math.round(now()-started)});
      await paint();
      await assertWorldAlignment();
    }
    await expect(neighborAssembly.locator('[data-directory-toggle]')).toHaveAttribute('aria-expanded','false');
    assert.equal((await snapshot()).selectedId, 'youtube', 'Closing the directory changed selection');
    await expectSurface('chess', 'chess-console');
    await expectSurface('youtube', 'youtube-player-console');
    await assertIdentity();
  }
  const neighbor = await revealControl([
    {name: 'Chess moves disclosure', locator: moves},
    {name: 'Chess Resign', locator: chessPanel.getByRole('button', {name: 'Resign', exact: true})},
  ], chessPanel, 'youtube', 'retained nonselected Chess control');
  await activate(neighbor.locator, neighbor.name);
  const afterNeighbor = await snapshot();
  assert.equal(afterNeighbor.selectedId, 'youtube', 'Neighbor input reselected Chess');
  if (neighbor.name === 'Chess Resign') assert.equal(afterNeighbor.chess.resigned, 'w');
  else assert.equal(afterNeighbor.chess.disclosureOpen, false);
  await assertIdentity();
  const nativeNeighbor = await page.evaluate(() => window.__NEIGHBOR_INPUT_EVIDENCE__.filter(event =>
    event.panelId === 'chess-console' && event.selectedId === 'youtube' && event.trusted
    && (event.kind === 'click' || event.kind === 'keydown' && event.key === 'Enter')));
  assert.ok(nativeNeighbor.length, 'No trusted activation reached nonselected Chess');
  pass('nonselected Chess accepts native input', {target: neighbor.name, point: neighbor.point, events: nativeNeighbor});
  await screenshot('nonselected-chess-input');

  begin('Music one-level Back preserves Chess');
  const back = musicPanel.getByRole('button', {name: 'Back one level', exact: true});
  await revealControl([{name: 'Music Back', locator: back}], musicPanel, 'youtube', 'Music Back');
  await expect(musicPanel.getByLabel('Playlist name', {exact: true})).toHaveValue('Neighbor continuity draft');
  await activate(back, 'Music Back one level');
  await expect(musicPanel.getByRole('heading', {name: 'Queue · 1', exact: true})).toBeVisible();
  await expectSurface('youtube', 'youtube-player-console');
  await expectSurface('chess', 'chess-console');
  const afterBack = await snapshot();
  assert.equal(afterBack.chess.fen, afterNeighbor.chess.fen);
  assert.equal(afterBack.chess.resigned, afterNeighbor.chess.resigned);
  assert.equal(afterBack.chess.disclosureOpen, afterNeighbor.chess.disclosureOpen);
  assert.deepEqual(afterBack.chess.geometry, chessBefore.geometry);
  pass('Music Back returns one level and leaves Chess unchanged');

  begin('Music outer Back closes only Music');
  await activate(back, 'Music outer Back');
  await expectSurface('youtube', 'youtube-player-console', false);
  await expectSurface('chess', 'chess-console');
  await assertIdentity();
  pass('Music outer close releases only its own attachment');
  await screenshot('chess-survives-music-close');

  begin('re-enter retained Chess without owner reset');
  await selectFeature('chess', 'chess', 'Scacci');
  await expectSurface('chess', 'chess-console');
  const reentered = await snapshot();
  assert.equal(reentered.chess.fen, afterNeighbor.chess.fen);
  assert.equal(reentered.chess.resigned, afterNeighbor.chess.resigned);
  assert.equal(reentered.chess.disclosureOpen, afterNeighbor.chess.disclosureOpen);
  assert.deepEqual(reentered.chess.geometry, chessBefore.geometry);
  await assertIdentity();
  pass('retained Chess re-entry preserves its owner and state');

  begin('explicit Chess close leaves reopened Music active');
  await selectFeature('youtube', 'youtube', 'YouTube');
  await expectSurface('youtube', 'youtube-player-console');
  const closeChess = chessPanel.getByRole('button', {name: 'Close Chess', exact: true});
  await revealControl([{name: 'Close Chess', locator: closeChess}], chessPanel, 'youtube', 'explicit Chess close');
  await activate(closeChess, 'Close Chess');
  await expectSurface('chess', 'chess-console', false);
  await expectSurface('youtube', 'youtube-player-console');
  assert.deepEqual((await snapshot()).music.queue, musicBefore.queue);
  await assertIdentity();
  pass('explicit close affects only Chess');

  begin('Home preserves live contents in the same workspace');
  const headerHome = page.locator('#reality-assembly .assembly-header [data-home]');
  if (mode === 'keyboard' && await hit(headerHome)) {
    // The visible desktop Home control shares the toolbar's production
    // overview handler. Use its native Tab/Enter route after closing Chess;
    // walking past it into quick search changes the directory's tab order.
    // View controls have already been exercised to reach the live neighbor.
    await activate(headerHome, 'Home through visible Explore navigation');
  } else {
    const viewToggle = page.locator('#reality-assembly [data-view-controls-toggle]');
    if (await viewToggle.getAttribute('aria-expanded') !== 'true') await activate(viewToggle, 'Show viewpoint toolbar');
    const viewpointOptions = page.locator('.assembly-orbit-options');
    if (await viewpointOptions.evaluate(element => element.open)) await activate(viewpointOptions.locator('summary'), 'Collapse viewpoint controls');
    await activate(page.locator('#assembly-view-controls [data-home]'), 'Home');
  }
  await expectSurface('youtube', 'youtube-player-console');
  assert.deepEqual((await snapshot()).music.queue, musicBefore.queue);
  assert.equal(new URL(page.url()).searchParams.get('feature'), 'reality-lens');
  await assertIdentity();
  pass('Home preserves the live Music owner and queue');

  begin('leaving the assembly releases surface ownership');
  await selectFeature('person', 'person', 'Persona Ω');
  await expect.poll(async () => page.evaluate(() => window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().active)).toBe(false);
  await expect(page.locator('#person-studio')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.__TUMBO_PERSON_STUDIO__.getSnapshot().opened)).toBe(true);
  await expect.poll(async () => page.evaluate(() => window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().liveSurfaces.length)).toBe(0);
  // Other owners (for example the standalone local voice-note surface) use
  // this attribute too. Verify this assembly and its exact retained owners.
  await expect(page.locator('#reality-assembly [data-lens-surface-attached="true"]')).toHaveCount(0);
  await expectSurface('youtube', 'youtube-player-console', false);
  await expectSurface('chess', 'chess-console', false);
  await expect(musicPanel).toBeHidden();
  await expect(chessPanel).toBeHidden();
  await assertIdentity();
  pass('assembly exit releases all live attachments while retaining original owners');
  assert.deepEqual(errors, [], 'Uncaught application errors');
  pass('no uncaught application errors');
  await screenshot('root-after-release');
  status = 'PASS';
} catch (error) {
  failure = {stage, error: scrub(error.stack ?? error)};
  console.error(failure.stage + '\n' + failure.error);
  recordEvidence({kind:'failure',failure});
  if (page && !page.isClosed()) {
    failure.snapshot = await bounded(snapshot(),'Failure snapshot',8000).catch(error => {evidenceErrors.push(scrub(error.message));return null;});
    await bounded(screenshot('failure'),'Failure screenshot',12000).catch(screenshotError => {failure.screenshotError = scrub(screenshotError.message);});
  }
  process.exitCode = 1;
} finally {
  const inputs = page && !page.isClosed()
    ? await bounded(page.evaluate(() => window.__NEIGHBOR_INPUT_EVIDENCE__ ?? []),'Final input evidence',8000).catch(error => {
      evidenceErrors.push(scrub(error.message));status='FAIL';process.exitCode=1;return [];
    }) : [];
  const report = {schema: 'matumbo.live-object-neighbors-browser/1', status, device: mode, source,
    browser: browserVersion, sandbox: true, softwareRendering: 'SwiftShader',
    transport: 'real-loopback-http-with-native-Music-authority', physicalDevice: false,
    providerPlayback: false, omegaSecurityProof: false, experimentalProtectedObjectSpaceActivation: false,
    passedChecks: checks.length, checks, actions, trustedInput: inputs, reachability,
    screenshots, pageErrors: errors, evidenceErrors, failure, unreachableControl, recordedAt: new Date().toISOString()};
  await writeFile(resolve(evidenceDirectory, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({status, device: mode, source, passedChecks: checks.length, stage, failure: failure?.error ?? null}));
  await bounded(Promise.resolve(context?.close()),'Browser context cleanup',5000).catch(error => recordEvidence({kind:'cleanup-error',error:scrub(error.message)}));
  await bounded(Promise.resolve(browser?.close()),'Browser process cleanup',5000).catch(error => recordEvidence({kind:'cleanup-error',error:scrub(error.message)}));
  if (fixture) {
    fixture.stdin.end();
    try {
      await bounded(new Promise(resolveExit => {
        if (fixture.exitCode !== null) resolveExit(); else fixture.once('exit', resolveExit);
      }), 'Fixture cleanup', 5000);
    } catch {fixture.kill('SIGKILL');}
  }
}
