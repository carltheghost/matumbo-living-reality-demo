// Current app owner proof: desktop + touch/reduced-motion. All providers are
// intercepted or unavailable; this test never signs in, infers, or uses a mic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const require = createRequire(process.env.MATUMBO_NODE_DEPENDENCIES ?? new URL('../package.json', import.meta.url));
const { chromium } = require('playwright');
const base = new URL(process.env.MATUMBO_PREVIEW_URL ?? 'http://127.0.0.1:8123/index.html');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'loopback preview only');
const output = resolve(process.env.MATUMBO_BROWSER_EVIDENCE_DIR ?? 'browser-evidence/conversation-owners');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.MATUMBO_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MATUMBO_CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
const report = { fixtureProviders: true, externalInference: false, microphoneRequested: false, devices: [] };
const waitForOwners = page => page.waitForFunction(() =>
  window.__MATUMBO_RUNTIME__?.getState?.() === 'ready'
  && window.__TUMBO_ROOM_SPACES__?.exportConversations
  && window.__TUMBO_WEB_AI__?.getGptSnapshot
  && window.__TUMBO_FEATURE_NAVIGATOR__
  && window.__TUMBO_WORLD_RENDERER__?.domElement?.isConnected,
null, { timeout: 90000 });
try {
  for (const device of [
    { name: 'desktop', viewport: { width: 1365, height: 900 }, isMobile: false, hasTouch: false, reducedMotion: 'no-preference' },
    { name: 'phone-reduced-motion', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' },
  ]) {
    const { name: _deviceName, ...contextOptions } = device;
    const context = await browser.newContext(contextOptions);
    const activate = locator => device.hasTouch ? locator.tap() : locator.click();
    const page = await context.newPage();
    const errors = [], providerRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (/\/api\/(gpt|nvidia)\//.test(new URL(request.url()).pathname)) providerRequests.push({ method: request.method(), path: new URL(request.url()).pathname });
    });
    await page.route('https://**', route => route.abort());
    await page.route('**/api/gpt/status', route => route.fulfill({ json: {
      service: 'matumbo-gpt-bridge', version: 1, credentialsInBrowser: false, credentialStorage: 'session_only',
      chatgpt: { state: 'signed_out', planUsage: false, authAvailable: true, dependencyState: 'ready', activeAccountId: null, accounts: [] },
      openai: { state: 'key_needed', model: 'fixture-only' }, models: [],
    } }));
    await page.route('**/api/gpt/sign-in', route => route.abort());
    await page.route('**/api/gpt/chat', route => route.abort());
    await page.route('**/api/nvidia/chat', route => route.abort());
    const target = new URL(base); target.searchParams.set('feature', 'rooms');
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForOwners(page);
    const roomName = `Owner proof ${device.name}`, message = `Saved local conversation for ${device.name}`;
    await activate(page.getByText('Create your own local room', { exact: true }));
    await page.getByLabel('New room name', { exact: true }).fill(roomName);
    await activate(page.getByRole('button', { name: 'Create local room', exact: true }));
    await page.getByLabel('Message this local room', { exact: true }).fill(message);
    await activate(page.getByRole('button', { name: 'Save local message', exact: true }));
    await activate(page.getByRole('button', { name: 'Leave room', exact: true }));
    assert.equal(await page.getByRole('button', { name: 'Save local message', exact: true }).isDisabled(), true);
    await activate(page.getByRole('button', { name: 'Enter selected room', exact: true }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForOwners(page);
    await page.waitForFunction(expected => window.__TUMBO_ROOM_SPACES__?.exportConversations?.().messages.some(row => row.text === expected), message, { timeout: 90000 });
    assert.equal(await page.locator('[data-room-conversations=true]').count(), 1);
    await page.evaluate(() => {
      window.__OWNER_PROOF_RENDERER__ = window.__TUMBO_WORLD_RENDERER__;
      window.__TUMBO_FEATURE_NAVIGATOR__.select('web-ai', 'button');
      window.__TUMBO_FEATURE_NAVIGATOR__.close();
    });
    const webTab = page.getByRole('tab', { name: 'WEB', exact: true });
    await webTab.focus(); await page.keyboard.press('End');
    assert.equal(await page.getByRole('tab', { name: 'MY GPT', exact: true }).getAttribute('aria-selected'), 'true');
    await page.waitForFunction(() => window.__TUMBO_WEB_AI__.getGptSnapshot().connected === false);
    // An empty composer is disabled even for a connected provider. A real
    // draft proves that signed-out navigation has not enabled inference.
    await page.getByLabel('Message My GPT', { exact: true }).fill('Keep this draft local until I connect a provider.');
    assert.equal(await page.getByRole('button', { name: 'Send message', exact: true }).isDisabled(), true);
    await activate(page.getByRole('tab', { name: 'AI HELP', exact: true }));
    await activate(page.getByRole('button', { name: 'API connections', exact: true }));
    assert.equal(await page.locator('#web-ai-console #api-connections-panel[data-embedded=true]').isVisible(), true);
    await activate(page.getByRole('button', { name: 'Open API setup', exact: true }));
    assert.equal(await page.getByRole('button', { name: 'OpenAI API', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-my-gpt=true]').count(), 1);
    await activate(page.getByRole('tab', { name: 'COMPUTE', exact: true }));
    assert.equal(await page.locator('[data-panel=economy]').isVisible(), true);
    const layout = await page.evaluate(() => {
      const renderer = window.__TUMBO_WORLD_RENDERER__;
      return { rendererConnected: renderer?.domElement?.isConnected === true, sameRenderer: renderer === window.__OWNER_PROOF_RENDERER__, width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        calls: renderer?.info?.render?.calls ?? null, triangles: renderer?.info?.render?.triangles ?? null,
        roomCount: window.__TUMBO_ROOM_SPACES__.getSnapshot().conversationWorkspace.roomCount };
    });
    assert.equal(layout.rendererConnected, true);
    assert.equal(layout.sameRenderer, true);
    assert.ok(layout.scrollWidth <= layout.width + 1, 'owner controls do not overflow the phone viewport');
    assert.ok(providerRequests.every(request => request.method === 'GET'), 'no provider action from navigation or checks');
    assert.deepEqual(errors, []);
    await page.screenshot({ path: resolve(output, `${device.name}.png`), timeout: 60000 });
    report.devices.push({ device, layout, persistedRoom: true, keyboardTabs: true, originalComputeOwner: true, providerRequests, pageErrors: errors });
    await context.close();
  }
} finally {
  await browser.close();
  await writeFile(resolve(output, 'result.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
