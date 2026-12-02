import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('clean root remains Reality Assembly forever', async () => {
  const landing = await import('../src/core/default-landing.js');
  assert.equal(landing.resolveDefaultFeature('', ''), 'reality-lens');

  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const cleanLanding = main.match(/const cleanRealityLanding = ([\s\S]*?);\s*if \(cleanRealityLanding\) \{([\s\S]*?)\n\}/);
  assert.ok(cleanLanding, 'the plain root route must have an explicit Reality Assembly landing');
  assert.match(cleanLanding[1], /get\('feature'\)/);
  assert.match(cleanLanding[1], /get\('panel'\)/);
  assert.match(cleanLanding[1], /location\?\.hash/);
  assert.match(cleanLanding[2], /featureNavigator\.close\(\)/);
  assert.match(cleanLanding[2], /realityAssembly\.open\(\)/);
});

test('final assembly spacing keeps the feature rings separated', async () => {
  const source = await readFile(new URL('../src/render/reality-assembly.js', import.meta.url), 'utf8');
  assert.match(source, /realityLensEngine\.placeInFunnel/);
  const { REALITY_LENS_GROUPS, realityLensEngine } = await import('../src/domains/reality-lens-engine.js');
  const centers = REALITY_LENS_GROUPS.map((group) => ({
    id: group.id,
    position: realityLensEngine.placeInFunnel({ id: group.id, groupId: group.id, depth: group.depth }).position,
  }));
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = i + 1; j < centers.length; j += 1) {
      const distance = Math.hypot(...centers[i].position.map((value, axis) => value - centers[j].position[axis]));
      assert.ok(distance > 1.4, `${centers[i].id} and ${centers[j].id} group centers must remain separated (${distance})`);
    }
  }
});

test('central cube has six local-style face systems', async () => {
  const source = await readFile(new URL('../src/render/reality-assembly-scene.js', import.meta.url), 'utf8');
  assert.match(source, /if\(feature\.id==='block-world'\)/);
  assert.match(source, /const faceColors=\['#48d7ff','#7ff0b7','#c59cff','#ffd166','#ff7188','#72a7ff'\]/);
  assert.match(source, /\/face-\$\{axis\}-\$\{sign\}\/door/);
  assert.match(source, /\/face-\$\{axis\}-\$\{sign\}\/block-\$\{i\}/);
});

test('merged main cube keeps six colored door/window faces', async () => {
  const source = await readFile(new URL('../src/render/reality-assembly-scene.js', import.meta.url), 'utf8');
  assert.match(source, /const wbFaceColors=\['#48d7ff','#7ff0b7','#c59cff','#ffd166','#ff7188','#72a7ff'\]/);
  assert.match(source, /world-block\/face-\$\{axis\}-\$\{sign\}\/window/);
  assert.match(source, /world-block\/face-\$\{axis\}-\$\{sign\}\/frame-\$\{i\}/);
  assert.match(source, /wbFaceSystems\.forEach/);
});

test('bottom View toolbar is compact and centered instead of edge-to-edge', async () => {
  const source = await readFile(new URL('../src/render/reality-assembly.css', import.meta.url), 'utf8');
  assert.match(source, /\.assembly-toolbar\{position:absolute;bottom:69px;left:50%;right:auto;width:min\(760px,calc\(100vw - 50px\)\);transform:translateX\(-50%\)/);
});

test('TUMBO-SIM transfer chip is one continuously rotating cube', async () => {
  const source = await readFile(new URL('../src/domains/token-transfers-ui.js', import.meta.url), 'utf8');
  assert.match(source, /TOKEN_TRANSFER_UI_VERSION = "20260922-token-transfers-cube3"/);
  assert.match(source, /const cubeRoot = new THREE\.Group\(\)/);
  assert.match(source, /cubeRoot\.rotation\.y = t \* 0\.5/);
  assert.match(source, /const faceDefs = \[/);
  assert.doesNotMatch(source, /const satA = makeGlassCube/);
  assert.doesNotMatch(source, /makeConnectionLines\(THREE/);
});


test('desktop tabs use six decorated faces and movable panels', async () => {
  const source = await readFile(new URL('../src/render/tab-engine.js', import.meta.url), 'utf8');
<<<<<<< HEAD
  assert.ok(source.includes('const faceMarks = ['));
=======
  assert.ok(source.includes("const faceMarks = ["));
>>>>>>> aad7cd5 (Repair full-suite Block World, browser test resolution and stale helpers)
  assert.match(source, /symbol: '⌖', code: 'TACT'/);
  assert.match(source, /symbol: 'T', code: 'TUMBO'/);
  assert.match(source, /symbol: 'Ω', code: 'REALITY'/);
  assert.match(source, /symbol: '✦', code: 'SIM'/);
  assert.match(source, /symbol: '▦', code: 'GRID'/);
  assert.match(source, /_enablePanelDragging\(record\)/);
  assert.match(source, /_enablePanelDragging\(tab\)/);
  assert.match(source, /pointerdown/);
  assert.match(source, /--tl-panel-drag-x/);
});

test('desktop tabs stay on the right and use the TUMBO-SIM minimized glass language', async () => {
  const source = await readFile(new URL('../src/render/tab-engine.js', import.meta.url), 'utf8');
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return source.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  };
  const dock = rule('.tl-dock--desktop');
  const layer = rule('.tl-layer--desktop');
  const face = rule('.tl-cube-face');
  const cube = rule('.tl-chip-cube');
  assert.match(dock, /right:\s*12px;/);
  assert.doesNotMatch(dock, /left:\s*12px;/);
  assert.match(layer, /right:\s*154px;/);
  assert.match(layer, /left:\s*auto;/);
  assert.match(face, /border:\s*1px solid rgba\(154,239,255,\.52\)/);
  assert.match(face, /linear-gradient\(145deg/);
  assert.match(cube, /transform-style:\s*preserve-3d/);
  assert.match(cube, /animation:\s*tl-minimized-cube-spin/);
  assert.match(source, /@keyframes\s+tl-minimized-cube-spin/);
  assert.match(source, /\.tl-cube-face--front/);
  assert.match(source, /cubeEl\.className = 'tl-chip-cube'/);
});

test('all tab surfaces expose six face marks and movable panels, including Token Transfer', async () => {
  const tabs = await readFile(new URL('../src/render/tab-engine.js', import.meta.url), 'utf8');
  const transfer = await readFile(new URL('../src/domains/token-transfers-ui.js', import.meta.url), 'utf8');
  assert.match(tabs, /symbol: 'T', code: 'TUMBO'/);
  assert.match(tabs, /symbol: 'Ω', code: 'REALITY'/);
  assert.match(tabs, /_enablePanelDragging\(record\)/);
  assert.match(tabs, /--tl-panel-drag-x/);
  assert.match(transfer, /PANEL_STORAGE_KEY =/);
  assert.match(transfer, /panelHead\.addEventListener\("pointerdown"/);
  assert.match(transfer, /writeStoredPanelPos/);
});

test('token transfer UI stays behind the primary panel/tabs layer', async () => {
  const source = await readFile(new URL('../src/domains/token-transfers-ui.js', import.meta.url), 'utf8');
  assert.match(source, /#token-transfer-chip\{position:fixed;z-index:44;/);
  assert.match(source, /#token-transfer-console\{position:fixed;z-index:45;/);
});
