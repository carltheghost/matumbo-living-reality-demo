// The real app + native local authority, with isolated owner/listener profiles.
// No provider credentials, playback proxy, synthetic auth, or hosted mutation.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require = createRequire(process.env.MATUMBO_NODE_DEPENDENCIES ?? new URL('../package.json', import.meta.url));
const {chromium} = require('playwright');
const {expect} = require('playwright/test');
const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = spawn(process.env.MATUMBO_PYTHON ?? 'python3', ['tests/music-browser-server.py'], {
  cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: {...process.env, YOUTUBE_API_KEY: '', OPENAI_API_KEY: ''},
});
const replies = createInterface({input: fixture.stdout})[Symbol.asyncIterator]();
let fixtureErrors = '';
fixture.stderr.on('data', data => { fixtureErrors += data.toString(); });
fixture.on('error', error => { fixtureErrors += error.message; });
async function bounded(promise, label, ms = 20000) {
  let timer;
  try {return await Promise.race([promise, new Promise((_, reject) => {timer = setTimeout(() => reject(Error(label + ' timed out')), ms);})]);}
  finally {clearTimeout(timer);}
}
const nextReply = async () => {
  const line = await bounded(replies.next(), 'Native fixture reply');
  assert.equal(line.done, false, 'Native authority fixture exited: ' + fixtureErrors);
  return JSON.parse(line.value);
};
const command = async operation => {fixture.stdin.write(JSON.stringify({operation}) + '\n'); return nextReply();};
const results = [];
let browser;
let stage = 'start';
let activePage;
let activeControl;
const setStage = value => {stage = value; console.error('[Music browser] ' + value);};
const evidence = process.env.MATUMBO_MUSIC_BROWSER_EVIDENCE;
if (evidence) await mkdir(evidence, {recursive: true});
try {
  const {base} = await nextReply();
  assert.equal(new URL(base).hostname, '127.0.0.1');
  browser = await chromium.launch({headless: true,
    ...(process.env.MATUMBO_CHROMIUM_EXECUTABLE ? {executablePath: process.env.MATUMBO_CHROMIUM_EXECUTABLE} : {}),
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  });
  const devices = [
    {name: 'desktop', viewport: {width: 1365, height: 900}, isMobile: false, reducedMotion: 'no-preference'},
    {name: 'phone-touch-reduced-motion', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, reducedMotion: 'reduce'},
  ].filter(device => !process.env.MATUMBO_MUSIC_BROWSER_DEVICE || device.name === process.env.MATUMBO_MUSIC_BROWSER_DEVICE);
  assert.ok(devices.length, 'Unknown browser device selection');
  for (const device of devices) {
    const context = await browser.newContext(device);
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    activePage = page;
    const errors = [];
    const activate = async locator => {
      activeControl = locator;
      if (device.hasTouch) {await locator.scrollIntoViewIfNeeded(); await locator.tap();}
      else {await locator.focus(); await locator.press('Enter');}
    };
    const panel = page.locator('#youtube-player-console');
    const body = panel.locator('[data-music-body]');
    const back = () => activate(panel.getByRole('button', {name: 'Back one level', exact: true}));
    const interior = () => activate(panel.locator('[data-music-view="interior"]'));
    const save = async (label, operation) => {
      const [received] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/command') && response.request().postDataJSON()?.operation === operation),
        activate(panel.getByRole('button', {name: label, exact: true})),
      ]);
      assert.equal(received.status(), 200, operation + ' rejected');
      const receipt = await received.json();
      assert.equal(receipt.status, 'accepted');
      await page.waitForFunction(revision => window.__TUMBO_MUSIC_SURFACE__.getSnapshot().interior.space?.revision === revision, receipt.revision);
      return receipt;
    };
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://**', route => route.abort());
    const {url} = await command('ticket');
    const started = performance.now();
    setStage(device.name + ': owner launcher');
    await page.goto(url, {waitUntil: 'domcontentloaded', timeout: 60000});
    await page.waitForFunction(() => window.__TUMBO_MUSIC_SURFACE__ && window.__TUMBO_REALITY_ASSEMBLY__, null, {timeout: 60000});
    await page.locator('#youtube-player-console[data-lens-surface-attached="true"]').waitFor({state: 'visible', timeout: 20000});
    await page.getByText('Owner connected · local service', {exact: true}).waitFor({timeout: 15000});
    assert.equal(new URL(page.url()).hash, '', 'Owner launch ticket must be removed');
    const ownerOpenedMs = Math.round(performance.now() - started);
    const identity = await page.evaluate(() => {
      const surface = window.__TUMBO_MUSIC_SURFACE__;
      window.__MUSIC_BROWSER_BASELINE__ = {
        renderer: window.__TUMBO_WORLD_RENDERER__, camera: window.__TUMBO_WORLD_CAMERA__,
        controls: window.__TUMBO_WORLD_CONTROLS__, surface,
        panel: document.getElementById('youtube-player-console'),
        root: window.__TUMBO_REALITY_ASSEMBLY__.getFeatureObject('youtube').root,
        objects: JSON.stringify(window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().objects),
        roots: window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().objects.map(({id}) => [id, window.__TUMBO_REALITY_ASSEMBLY__.getFeatureObject(id)?.root]),
      };
      return surface.getSnapshot().identity;
    });
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), device.reducedMotion === 'reduce');
    const sessionCookie = (await context.cookies()).find(cookie => cookie.name === 'matumbo_music_session');
    assert.ok(sessionCookie?.httpOnly);
    assert.equal(sessionCookie.sameSite, 'Strict');
    assert.equal(sessionCookie.path, '/api/music/spaces');

    setStage(device.name + ': explicit authorized search');
    await panel.getByLabel('Search music or paste a provider link', {exact: true}).fill('native fixture search');
    const [searchResponse] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/music/youtube/search'),
      activate(panel.getByRole('button', {name: 'Find / Add', exact: true})),
    ]);
    assert.equal(searchResponse.status(), 503, 'Fixture has no provider key; search must report that honestly');
    await expect(panel.locator('[data-music-notice]')).toContainText('Search is not connected');

    setStage(device.name + ': private Studio and one-level Back');
    await activate(panel.locator('[data-music-enter="studio"]'));
    const privateNote = 'Private fixture Studio ' + device.name + ' — never publish this text';
    await panel.getByLabel('Private Studio note', {exact: true}).fill(privateNote);
    const saveStarted = performance.now();
    await save('Save private note', 'studio.write');
    const studioSaveMs = Math.round(performance.now() - saveStarted);
    await expect(panel.getByLabel('Private Studio note', {exact: true})).toHaveValue(privateNote);
    await panel.getByLabel('Private Studio note', {exact: true}).press('Escape');
    await expect(body).toHaveAttribute('data-music-path', 'interior');
    await back();
    await expect(body.getByRole('heading', {name: 'Queue · 0', exact: true})).toBeVisible();
    const backControl = await panel.locator('[data-music-back]').evaluate(button => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {width:rect.width,height:rect.height,hit:hit===button||button.contains(hit),
        inViewport:rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight};
    });
    assert.ok(backControl.hit && backControl.inViewport && backControl.width >= 42 && backControl.height >= 42,
      'Back must be a reachable control inside the object: ' + JSON.stringify(backControl));

    setStage(device.name + ': create local queue and playlist');
    await panel.getByLabel('Search music or paste a provider link', {exact: true}).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await activate(panel.getByRole('button', {name: 'Find / Add', exact: true}));
    await expect(body.getByRole('heading', {name: 'Queue · 1', exact: true})).toBeVisible();
    await activate(panel.locator('[data-music-favorite]'));
    await activate(panel.locator('[data-music-view="playlists"]'));
    const playlistName = 'Browser acceptance ' + device.name;
    await panel.getByLabel('Playlist name', {exact: true}).fill(playlistName);
    await activate(panel.getByRole('button', {name: 'Save queue as playlist', exact: true}));
    await expect(panel.getByLabel('Saved playlist', {exact: true})).toHaveText(playlistName);
    await interior();
    await activate(panel.locator('[data-music-enter="playlist"]'));
    await save('Share this playlist', 'playlist.share');
    await expect(body.getByRole('heading', {name: playlistName, exact: true})).toBeVisible();
    await back();

    setStage(device.name + ': real signed relic');
    await panel.getByLabel('Signed relic name', {exact: true}).fill('Immutable fixture relic');
    await save('Seal signed interior relic', 'relic.seal');
    await activate(panel.getByRole('button', {name: 'Verify signed relic', exact: true}));
    await expect(panel.locator('[data-music-signature-status]')).toContainText('verified against');
    const ownerRead = await context.request.get(base + '/api/music/spaces/' + identity.objectId);
    assert.equal(ownerRead.status(), 200);
    const sealed = (await ownerRead.json()).relic;
    assert.ok(sealed?.signature);
    await activate(panel.locator('[data-music-enter="studio"]'));
    await panel.getByLabel('Private Studio note', {exact: true}).fill(privateNote + ' edited after sealing');
    await save('Save private note', 'studio.write');
    const later = await context.request.get(base + '/api/music/spaces/' + identity.objectId);
    assert.deepEqual((await later.json()).relic, sealed, 'Later live edit mutated the relic');

    setStage(device.name + ': private-state exclusion from diagnostics');
    const exclusion = await page.evaluate(({privateNote, sealed}) => {
      const diagnostics = JSON.stringify(window.__TUMBO_MUSIC_SURFACE__.getSnapshot());
      const storage = JSON.stringify({...localStorage});
      return {
        diagnosticsPrivate: diagnostics.includes(privateNote) || diagnostics.includes(sealed.payload) || diagnostics.includes(sealed.signature),
        storagePrivate: storage.includes(privateNote) || storage.includes(sealed.payload) || storage.includes(sealed.signature),
        backupPrivate: window.__TUMBO_MUSIC_SURFACE__.store.exportState().includes(privateNote),
      };
    }, {privateNote, sealed});
    assert.deepEqual(exclusion, {diagnosticsPrivate: false, storagePrivate: false, backupPrivate: false});

    setStage(device.name + ': invitation');
    await back();
    await activate(panel.locator('[data-music-enter="playlist"]'));
    await panel.getByLabel('Invitation label', {exact: true}).fill('Listener fixture');
    await save('Create 24-hour invitation', 'grant.create');
    const invitation = await panel.getByLabel('Local playlist invitation', {exact: true}).inputValue();
    assert.equal(new URL(invitation).searchParams.get('feature'), 'music');
    await activate(panel.getByRole('button', {name: 'Hide invitation', exact: true}));

    const listenerContext = await browser.newContext(device);
    listenerContext.setDefaultTimeout(15000);
    const listener = await listenerContext.newPage();
    listener.on('pageerror', error => errors.push(error.message));
    await listener.route('https://**', route => route.abort());
    setStage(device.name + ': listener invitation');
    activePage = listener;
    const listenerStarted = performance.now();
    await listener.goto(invitation, {waitUntil: 'domcontentloaded', timeout: 60000});
    const listenerPanel = listener.locator('#youtube-player-console[data-lens-surface-attached="true"]');
    await expect(listenerPanel.getByText('Read-only playlist invitation', {exact: true})).toBeVisible({timeout: 60000});
    await expect(listenerPanel.getByRole('heading', {name: playlistName, exact: true})).toBeVisible();
    const listenerOpenedMs = Math.round(performance.now() - listenerStarted);
    assert.equal(new URL(listener.url()).hash, '');
    await expect(listenerPanel.getByLabel('Private Studio note', {exact: true})).toHaveCount(0);
    await expect(listenerPanel.getByRole('button', {name: 'Share this playlist', exact: true})).toHaveCount(0);
    await expect(listenerPanel.locator('[data-yt-form]')).toBeHidden();
    await expect(listenerPanel.locator('[data-audio-import]')).toBeHidden();
    await expect(listenerPanel.locator('[data-music-export]')).toBeHidden();
    for (const view of ['queue', 'favorites', 'playlists', 'contents', 'relic']) {
      await expect(listenerPanel.locator('[data-music-view="' + view + '"]')).toBeHidden();
    }
    const listenerRead = await listenerContext.request.get(base + '/api/music/spaces/' + identity.objectId);
    assert.equal(listenerRead.status(), 200);
    assert.equal(listenerRead.headers()['cache-control'], 'no-store');
    const shared = await listenerRead.json();
    assert.deepEqual(Object.keys(shared).sort(), ['schema', 'objectId', 'lineageId', 'revision', 'policyEpoch', 'role', 'sharedPlaylist', 'permissions'].sort());
    assert.equal(shared.objectId, identity.objectId);
    assert.equal(shared.lineageId, identity.lineageId);
    assert.equal(shared.sharedPlaylist.entries.length, 1);
    assert.equal(JSON.stringify(shared).includes(privateNote), false);
    const reference = listenerPanel.getByRole('link', {name:'Open at provider ↗',exact:true});
    if (device.hasTouch) await reference.scrollIntoViewIfNeeded(); else await reference.focus();
    const listenerReferenceHit = await reference.evaluate(link => [...link.getClientRects()].some(rect => {
      const x=rect.x+rect.width/2,y=rect.y+rect.height/2,hit=document.elementFromPoint(x,y);
      return x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&(hit===link||link.contains(hit));
    }));
    assert.equal(listenerReferenceHit,true,'Shared reference must be reachable within the object contour');
    const forged = await listenerContext.request.post(base + '/api/music/spaces/' + identity.objectId + '/command', {
      headers: {Origin: base, 'X-MaTumbo-Request': '1'},
      data: {commandId: 'listener-forgery', expectedRevision: shared.revision, operation: 'studio.write', payload: {text: 'forbidden'}},
    });
    assert.equal(forged.status(), 403);
    if (evidence) await listener.screenshot({path: resolve(evidence, device.name + '-listener.png'), timeout: 30000});
    await activate(listenerPanel.getByRole('button', {name: 'Back one level', exact: true}));
    await expect(listenerPanel.locator('[data-music-body]')).toHaveAttribute('data-music-path', 'interior');
    await expect(listenerPanel.locator('[data-music-enter="studio"]')).toBeDisabled();
    await activate(listenerPanel.locator('[data-music-enter="playlist"]'));

    setStage(device.name + ': revoke and refresh');
    await save('Revoke Listener fixture', 'grant.revoke');
    const revokeStarted = performance.now();
    await activate(listenerPanel.getByRole('button', {name: 'Refresh access', exact: true}));
    await expect(listenerPanel.getByText('Protected interior locked', {exact: true})).toBeVisible();
    await expect(listenerPanel.getByRole('heading', {name: playlistName, exact: true})).toHaveCount(0);
    const revokedRefreshMs = Math.round(performance.now() - revokeStarted);
    assert.equal((await listenerContext.request.get(base + '/api/music/spaces/' + identity.objectId)).status(), 403);
    await listener.reload({waitUntil: 'domcontentloaded'});
    await listenerPanel.waitFor({state: 'visible', timeout: 60000});
    await activate(listenerPanel.locator('[data-music-view="interior"]'));
    await expect(listenerPanel.getByText('Protected interior locked', {exact: true})).toBeVisible({timeout: 60000});
    await listenerContext.close();

    const continuity = await page.evaluate(() => {
      const before = window.__MUSIC_BROWSER_BASELINE__;
      return {
        renderer: before.renderer === window.__TUMBO_WORLD_RENDERER__,
        camera: before.camera === window.__TUMBO_WORLD_CAMERA__,
        controls: before.controls === window.__TUMBO_WORLD_CONTROLS__,
        owner: before.surface === window.__TUMBO_MUSIC_SURFACE__,
        panel: before.panel === document.getElementById('youtube-player-console'),
        root: before.root === window.__TUMBO_REALITY_ASSEMBLY__.getFeatureObject('youtube').root,
        neighbors: before.objects === JSON.stringify(window.__TUMBO_REALITY_ASSEMBLY__.getSnapshot().objects),
        neighborRoots: before.roots.every(([id, root]) => root === window.__TUMBO_REALITY_ASSEMBLY__.getFeatureObject(id)?.root),
      };
    });
    assert.ok(Object.values(continuity).every(Boolean), 'Renderer/object continuity: ' + JSON.stringify(continuity));

    setStage(device.name + ': owner reload');
    activePage = page;
    await back();
    await activate(panel.locator('[data-music-enter="studio"]'));
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect(panel.getByLabel('Private Studio note', {exact: true})).toHaveValue(privateNote + ' edited after sealing', {timeout: 60000});
    const reloaded = await page.evaluate(() => {
      const state = window.__TUMBO_MUSIC_SURFACE__.getSnapshot();
      return {identity: state.identity, queue: state.music.queue.length, favorites: state.music.favorites.length, playlists: state.music.playlists.length};
    });
    assert.deepEqual(reloaded, {identity, queue: 1, favorites: 1, playlists: 1});

    setStage(device.name + ': authority restart and revoked invitation replay');
    assert.equal((await command('restart')).restarted, true);
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect(panel.getByText('Protected interior locked', {exact: true})).toBeVisible({timeout: 60000});
    await expect(panel.getByLabel('Private Studio note', {exact: true})).toHaveCount(0);
    const fresh = await command('ticket');
    await page.goto(fresh.url, {waitUntil: 'domcontentloaded'});
    await expect(panel.getByText('Owner connected · local service', {exact: true})).toBeVisible({timeout: 60000});
    await activate(panel.locator('[data-music-enter="studio"]'));
    await expect(panel.getByLabel('Private Studio note', {exact: true})).toHaveValue(privateNote + ' edited after sealing');
    const persisted = await (await context.request.get(base + '/api/music/spaces/' + identity.objectId)).json();
    assert.deepEqual(persisted.relic, sealed);
    assert.equal(persisted.lineageId, identity.lineageId);
    const deniedContext = await browser.newContext(device);
    deniedContext.setDefaultTimeout(15000);
    const deniedPage = await deniedContext.newPage();
    await deniedPage.route('https://**', route => route.abort());
    deniedPage.on('pageerror', error => errors.push(error.message));
    await deniedPage.goto(invitation, {waitUntil: 'domcontentloaded'});
    await expect(deniedPage.locator('#youtube-player-console').getByText('Protected interior locked', {exact: true})).toBeVisible({timeout: 60000});
    await expect(deniedPage.getByRole('heading', {name: playlistName, exact: true})).toHaveCount(0);
    assert.equal(new URL(deniedPage.url()).hash, '');
    await deniedContext.close();
    assert.deepEqual(errors, [], 'Uncaught page errors');
    results.push({device: device.name, ownerOpenedMs, studioSaveMs, listenerOpenedMs, revokedRefreshMs, backControl, listenerReferenceHit, continuity, privateStateExcluded: true, signedRelicVerified: true, listenerBinding: true, revokedReadDenied: true, reloadPreserved: true, restartPreserved: true, revokedInvitationReplayDenied: true, authorizedSearchReached: true, pageErrors: errors});
    await context.close();
  }
  const report = {schema: 'matumbo.music-owner-listener-browser/1', passed: true, physicalDevice: false, providerPlayback: false, results};
  if (evidence) await writeFile(resolve(evidence, 'result.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  // Tickets are capabilities. Playwright may include a navigation URL in errors.
  const message = String(error.stack ?? error).replace(/music-ticket=[^\s"'<>]+/g, 'music-ticket=[redacted]');
  console.error(stage + '\n' + message);
  const surface = activePage && !activePage.isClosed() ? await activePage.evaluate(() => {
    const panel = document.getElementById('youtube-player-console');
    return {attached: panel?.dataset.lensSurfaceAttached, hidden: panel?.hidden, rect: panel?.getBoundingClientRect().toJSON(),
      shape:panel?.dataset.objectShape,profiled:panel?.dataset.profiledSurface,
      scroll:{x:scrollX,y:scrollY},
      ancestors:[...function*(element){for(let item=element;item;item=item.parentElement)yield item;}(panel)].map(item=>({id:item.id,className:item.className,scrollLeft:item.scrollLeft,scrollTop:item.scrollTop,overflow:getComputedStyle(item).overflow})),
      path: panel?.querySelector('[data-music-body]')?.dataset.musicPath,
      authority: panel?.querySelector('[data-music-authority-status]')?.textContent,
      feature: window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot?.().selectedId};
  }).catch(() => null) : null;
  const control = activeControl ? await activeControl.evaluate(element => ({rect:element.getBoundingClientRect().toJSON(),tag:element.tagName,label:element.getAttribute('aria-label')})).catch(() => null) : null;
  console.error(JSON.stringify(surface));
  if (evidence) {
    await writeFile(resolve(evidence, 'failure.json'), JSON.stringify({stage, error: message, surface, control, results}, null, 2) + '\n');
    await activePage?.screenshot({path:resolve(evidence,'failure.png'),mask:[activePage.locator('[data-studio-note]'),activePage.locator('[data-music-invitation]')],timeout:15000}).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  fixture.stdin.end();
  try {await bounded(new Promise(resolve => {if (fixture.exitCode !== null) resolve(); else fixture.once('exit', resolve);}), 'Fixture cleanup', 5000);}
  catch {fixture.kill('SIGKILL');}
}
