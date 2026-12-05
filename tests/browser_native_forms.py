"""Native named forms: real existing renderer, live controls, keyboard and touch.

Uses only local view actions. No provider connection, camera or economic action.
"""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json, os, threading
from playwright.sync_api import expect, sync_playwright
from browser_proof_diagnostics import browser_failure_evidence

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get('VIVO_NATIVE_FORM_EVIDENCE', ROOT / 'artifacts' / 'native-forms'))
OUT.mkdir(parents=True, exist_ok=True)
SHAPES = ('triangular-prism', 'torus', 'octahedron')

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/?feature=web-ai'
report = {'url': url, 'providerActions': False, 'checks': []}
page = None
errors = []

try:
    with sync_playwright() as p, browser_failure_evidence(report, OUT, lambda: page,
            selectors=['#reality-assembly', '#reality-assembly [data-clean]', '#reality-assembly .assembly-inspector',
                       '#reality-assembly .assembly-inspector-body', '#reality-assembly [data-tab-shape]', '#web-ai-console'],
            errors=lambda: errors):
        browser = p.chromium.launch(headless=True, args=['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for mobile in (False, True):
            mode = 'phone' if mobile else 'desktop'
            context = browser.new_context(viewport={'width': 390 if mobile else 1440, 'height': 844 if mobile else 1000},
                                          has_touch=mobile, is_mobile=mobile, reduced_motion='reduce')
            page = context.new_page()
            errors, console_errors, provider_posts = [], [], []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda message: console_errors.append(message.text) if message.type == 'error' else None)
            page.on('request', lambda request: provider_posts.append(request.url) if request.method != 'GET' and '/api/' in request.url else None)
            page.route('https://**', lambda route: route.abort())
            report['active'] = {'mode': mode, 'stage': 'ready'}
            page.goto(url, wait_until='domcontentloaded', timeout=60000)
            page.wait_for_function('''()=>window.__MATUMBO_RUNTIME__?.getState?.()==='ready'
                && window.__TUMBO_WORLD_RENDERER__?.domElement?.isConnected
                && window.__TUMBO_REALITY_ASSEMBLY__?.getFeatureObject('web-ai')
                && document.querySelector('#web-ai-console[data-lens-surface-attached=true]')''', timeout=90000)
            page.evaluate('''()=>{
                window.__NATIVE_FORM_OWNER__={renderer:__TUMBO_WORLD_RENDERER__,web:__TUMBO_WEB_AI__,
                    panel:document.getElementById('web-ai-console'),
                    root:__TUMBO_REALITY_ASSEMBLY__.getFeatureObject('web-ai').root};
            }''')

            def activate(locator):
                if mobile:
                    locator.tap()
                else:
                    locator.scroll_into_view_if_needed()
                    locator.focus()
                    locator.press('Enter')

            def show_inspector(visible):
                toggle = page.locator('#reality-assembly [data-clean]')
                expected = 'true' if visible else 'false'
                before = toggle.get_attribute('aria-pressed')
                if before != expected:
                    activate(toggle)
                report.setdefault('inspectorActions', []).append({'mode': mode, 'shape': shape,
                    'requestedVisible': visible, 'before': before, 'after': toggle.get_attribute('aria-pressed')})
                expect(toggle).to_have_attribute('aria-pressed', expected)
                if visible:
                    inspector = page.locator('#reality-assembly .assembly-inspector')
                    expect(inspector).to_have_attribute('data-controller-owned', 'reality-inspector')
                    expect(inspector).not_to_have_attribute('data-panel-space', 'managed')
                    # A minimized inspector has its own visible disclosure.
                    fold = page.locator('#reality-assembly [data-fold-inspector]')
                    if fold.get_attribute('aria-expanded') == 'false':
                        activate(fold)
                    expect(fold).to_have_attribute('aria-expanded', 'true')

            for shape in SHAPES:
                report['active'] = {'mode': mode, 'shape': shape, 'stage': 'choose-shape'}
                show_inspector(True)
                chooser = page.locator('#reality-assembly [data-tab-shape]')
                chooser.wait_for(state='visible')
                chooser.select_option(shape)
                page.wait_for_function('''shape=>{
                    const assembly=__TUMBO_REALITY_ASSEMBLY__,panel=document.getElementById('web-ai-console');
                    return assembly.getSnapshot().objects.find(row=>row.id==='web-ai')?.shape===shape
                      && panel.dataset.objectShape===shape && panel.dataset.nativeReadingFacet==='true';
                }''', arg=shape, timeout=30000)
                show_inspector(False)
                panel = page.locator('#web-ai-console[data-lens-surface-attached=true]')
                report['active']['stage'] = 'live-control'
                # Native keyboard activation on desktop and a physical touch
                # hit on phone must reach the same owner through the CSS3D skin.
                compute = panel.get_by_role('tab', name='COMPUTE', exact=True)
                activate(compute)
                page.wait_for_function('__TUMBO_WEB_AI__.getSnapshot().tab==="economy"')
                activate(panel.get_by_role('tab', name='WEB', exact=True))
                page.wait_for_function('__TUMBO_WEB_AI__.getSnapshot().tab==="web"')
                note = f'Local {mode} note on {shape}'
                panel.get_by_label('Your task note', exact=True).fill(note)
                assert page.evaluate('__TUMBO_WEB_AI__.getSnapshot().noteLength') == len(note)
                # Return a real action to the visible part of the small reading
                # facet, then inspect its hit target without changing geometry.
                web = panel.get_by_role('tab', name='WEB', exact=True)
                web.scroll_into_view_if_needed()
                state = page.evaluate('''()=>{
                    const old=__NATIVE_FORM_OWNER__,assembly=__TUMBO_REALITY_ASSEMBLY__,feature=assembly.getFeatureObject('web-ai');
                    const panel=document.getElementById('web-ai-console'),button=panel.querySelector('[data-tab=web]');
                    const rect=panel.getBoundingClientRect(),buttonRect=button.getBoundingClientRect();
                    const hit=document.elementFromPoint(buttonRect.x+buttonRect.width/2,buttonRect.y+buttonRect.height/2);
                    const bodies=[];feature.root.traverse(object=>{if(object.name?.includes('/spatial-tab/'))bodies.push(object);});
                    const body=bodies[0],positions=body?.geometry.getAttribute('position');
                    return {shape:feature.shape,bodyShape:body?.geometry.userData.nativeForm,bodyCount:bodies.length,
                        sameRenderer:old.renderer===__TUMBO_WORLD_RENDERER__,rendererConnected:__TUMBO_WORLD_RENDERER__.domElement.isConnected,
                        sameOwner:old.web===__TUMBO_WEB_AI__,sameRoot:old.root===feature.root,samePanel:old.panel===panel,
                        nativeFacet:panel.dataset.nativeReadingFacet,bodyVertexCount:positions?.count,
                        finiteVertices:!!positions&&[...positions.array].every(Number.isFinite),
                        rect:rect.toJSON(),control:buttonRect.toJSON(),hit:hit===button||button.contains(hit),
                        overflow:panel.scrollWidth>panel.clientWidth+1,viewport:{width:innerWidth,height:innerHeight},
                        rendererCalls:__TUMBO_WORLD_RENDERER__.info.render.calls};
                }''')
                entry = {'mode': mode, 'state': state, 'pageErrors': errors.copy(), 'consoleErrors': console_errors.copy(), 'screenshotPending': True}
                report['checks'].append(entry)
                # Persist diagnostic facts before any acceptance assertion.
                (OUT / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf8')
                assert state['shape'] == state['bodyShape'] == shape
                assert state['bodyCount'] == 1 and state['finiteVertices'] and state['bodyVertexCount'] < 1300
                assert state['sameRenderer'] and state['rendererConnected'] and state['sameOwner'] and state['sameRoot'] and state['samePanel']
                assert state['nativeFacet'] == 'true' and state['hit']
                assert state['control']['height'] >= 42 and state['control']['width'] >= 42
                assert not state['overflow'], state
                assert state['rect']['left'] >= -1 and state['rect']['right'] <= state['viewport']['width'] + 1
                assert state['rect']['top'] >= -1 and state['rect']['bottom'] <= state['viewport']['height'] + 1
                assert not errors and not provider_posts, (errors, provider_posts)
                assert not any('Computed radius is NaN' in error or '[original-seal] world registration failed' in error for error in console_errors), console_errors
                page.screenshot(path=str(OUT / f'{mode}-{shape}.png'), timeout=60000)
                entry.update({'screenshotPending': False, 'passed': True})
            context.close()
        browser.close()
except Exception as error:
    report['failure'] = str(error)
    raise
finally:
    (OUT / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    server.shutdown()
    server.server_close()
