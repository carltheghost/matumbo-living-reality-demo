import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const execFileAsync = promisify(execFile);

test('Pages publishes a self-contained local phone route without changing the canonical launcher', async () => {
  const [canonical, route, staticShared, bootstrap, fieldWorld, fabric, sw, conversationTransport, phoneRender, phoneCss, palette, economyEntry, economyManifest] = await Promise.all([
    readFile(new URL('index.html', root), 'utf8'),
    readFile(new URL('phone/index.html', root), 'utf8'),
    readFile(new URL('phone/static-shared.js', root), 'utf8'),
    readFile(new URL('phone/bootstrap.mjs', root), 'utf8'),
    readFile(new URL('phone/field-world.mjs', root), 'utf8'),
    readFile(new URL('phone/spatial-fabric.mjs', root), 'utf8'),
    readFile(new URL('vivo-sw.js', root), 'utf8'),
    readFile(new URL('application/conversation-transport.mjs', root), 'utf8'),
    readFile(new URL('phone/phone-render.mjs', root), 'utf8'),
    readFile(new URL('phone/phone-world.css', root), 'utf8'),
    readFile(new URL('phone/field-palette.mjs', root), 'utf8'),
    readFile(new URL('phone/economy-entry.mjs', root), 'utf8'),
    readFile(new URL('phone/vendor/economy/manifest.json', root), 'utf8'),
  ]);
  assert.match(canonical, /src="shared\.js"/);
  assert.doesNotMatch(canonical, /phone\/bootstrap\.mjs/);
  assert.match(route, /href="\.\.\/shared\.css"/);
  assert.doesNotMatch(route, /src="\.\.\/shared\.js"/);
  assert.match(route, /src="\.\/bootstrap\.mjs"/);
  assert.match(route, /src="\.\/static-shared\.js"/);
  assert.match(staticShared, /PAGES STATIC\/OFFLINE/);
  assert.match(staticShared, /from '\.\/phone-render\.mjs'/);
  assert.match(staticShared, /from '\.\.\/camera\.js'/);
  assert.match(staticShared, /setLocalState/);
  assert.match(staticShared, /LOCAL PHONE/);
  assert.match(staticShared, /Reconnect before editing/);
  assert.doesNotMatch(staticShared, /api\('\/readyz'/);
  assert.match(bootstrap, /PAGES STATIC\/OFFLINE/);
  assert.match(bootstrap, /canonical authority unavailable/);
  assert.match(bootstrap, /STATIC_PHONE_ROUTE \? new URL\('\.\/index\.html'/);
  assert.match(bootstrap, /snapshot: \(\) => refreshSnapshot\(\{ externalSnapshot: true \}\)/);
  assert.match(bootstrap, /economy-entry\.mjs/);
  assert.match(bootstrap, /from '\.\/canonical-projection-route\.mjs'/);
  assert.match(bootstrap, /startPhonePreview/);
  assert.match(bootstrap, /camera\.start\(facing, false\)/);
  assert.match(bootstrap, /phoneOpenExchange/);
  assert.match(bootstrap, /openTab\(tab\)/);
  assert.match(fieldWorld, /vivo\.phone\.field-world\/1/);
  assert.match(fieldWorld, /analytic-information-mixture/);
  assert.match(fabric, /spatial-interaction-fabric\/1/);
  assert.match(fabric, /releaseKind/);
  assert.match(sw, /phone\/index\.html/);
  assert.match(sw, /phone\/projection\.mjs/);
  assert.match(sw, /phone\/canonical-projection-route\.mjs/);
  assert.match(sw, /phone\/static-shared\.js/);
  assert.match(sw, /phone\/field-world\.mjs/);
  assert.match(sw, /phone\/phone-render\.mjs/);
  assert.match(sw, /phone\/phone-world\.css/);
  assert.match(sw, /phone\/field-palette\.mjs/);
  assert.match(sw, /phone\/spatial-fabric\.mjs/);
  assert.match(sw, /phone\/local-operation\.mjs/);
  assert.match(sw, /application\/conversation-transport\.mjs/);
  assert.match(sw, /phone\/local-edit-queue\.mjs/);
  assert.match(sw, /phone\/agent-control\.mjs/);
  assert.match(sw, /phoneNavigation/);
  assert.match(sw, /shell\.match\(scoped\('phone\/index\.html'\)\)/);
  assert.match(phoneRender, /class PhoneRenderer/);
  assert.match(phoneCss, /\.field-dock/);
  assert.match(phoneCss, /\.local-economy-nav/);
  assert.match(palette, /fieldTone/);
  assert.match(route, /id="phoneEconomyTrigger"/);
  assert.match(route, /id="phoneEconomyPanelHost"/);
  assert.match(route, /aria-controls="simulated-economy-panel"/);
  assert.match(route, /id="phoneEconomyContext" class="context-slot" hidden/);
  assert.match(route, /id="phoneEconomyNav" class="local-economy-nav" hidden/);
  assert.match(route, /id="phoneOpenExchange"/);
  assert.match(route, /id="phoneOpenContracts"/);
  assert.match(route, /id="moveAuthorityNote"/);
  assert.match(economyEntry, /__vivoPhoneSimulatedEconomyOwner/);
  assert.match(economyEntry, /openTab/);
  assert.match(economyEntry, /No simulated write was attempted/);
  assert.match(economyEntry, /getTumboSupplyPolicy/);
  assert.match(economyEntry, /intendedMaximum/);
  assert.match(economyManifest, /vivo\.phone\.simulated-economy-stage\/1/);
  assert.match(conversationTransport, /vivo\.conversation-provider\/1/);
  assert.match(conversationTransport, /credentials: 'omit'/);
  assert.match(conversationTransport, /cache: 'no-store'/);
});

test('mounted economy staging preserves exact canonical module bytes', async () => {
  const pairs = [
    ['src/domains/simulated-economy.js', 'phone/vendor/economy/src/domains/simulated-economy.js'],
    ['src/domains/snapshot-graph.js', 'phone/vendor/economy/src/domains/snapshot-graph.js'],
    ['src/domains/token.js', 'phone/vendor/economy/src/domains/token.js'],
    ['src/domains/token-config.js', 'phone/vendor/economy/src/domains/token-config.js'],
    ['src/domains/token-supply-policy.js', 'phone/vendor/economy/src/domains/token-supply-policy.js'],
    ['src/domains/token-economy-overview.js', 'phone/vendor/economy/src/domains/token-economy-overview.js'],
    ['src/domains/token-store.js', 'phone/vendor/economy/src/domains/token-store.js'],
    ['src/render/simulated-economy-panel.js', 'phone/vendor/economy/src/render/simulated-economy-panel.js'],
    ['src/render/token-economy-overview.js', 'phone/vendor/economy/src/render/token-economy-overview.js'],
  ];
  for (const [canonicalPath, stagedPath] of pairs) {
    const canonical = await readFile(new URL(`../../../../../${canonicalPath}`, import.meta.url));
    const staged = await readFile(new URL(stagedPath, root));
    assert.deepEqual(staged, canonical, `${stagedPath} must be an exact canonical byte mirror`);
  }
});

test('Pages build copies the route and exposes its local-only boundary check', async () => {
  const [workflow, phoneWorkflow, verifier] = await Promise.all([
    readFile(new URL('../../../../../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8'),
    readFile(new URL('../../../../../.github/workflows/vivo-phone.yml', import.meta.url), 'utf8'),
    readFile(new URL('./verify_static_route.py', import.meta.url), 'utf8'),
  ]);
  assert.match(workflow, /python3 scripts\/build_static_site\.py --output dist/);
  assert.match(workflow, /Verify the static Vivo phone route and local-only boundary/);
  assert.match(verifier, /PAGES STATIC\/OFFLINE/);
  assert.match(workflow, /services\/vivo\/web\/phone\/index\.html/);
  assert.match(workflow, /services\/vivo\/web\/application\/conversation-transport\.mjs/);
  assert.match(workflow, /services\/vivo\/web\/application\/remote-transport\.mjs/);
  assert.match(phoneWorkflow, /browser-field-world-static/);
  assert.match(phoneWorkflow, /browser_field_world_static\.py/);
  assert.match(phoneWorkflow, /browser_conversation_transport\.py/);
  assert.match(phoneWorkflow, /browser_bimanual_transform\.py/);
  assert.match(workflow, /python3 scripts\/vivo\/verify_economy_asset_coverage\.py/);
  assert.match(phoneWorkflow, /python3 scripts\/vivo\/verify_economy_asset_coverage\.py/);
});

test('Pages builder preserves phone bytes and its verifier checks the actual staged tree', async () => {
  const [workflow, stagedRoot] = await Promise.all([
    readFile(new URL('../../../../../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8'),
    mkdtemp(join(tmpdir(), 'vivo-static-route-')),
  ]);
  try {
    const stagedWebRoot = join(stagedRoot, 'services', 'vivo', 'web');
    const sourceRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
    const builder = join(sourceRoot, 'scripts', 'build_static_site.py');
    await execFileAsync('python3', [builder, '--source', sourceRoot, '--output', stagedRoot], { encoding: 'utf8' });
    for (const relative of ['phone/index.html', 'phone/bootstrap.mjs', 'phone/static-shared.js',
      'phone/projection.mjs', 'phone/canonical-projection-route.mjs',
      'application/conversation-transport.mjs', 'application/remote-transport.mjs']) {
      assert.deepEqual(await readFile(join(stagedWebRoot, relative)), await readFile(new URL(relative, root)),
        `the deployable bundle must preserve ${relative}`);
    }
    const verifier = fileURLToPath(new URL('./verify_static_route.py', import.meta.url));
    const { stdout } = await execFileAsync('python3', [verifier, stagedWebRoot], { encoding: 'utf8' });
    assert.match(stdout, /Verified static Vivo phone route with local-only authority controls/);
    assert.match(workflow, /python3 services\/vivo\/web\/phone\/tests\/verify_static_route\.py dist\/services\/vivo\/web/);
    assert.doesNotMatch(workflow, /required\[\d+\]\.read_text/);
    await rm(join(stagedWebRoot, 'phone', 'canonical-projection-route.mjs'));
    await assert.rejects(execFileAsync('python3', [verifier, stagedWebRoot], { encoding: 'utf8' }),
      /Missing static Vivo phone assets:.*canonical-projection-route\.mjs/,
      'the staged route must fail verification if its new bootstrap dependency is omitted');
  } finally {
    await rm(stagedRoot, { recursive: true, force: true });
  }
});

test('Pages live hash verifier covers every changed mounted phone module', async () => {
  const workflow = await readFile(new URL('../../../../../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8');
  const block = workflow.match(/for name in \[(.*?)\]:/s)?.[1];
  assert.ok(block, 'deploy workflow must expose a public HTTPS hash-verifier list');
  const listed = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  // Preserve every previously verified public path, not an obsolete fixed
  // count that fails whenever coverage is expanded.
  const required = [
    'src/render/web-ai.js',
    'src/domains/jev-advice-receipt.js',
    'field-lab-grab.html',
    'src/field-lab/field-lab-touch-repair.js',
    'field-lab-studio.html',
    'src/field-lab/studio-core.js',
    'src/field-lab/studio.js',
    'src/field-lab/studio-layout.js',
    'src/field-lab/viva-core.js',
    'src/field-lab/viva-visibility.js',
    'src/field-lab/viva-spaces.js',
    'vivo-phone-sw.js',
    'src/vivo-phone-engine/boot.mjs',
    'src/vivo-phone-engine/engine.mjs',
    'src/vivo-phone-engine/engine-worker.mjs',
    'src/vivo-phone-engine/agent-runtime.mjs',
    'src/vivo-phone-engine/native-tools.mjs',
    'src/vivo-phone-engine/storage.mjs',
    'services/vivo/web/application/conversation-transport.mjs',
    'services/vivo/web/application/remote-transport.mjs',
    'services/vivo/web/phone/projection-parameters.mjs',
    'services/vivo/web/phone/index.html',
    'services/vivo/web/phone/companion.mjs',
    'services/vivo/web/phone/bootstrap.mjs',
    'services/vivo/web/phone/native-host.mjs',
    'services/vivo/web/phone/station-face.mjs',
    'services/vivo/web/phone/continuity-face.mjs',
    'services/vivo/web/phone/strategy-face.mjs',
    'services/vivo/web/phone/fingertip-input.mjs',
    'services/vivo/web/phone/material-contract.mjs',
    'services/vivo/web/phone/material-input-runtime.mjs',
    'services/vivo/web/phone/material-patch.mjs',
    'services/vivo/web/phone/agent-control.mjs',
    'services/vivo/web/phone/agent-tools.mjs',
    'services/vivo/web/phone/bridge.mjs',
    'services/vivo/web/phone/client.mjs',
    'services/vivo/web/phone/engine.mjs',
    'services/vivo/web/phone/engine-worker.mjs',
    'services/vivo/web/phone/two-hand-camera.mjs',
    'services/vivo/web/phone/economy-entry.mjs',
    'services/vivo/web/phone/static-shared.js',
    'services/vivo/web/phone/field-world.mjs',
    'services/vivo/web/phone/spatial-fabric.mjs',
    'services/vivo/web/phone/phone-render.mjs',
    'services/vivo/web/phone/phone-world.css',
    'services/vivo/web/phone/field-palette.mjs',
    'services/vivo/web/phone/vendor/economy/manifest.json',
    'services/vivo/web/phone/vendor/economy/src/domains/simulated-economy.js',
    'services/vivo/web/phone/vendor/economy/src/domains/snapshot-graph.js',
    'services/vivo/web/phone/vendor/economy/src/domains/token.js',
    'services/vivo/web/phone/vendor/economy/src/domains/token-config.js',
    'services/vivo/web/phone/vendor/economy/src/domains/token-store.js',
    'services/vivo/web/phone/vendor/economy/src/domains/token-supply-policy.js',
    'services/vivo/web/phone/vendor/economy/src/domains/token-economy-overview.js',
    'services/vivo/web/phone/vendor/economy/src/render/simulated-economy-panel.js',
    'services/vivo/web/phone/vendor/economy/src/render/token-economy-overview.js',
    'services/vivo/web/vivo-sw.js',
    'src/render/council-download.js',
    'src/domains/provider-council-evidence.js',
    'src/domains/council-memory.js',
    'src/render/neural-mesh.js',
    'src/render/reading-anchor.js',
    'src/render/reality-assembly.js',
    'src/render/reality-assembly.css',
    'src/render/reality-assembly-scene.js',
    'src/domains/living-surface-layout-engine.js',
    'src/domains/reality-tab-layout.js',
    'services/vivo/web/application/remote-bootstrap.mjs',
  ];
  for (const path of required) assert.ok(listed.includes(path), `${path} must be covered by public HTTPS hash verification`);
  assert.equal(new Set(listed).size, listed.length, 'public HTTPS hash-verifier list must not contain duplicate paths');
});

test('economy manifest assets stay covered by the service worker and phone workflows', async () => {
  const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
  const verifier = fileURLToPath(new URL('../../../../../scripts/vivo/verify_economy_asset_coverage.py', import.meta.url));
  const { stdout } = await execFileAsync('python3', [verifier], { cwd: repositoryRoot, encoding: 'utf8' });
  assert.match(stdout, /Verified economy asset coverage for 9 manifest entries/);
});
