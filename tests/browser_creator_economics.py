"""Actual app: native Creator owner, reviewed design, local compute and canonical reload."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json, os, threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get('VIVO_BROWSER_EVIDENCE', ROOT / 'artifacts' / 'creator-economics'))
OUT.mkdir(parents=True, exist_ok=True)

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/?feature=nft-atelier'
report = {'url': url, 'checks': []}
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for mobile in (False, True):
            context = browser.new_context(viewport={'width': 390 if mobile else 1440, 'height': 844 if mobile else 1000}, has_touch=mobile, is_mobile=mobile, reduced_motion='reduce')
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.add_init_script(r'''(()=>{
                const entries=[],known=new WeakMap(),original=HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext=function(type,...args){
                    const value=original.call(this,type,...args);
                    if(value&&/^(webgl2?|experimental-webgl)$/.test(type)&&!known.has(this)){
                        const stack=new Error('context owner').stack;
                        const entry={canvas:this,lost:0,mainOwner:/\/src\/main\.js/.test(stack)&&!/\/src\/(?:render|domains)\//.test(stack),
                            creatorOwner:/\/src\/render\/(?:ourplace-economy|ourplace-finance|creator-economy-tools|creator-scene-adapter)\.js/.test(stack)};
                        known.set(this,entry);entries.push(entry);this.addEventListener('webglcontextlost',()=>entry.lost++);
                    }
                    return value;
                };
                window.creatorContextAudit=()=>entries.map((entry,index)=>({index,mainOwner:entry.mainOwner,
                    creatorOwner:entry.creatorOwner,lost:entry.lost,connected:entry.canvas.isConnected}));
            })();''')
            page.goto(url, wait_until='domcontentloaded', timeout=60000)
            page.wait_for_function('!!window.__TUMBO_ECONOMIC_RUNTIME__ && typeof window.__TUMBO_REALITY_ASSEMBLY__?.applyCreatorDesign === "function"', timeout=60000)
            host = page.locator('#nft-atelier-console')
            host.locator('[data-creator-economy-tools] > summary').click()
            tools = host.locator('#ourplace-economy')
            tools.wait_for(state='visible')
            before = page.evaluate('({contexts:creatorContextAudit(),policy:__TUMBO_ECONOMIC_RUNTIME__.snapshot().supplyPolicy})')
            page.evaluate('window.__creatorLedger=__TUMBO_ECONOMIC_RUNTIME__.kernel.engine.ledger')
            request = tools.locator('[data-design-request]')
            request.fill('green; compact; reduced motion; selected object wave')
            count = page.evaluate('__creatorLedger.journalCount()')
            tools.locator('[data-ourplace-action="design-preview"]').press('Enter')
            assert page.evaluate('__creatorLedger.journalCount()') == count
            apply = tools.locator('[data-ourplace-action="design-apply"]')
            if mobile:
                apply.tap()
            else:
                apply.press('Enter')
            page.wait_for_function('__TUMBO_REALITY_ASSEMBLY__.getCreatorDesign()?.palette.accent === "#56d6aa"')
            assert page.evaluate('__creatorLedger.journalCount()') == count
            assert page.evaluate('__TUMBO_ECONOMIC_RUNTIME__.kernel.engine.ledger===__creatorLedger')
            tools.locator('[data-design-title]').fill('Reviewed browser design')
            tools.locator('[data-ourplace-action="design-publish"]').click()
            page.wait_for_function('__TUMBO_ECONOMIC_RUNTIME__.creator.snapshot().designs.length===1')
            tools.get_by_text('Fund local rehearsal balances', exact=True).click()
            tools.locator('[data-ourplace-action="fund-token"]').click()
            tools.locator('[data-ourplace-action="fund-credits"]').click()
            tools.locator('[data-ourplace-action="fund-rewards"]').click()
            tools.locator('[data-ourplace-actor]').select_option('u:visitor')
            tools.locator('[data-ourplace-action="design-adopt"]').click()
            page.wait_for_function('__TUMBO_ECONOMIC_RUNTIME__.creator.snapshot().entitlements.length===1')
            tools.locator('[data-ourplace-action="creator-settle"]').click()
            page.wait_for_function('__TUMBO_ECONOMIC_RUNTIME__.creator.snapshot().entitlements[0]?.state==="paid"')
            tools.locator('[data-ourplace-tab="compute"]').click()
            tools.locator('[data-ourplace-action="compute-run"]').click()
            page.wait_for_function('__TUMBO_ECONOMIC_RUNTIME__.compute.snapshot().jobs[0]?.status==="completed-awaiting-billing"')
            assert page.evaluate('__TUMBO_ECONOMIC_RUNTIME__.account.snapshot().reservedUsd') == 0.05
            tools.locator('[data-ourplace-action="compute-reconcile"]').click()
            tools.locator('[data-ourplace-action="compute-claim"]').click()
            page.wait_for_function('__TUMBO_ECONOMIC_RUNTIME__.compute.snapshot().claims.length===1')
            tools.locator('[data-ourplace-tab="proof"]').click()
            tools.locator('[data-ourplace-action="proof-verify"]').click()
            proof = json.loads(tools.locator('[data-economic-proof]').inner_text())
            assert proof['conserved'] is True and proof['externalAnchor'] is None
            page.wait_for_function('''()=>{try{
                const saved=JSON.parse(localStorage.getItem('matumbo.ourplace.economic-runtime.v1'));
                return saved?.kernel.eventRoot===__TUMBO_ECONOMIC_RUNTIME__.snapshot().eventRoot;
            }catch{return false}}''')
            checkpoint = page.evaluate('''(()=>{const r=__TUMBO_ECONOMIC_RUNTIME__;return {
                eventRoot:r.snapshot().eventRoot,receipts:r.kernel.engine.ledger._journals.filter(row=>row.links?.economicKernel).map(row=>({key:row.idempotencyKey,hash:row.hash})),
                account:r.account.snapshot(),design:r.designSession.snapshot(),creator:r.creator.snapshot(),
                contexts:creatorContextAudit(),ledgerSame:r.kernel.engine.ledger===__creatorLedger,
                webAccount:__TUMBO_WEB_AI__.getComputeEconomySnapshot().account,
                creatorCanvasCount:document.querySelectorAll('#ourplace-economy canvas').length};})()''')
            report['checks'].append({'mobile': mobile, 'before': before, 'checkpoint': checkpoint, 'errors': errors})
            assert checkpoint['ledgerSame'] and checkpoint['creatorCanvasCount'] == 0
            assert checkpoint['account'] == checkpoint['webAccount']
            assert checkpoint['account']['balanceUsd'] == 9.98 and checkpoint['account']['reservedUsd'] == 0
            mains_before = [entry for entry in before['contexts'] if entry['mainOwner']]
            mains_after = [entry for entry in checkpoint['contexts'] if entry['mainOwner']]
            assert len(mains_before) == len(mains_after) == 1 and mains_before == mains_after
            assert not any(entry['creatorOwner'] for entry in checkpoint['contexts'])
            assert before['policy']['intendedMaximum']['wholeTumbo'] == '40000000000000'
            page.screenshot(path=str(OUT / ('phone-before-reload.png' if mobile else 'desktop-before-reload.png')), timeout=60000)
            page.reload(wait_until='domcontentloaded')
            page.wait_for_function('window.__TUMBO_ECONOMIC_RUNTIME__?.snapshot().restoreStatus==="restored-validated-local-bundle"', timeout=60000)
            restored = page.evaluate('''(()=>{const r=__TUMBO_ECONOMIC_RUNTIME__;return {
                eventRoot:r.snapshot().eventRoot,receipts:r.kernel.engine.ledger._journals.filter(row=>row.links?.economicKernel).map(row=>({key:row.idempotencyKey,hash:row.hash})),
                account:r.account.snapshot(),creator:r.creator.snapshot(),design:r.designSession.snapshot(),
                nativeDesign:__TUMBO_REALITY_ASSEMBLY__.getCreatorDesign(),valid:r.kernel.engine.ledger.verifyChain().ok};})()''')
            for key in ('eventRoot', 'receipts', 'account', 'creator', 'design'):
                assert restored[key] == checkpoint[key], (key, restored[key], checkpoint[key])
            assert restored['valid'] and restored['nativeDesign']['palette']['accent'] == '#56d6aa'
            host.locator('[data-creator-economy-tools] > summary').click()
            host.locator('[data-ourplace-action="design-fresh"]').click()
            page.wait_for_function('__TUMBO_REALITY_ASSEMBLY__.getCreatorDesign()===null')
            assert page.evaluate('__TUMBO_ECONOMIC_RUNTIME__.designSession.snapshot().provenance.kind') == 'fresh'
            assert not errors, errors
            report['checks'][-1].update({'restored': restored, 'reset': True, 'passed': True})
            page.screenshot(path=str(OUT / ('phone.png' if mobile else 'desktop.png')), timeout=60000)
            context.close()
        browser.close()
except Exception as error:
    report['error'] = str(error)
    raise
finally:
    (OUT / 'report.json').write_text(json.dumps(report, indent=2))
    server.shutdown()
    server.server_close()
