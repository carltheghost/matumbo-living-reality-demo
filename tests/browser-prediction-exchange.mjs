// Run with a local static checkout on 127.0.0.1:8123. No account or export required.
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.MATUMBO_NODE_DEPENDENCIES || import.meta.url)("playwright");

const base = new URL(process.env.MATUMBO_PREVIEW_URL || "http://127.0.0.1:8123/");
assert.equal(base.hostname, "127.0.0.1");
const browser = await chromium.launch({executablePath:process.env.MATUMBO_CHROMIUM || "/usr/bin/chromium",
  args:["--enable-unsafe-swiftshader"]});
const rows = Array.from({length:26}, (_,i) => ({
  home:"Test club " + (i+1), away:"Visiting club", league:"Test league", sport:i ? "soccer" : "baseball",
  startTime:"2026-12-16T00:00:00Z", probabilities:i ? [.5,.2,.3] : [.6,0,.4], allowsDraw:!!i,
  markets:[{question:"<img src=x onerror=alert()>", probability:.56}], risk:"Test uncertainty"
}));
const snapshot = gzipSync(JSON.stringify({now:Date.now(),leagues:[{rows}]})).toString("base64");
const file = '<script>window.executed=true</script><script id="snapshot" type="application/octet-stream">' + snapshot + '</script>';
const errors = [];
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}, reducedMotion:"reduce"});
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const req = route.request();
    if (req.method() !== "GET" || new URL(req.url()).origin !== base.origin) {
      errors.push(req.method() + " " + req.url());
      return route.abort();
    }
    if (req.url().endsWith("/forecast-board.html")) return route.fulfill({status:404});
    return route.continue();
  });
  await page.goto(new URL("src/render/exchange/index.html",base).href);
  await page.waitForSelector("#choose");
  await page.waitForSelector("canvas[data-engine]");
  await page.locator("canvas").press("Enter");
  assert.equal(await page.inputValue("#open"),"100");
  await page.click("#spin");
  assert.equal(await page.getAttribute("#spin","aria-pressed"),"true");
  await page.click("#reset");
  assert.equal(await page.inputValue("#open"),"0");
  assert.equal(await page.getAttribute("#spin","aria-pressed"),"false");
  await page.click(".intro [data-mode]");
  assert.ok(await page.isVisible("#back"));
  await page.keyboard.press("Escape");
  await page.click("#next");
  assert.equal(await page.locator(".tile small").first().textContent(),"08");
  await page.click("#prev");
  await page.click("#collection [data-gallery]");
  assert.equal(await page.locator("dialog .tile").count(),15);
  await page.keyboard.press("Escape");
  for (const width of [1280,960,768,390,320]) {
    await page.setViewportSize({width,height:width===1280 ? 720 : 844});
    assert.ok(await page.evaluate(() => {
      const rail = document.querySelector("#rail");
      const last = rail.lastElementChild.getBoundingClientRect();
      return document.body.scrollWidth <= innerWidth && last.right <= innerWidth &&
        rail.scrollWidth <= rail.clientWidth + 1 && (innerWidth !== 1280 ||
        document.querySelector("#collection").getBoundingClientRect().bottom <= innerHeight);
    }),"Overflow at " + width);
  }
  await page.click(".gold");
  await page.click("#choose");
  await page.setInputFiles("dialog input", {name:"forecast-board.html",mimeType:"text/html",buffer:Buffer.from(file)});
  await page.waitForSelector("tbody tr");
  assert.equal(await page.locator("tbody tr").count(),12);
  assert.equal(await page.locator("tbody tr:first-child td:nth-child(3)").textContent(),"—");
  assert.equal(await page.evaluate(() => Boolean(window.executed || document.querySelector("article img"))),false);
  await page.click("#newer");
  assert.match(await page.innerText("#pager"),/Page 2 of 3/);
  await page.selectOption("select","soccer");
  await page.fill("input[type=search]","club 25");
  assert.equal(await page.locator("tbody tr").count(),1);
  await page.click("tbody button");
  assert.match(await page.innerText("article"),/Test club 25/);
  assert.match(await page.innerText("article"),/56.0%/);
  await page.fill("input[type=search]","no fixture");
  assert.match(await page.innerText("article"),/No matching/);
  assert.deepEqual(errors,[]);
  console.log("Exchange browser checks passed");
} finally {
  await browser.close();
}
