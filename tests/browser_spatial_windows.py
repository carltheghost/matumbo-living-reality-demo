"""Real-DOM component acceptance for current window and tab owners; no 3D engine stub."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json, os, threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get('VIVO_BROWSER_EVIDENCE', ROOT / 'artifacts' / 'spatial-windows'))
OUT.mkdir(parents=True, exist_ok=True)
HTML = '''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;background:#07121f;color:#eef6ff;font:14px system-ui}aside{box-sizing:border-box;position:fixed;width:360px;height:300px;background:#102737;border:1px solid #6699bb;border-radius:12px;padding:8px}#alpha{left:60px;top:80px}#beta{left:470px;top:120px}#pinned{left:20px;top:20px;width:190px;height:42px}button,select{min-height:44px}
@media(max-width:700px){aside{width:300px;height:240px;left:12px!important;top:70px!important}#pinned{top:10px!important;height:44px}}
</style></head><body><aside id="alpha" aria-label="Alpha"><h2>Alpha</h2><button>Alpha contents</button></aside><aside id="beta" aria-label="Beta"><h2>Beta</h2><button>Beta contents</button></aside><aside id="pinned" aria-label="Pinned" data-lens-surface-attached="true">Pinned object contents</aside><script type="module">
import {mountCenteredSurfaces} from '/src/render/centered-surfaces.js';
import {TabEngine} from '/src/render/tab-engine.js';
window.engine=new TabEngine({root:document.body,document,autoDetect:false,mode:innerWidth<=700?'phone':'desktop'});
for(const id of ['alpha','beta','pinned']){const node=document.getElementById(id);engine.registerTab({id,title:id,node,adoptNode:false,pinned:id==='pinned',open:()=>{node.hidden=false},close:()=>{node.hidden=true}});engine.activate(id)}
window.destroyWindows=mountCenteredSurfaces(document,window);window.ready=true;
</script></body></html>'''

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
report = {'kind': 'real-DOM component acceptance', 'checks': []}
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for mobile in (False, True):
            context = browser.new_context(viewport={'width': 390 if mobile else 1280, 'height': 844 if mobile else 900}, has_touch=mobile, is_mobile=mobile, reduced_motion='reduce')
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/__spatial-window-test__', lambda route: route.fulfill(content_type='text/html', body=HTML))
            page.goto(f'http://127.0.0.1:{server.server_port}/__spatial-window-test__')
            page.wait_for_function('window.ready===true')
            if mobile:
                assert page.locator('.surface-grip').count() == 0
                page.locator('#tl-chip-alpha').tap()
                assert page.evaluate('engine.getActiveIds()') == ['pinned', 'alpha']
                page.get_by_role('button', name='Close alpha', exact=True).tap()
                assert page.evaluate('engine.getActiveIds()') == ['pinned']
                assert page.locator('#pinned').is_visible()
            else:
                page.wait_for_function("document.querySelector('#alpha').dataset.compact==='true'")
                neighbor = page.locator('#beta').evaluate('(el)=>el.style.transform')
                alpha = page.locator('#alpha')
                alpha.locator('.surface-grip-toggle').press('Enter')
                assert alpha.get_attribute('data-compact') is None
                resize = alpha.locator('[data-dir=se]')
                width = alpha.evaluate('(el)=>parseFloat(el.style.width)')
                resize.press('ArrowRight')
                assert alpha.evaluate('(el)=>parseFloat(el.style.width)') == width + 10
                alpha.locator('.surface-grip-arrange').select_option('left')
                placement = alpha.evaluate('''(el)=>{
                    const transform = getComputedStyle(el).transform;
                    const matrix = new DOMMatrixReadOnly(transform);
                    const bounds = el.getBoundingClientRect();
                    return {inline:el.style.transform,transform,x:matrix.m41,y:matrix.m42,
                        left:bounds.left,top:bounds.top,width:bounds.width,height:bounds.height,
                        arrangement:el.querySelector('.surface-grip-arrange').value};
                }''')
                report['leftPlacement'] = placement
                # CSSOM serializes numeric CSS values (18.0px can become 18px).
                # Assert the actual rendered 18px gutter, not its text spelling.
                assert placement['arrangement'] == 'left', placement
                assert abs(placement['x'] - 18) < 0.1, placement
                assert abs(placement['left'] - 18) < 0.1, placement
                assert abs(placement['top'] - (900 - placement['height']) / 2) < 0.1, placement
                assert page.locator('#beta').evaluate('(el)=>el.style.transform') == neighbor
                assert alpha.locator('.surface-mini-cube').evaluate('(el)=>getComputedStyle(el).animationName') == 'none'
                page.get_by_role('button', name='Close alpha', exact=True).press('Enter')
                assert page.evaluate('engine.getActiveIds()') == ['beta', 'pinned']
                assert page.locator('#beta').is_visible() and page.locator('#pinned').is_visible()
                page.locator('#tl-chip-alpha').press('Enter')
                assert alpha.evaluate('(el)=>parseFloat(el.style.width)') == width + 10
                page.evaluate("document.dispatchEvent(new CustomEvent('matumbo:reality-lens-surface-attachment',{detail:{panelId:'alpha',attached:true}}));document.getElementById('alpha').style.transform='translate3d(10px,20px,30px)'")
                assert alpha.locator('.surface-grip').count() == 0
                owned = alpha.evaluate('(el)=>el.style.transform')
                page.set_viewport_size({'width': 1200, 'height': 850})
                assert alpha.evaluate('(el)=>el.style.transform') == owned
                page.evaluate("const el=document.createElement('aside');el.id='late';el.textContent='Late contents';el.style.left='500px';el.style.top='200px';document.body.append(el)")
                page.wait_for_function("document.querySelector('#late')?.dataset.panelSpace==='managed'")
                assert page.locator('#late > .surface-grip').count() == 1
            assert not errors, errors
            page.screenshot(path=str(OUT / ('phone.png' if mobile else 'desktop.png')))
            report['checks'].append({'mobile': mobile, 'active': page.evaluate('engine.getActiveIds()'), 'errors': errors, 'passed': True})
            context.close()
        browser.close()
except Exception as error:
    report['error'] = str(error)
    raise
finally:
    (OUT / 'report.json').write_text(json.dumps(report, indent=2))
    server.shutdown()
    server.server_close()
