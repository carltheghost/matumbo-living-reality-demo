"""Native browser acceptance for the protected Reality Assembly composition.

The UI is driven only through mouse/touch/keyboard input. Browser JavaScript
evaluations observe state, focus, hit targets and projections; none assign
application data, dispatch DOM events, change the camera or invoke app actions.
Synthetic canonical changes/revocations occur on the Python authority object.
"""
from __future__ import annotations

import json
import os
import pathlib
import sys
import time

PARENT_A, CHILD, PARENT_B = ('obj_' + char * 32 for char in 'abc')
NEIGHBOR, PINNED = 'fixture-neighbor', 'fixture-pinned'
MARKERS = {oid: 'SYNTHETIC_PROTECTED_RENDERER_' + name
           for oid, name in zip((PARENT_A, CHILD, PARENT_B), ('PARENT_A', 'CHILD', 'PARENT_B'))}
LABELS = {PARENT_A: 'Parent A', CHILD: 'Nested child', PARENT_B: 'Parent B',
          NEIGHBOR: 'Ordinary neighbor', PINNED: 'Pinned companion'}

HIT = r"""elements => {
  if(elements.length !== 1)return null;
  const el=elements[0],r=el.getBoundingClientRect(),style=getComputedStyle(el);
  if(!el.isConnected||el.closest('[hidden],[inert]')||el.matches(':disabled')||
     style.display==='none'||style.visibility!=='visible'||r.width<4||r.height<4)return null;
  for(const yf of [.5,.25,.75])for(const xf of [.5,.25,.75]){
    const x=r.left+r.width*xf,y=r.top+r.height*yf;
    if(x<2||y<2||x>=innerWidth-2||y>=innerHeight-2)continue;
    const hit=document.elementFromPoint(x,y);
    if(hit===el||el.contains(hit))return {x,y,width:r.width,height:r.height};
  }
  return null;
}"""

TAB_ROUTE = r"""elements => {
  if(elements.length!==1)throw Error('Exact native keyboard target required');
  const target=elements[0],active=document.activeElement;
  if(target===active)return {reached:true};
  const candidates=[...document.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex]')]
    .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[hidden],[inert]')&&
      el.getClientRects().length&&getComputedStyle(el).visibility==='visible'&&
      (!el.closest('details:not([open])')||el===el.closest('details:not([open])').querySelector('summary')))
    .map((el,index)=>({el,index,order:el.tabIndex>0?el.tabIndex:Infinity}))
    .sort((a,b)=>a.order-b.order||a.index-b.index).map(x=>x.el);
  const from=candidates.indexOf(active),to=candidates.indexOf(target),n=candidates.length;
  if(to<0)return {unreachable:true};
  if(from<0)return {reached:false,key:'Tab',count:1};
  const forward=(to-from+n)%n,backward=(from-to+n)%n;
  return {reached:false,key:backward<forward?'Shift+Tab':'Tab',count:Math.min(4,backward<forward?backward:forward)};
}"""


def browser_checks(server, ca, out, receipt):
    """Run three isolated device contexts; preserve every observed partial result."""
    if sys.flags.optimize:
        raise RuntimeError('Acceptance assertions must not be disabled')
    out = pathlib.Path(out)
    base = sys.modules.get('matumbo_base_protected_acceptance')
    if base is None:
        raise RuntimeError('Run this driver through the protected-renderer fixture runner')

    def block(reason):
        receipt.update(browser_status='BLOCKED', status='BLOCKED', browser_blocker=reason)
        raise RuntimeError(reason)

    if os.environ.get('MATUMBO_DISPOSABLE_BROWSER_RUNNER') != '1':
        block('Browser fixture requires an explicitly disposable browser runner')
    if hasattr(os, 'geteuid') and os.geteuid() == 0:
        block('Browser fixture requires a non-root user')
    executable = os.environ.get('MATUMBO_CHROMIUM_EXECUTABLE')
    if executable and (not pathlib.Path(executable).is_file() or not os.access(executable, os.X_OK)):
        block('Configured installed sandboxed browser executable is unavailable')
    try:
        from playwright.sync_api import sync_playwright, expect
    except ImportError:
        block('The native Playwright browser driver is not installed')

    # This is the same temporary CA trust owner as the original accepted gate.
    # No certificate-error bypass, sandbox disabling or policy change is used.
    with base.temporary_browser_trust(ca), sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(
                headless=True, chromium_sandbox=True,
                args=['--enable-unsafe-swiftshader'],
                **({'executable_path': executable} if executable else {}))
        except Exception as error:
            message = str(error)
            if any(term in message for term in ("Executable doesn't exist", 'ERR_BLOCKED_BY_ADMINISTRATOR',
                                                 'No usable sandbox', 'Operation not permitted')):
                block('Native browser launch blocked by the installed browser or sandbox policy')
            raise
        receipt['browser'] = browser.version
        try:
            # Exercise the stricter focus and touch paths first; every mode is
            # still required for this combined gate to pass.
            for mode in ('desktop-keyboard', 'touch-reduced-motion', 'desktop-mouse'):
                _run_device(server, browser, mode, out, receipt, expect)
        finally:
            browser.close()


def _run_device(server, browser, mode, out, receipt, expect):
    mobile, keyboard = mode.startswith('touch'), mode.endswith('keyboard')
    server.release_read()
    server.move_child(PARENT_A)
    run = {'mode': mode, 'status': 'RUNNING', 'checks': [], 'actions': [],
           'screenshots': [], 'page_errors': [], 'unexpected_requests': []}
    receipt['runs'].append(run)
    journal = out / (mode + '-progress.jsonl')
    if journal.exists():
        raise RuntimeError('Refuse to overwrite native browser progress')
    started = time.monotonic()
    stage = 'bootstrap'

    def record(kind, **data):
        event = {'kind': kind, 'stage': stage,
                 'elapsedMilliseconds': round((time.monotonic() - started) * 1000), **data}
        with journal.open('a') as stream:
            stream.write(json.dumps(event) + '\n')

    def begin(name):
        nonlocal stage
        stage = name
        print('Protected renderer', mode, name, flush=True)
        record('stage', name=name)

    def passed(name, **details):
        check = {'name': name, 'status': 'PASS', **details}
        run['checks'].append(check)
        record('check', **check)

    def action(kind, label, **details):
        entry = {'kind': kind, 'label': label, 'mode': mode, **details}
        run['actions'].append(entry)
        record('action', action=entry)

    context = browser.new_context(
        viewport={'width': 390 if mobile else 1365, 'height': 844 if mobile else 900},
        is_mobile=mobile, has_touch=mobile,
        reduced_motion='reduce' if mobile else 'no-preference',
        ignore_https_errors=False)
    sessions = []
    page = context.new_page()
    page.set_default_timeout(15000)
    def page_error(error):
        message = str(error)
        for marker in MARKERS.values():
            message = message.replace(marker, '[private fixture value]')
        run['page_errors'].append({'name': type(error).__name__, 'message': message[:500]})
        record('page-error', **run['page_errors'][-1])

    page.on('pageerror', page_error)
    completed_requests = set()
    page.on('requestfinished', lambda request: completed_requests.add(request))
    page.on('requestfailed', lambda request: completed_requests.add(request))
    cdp = context.new_cdp_session(page) if mobile else None

    def route_only_fixture(route):
        if route.request.url.startswith(server.url + '/'):
            route.continue_()
        else:
            # Record only origin/category, never cookie-bearing URLs or bodies.
            run['unexpected_requests'].append(route.request.resource_type)
            route.abort()
    page.route('**/*', route_only_fixture)

    def new_session():
        token, session = server.session()
        sessions.append((token, session))
        context.add_cookies([{'name': 'fixture_session', 'value': token, 'url': server.url,
                             'httpOnly': True, 'secure': True, 'sameSite': 'Strict'}])
        return token, session

    def snapshot():
        return page.evaluate('window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot()')

    def path():
        return [item['objectId'] for item in snapshot()['runtime']['objectPath']]

    def panel(oid):
        return page.locator('#fixture-panel-' + oid)

    def detail(oid):
        return panel(oid).locator('[data-protected-detail]')

    def status(oid):
        return panel(oid).locator('[data-protected-status]')

    def wait_observed(expression, *, arg=None, timeout=15000):
        # Playwright's wait_for_function compiles its polling predicate using
        # in-page eval, which this exact gateway CSP intentionally forbids.
        # Poll only read-only CDP observations; preserve the page's CSP.
        deadline = time.monotonic() + timeout / 1000
        while time.monotonic() < deadline:
            if page.evaluate(expression, arg):
                return
            if run['page_errors']:
                raise AssertionError('Browser reported a page error: ' + run['page_errors'][-1]['message'])
            page.wait_for_timeout(50)
        raise AssertionError('Timed out waiting for observed fixture state')

    def wait_authority(event, label):
        # A blocking threading.Event.wait would stop sync Playwright from
        # delivering route.continue_(), leaving the real request upstream of
        # the gateway. Pump browser events while observing the server signal.
        deadline = time.monotonic() + 5
        while not event.is_set() and time.monotonic() < deadline:
            page.wait_for_timeout(50)
        assert event.is_set(), label

    def wait_path(ids):
        wait_observed(
            'ids => JSON.stringify(window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().runtime.objectPath.map(x=>x.objectId)) === JSON.stringify(ids)',
            arg=ids, timeout=15000)
        wait_observed('!window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().busy', timeout=15000)

    def paint():
        # Observation only; two rendered frames flush normal layout/microtasks.
        page.evaluate('() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')

    def alignment():
        observed = page.evaluate("""() => {
          const world=document.getElementById('reality-assembly'),host=world.querySelector('.assembly-css3d-host');
          const a=world.getBoundingClientRect(),b=host.getBoundingClientRect();
          return [world.scrollLeft,world.scrollTop,b.left-a.left,b.top-a.top];
        }""")
        assert all(abs(value) < 1 for value in observed), 'World and CSS3D surface lost alignment'

    def native_scroll(skin, direction, local_center_delta=None):
        before = skin.evaluate('(el)=>el.scrollTop')
        point = skin.evaluate("""(el,direction)=>{
          const r=el.getBoundingClientRect();
          for(const yf of direction>0?[.7,.5,.3]:[.3,.5,.7])for(const xf of [.04,.96,.1,.9,.2,.8]){
            const x=r.left+r.width*xf,y=r.top+r.height*yf;
            if(x<2||y<2||x>=innerWidth-2||y>=innerHeight-2)continue;
            const hit=document.elementFromPoint(x,y);
            if(hit&&(hit===el||el.contains(hit))&&
               !hit.closest('canvas,iframe,input,textarea,select,[role="slider"],.assembly-orbit-dial,[contenteditable="true"]'))
              return {x,y,upper:Math.max(8,r.top+12),lower:Math.min(innerHeight-8,r.bottom-12)};
          }
          return null;
        }""", direction)
        if point is None:
            return False
        if mobile:
            # Real emulated touch points through CDP, never DOM event dispatch.
            x, y = point['x'], point['y']
            if point['lower'] - point['upper'] < 60:
                return False
            end = (max(point['upper'], y - 240) if direction > 0 else
                   min(point['lower'], y + 240))
            if abs(end-y) < 35:
                return False
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y, 'id': 1}]})
            try:
                for fraction in (.2, .4, .6, .8, 1):
                    cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + (end-y)*fraction, 'id': 1}]})
                    page.wait_for_timeout(25)
            finally:
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        else:
            delta = max(-420, min(420, local_center_delta)) if local_center_delta is not None else 320 * direction
            if abs(delta) < .5:
                return False
            page.mouse.move(point['x'], point['y'])
            page.mouse.wheel(0, delta)
        paint()
        after = skin.evaluate('(el)=>el.scrollTop')
        action('scroll', 'Owning surface', native='touch' if mobile else 'mouse',
               before=before, after=after, direction=direction)
        return direction * (after-before) > .25

    def stable_hit(locator, label):
        deadline = time.monotonic() + 25
        previous = None
        for _ in range(30):
            if time.monotonic() > deadline:
                break
            point = locator.evaluate_all(HIT)
            if point and previous and abs(point['x']-previous['x']) + abs(point['y']-previous['y']) < 3:
                return point
            previous = point
            if point:
                paint()
                continue
            scroll = locator.evaluate_all("""els=>{
              if(els.length!==1)return null;const el=els[0],skin=el.closest('.fixture-owner,.assembly-inspector,.assembly-directory');
              if(!skin)return null;const a=el.getBoundingClientRect(),b=skin.getBoundingClientRect();
              let top=0,current=el;
              while(current&&current!==skin){top+=current.offsetTop;current=current.offsetParent;}
              const local=current===skin;
              return {id:skin.id,owner:skin.getAttribute('data-fixture-owner'),
                inspector:skin.classList.contains('assembly-inspector'),
                directory:skin.classList.contains('assembly-directory'),
                direction:local?(top<skin.scrollTop?-1:top+el.offsetHeight>skin.scrollTop+skin.clientHeight?1:0):(a.top<b.top?-1:1),
                localCenterDelta:local?top+el.offsetHeight/2-(skin.scrollTop+skin.clientHeight/2):null,
                canScroll:skin.scrollHeight>skin.clientHeight+1};
            }""")
            if scroll and scroll['canScroll']:
                skin = (panel(scroll['owner']) if scroll['owner'] else
                        page.locator('.assembly-inspector') if scroll['inspector'] else
                        page.locator('.assembly-directory') if scroll['directory'] else None)
                if skin is not None:
                    native_scroll(skin, scroll['direction'], scroll['localCenterDelta'])
                else:
                    paint()
            else:
                paint()
        raise AssertionError('Native control remained unreachable: ' + label)

    def tabs_to(locator):
        deadline, count = time.monotonic() + 90, 0
        while count < 180 and time.monotonic() < deadline:
            observed = locator.evaluate_all(TAB_ROUTE)
            if observed.get('reached'):
                return count
            if observed.get('unreachable'):
                raise AssertionError('Native Tab target is hidden/disabled or outside tab order')
            for _ in range(observed['count']):
                if count >= 180 or time.monotonic() >= deadline:
                    break
                page.keyboard.press(observed['key'])
                count += 1
        raise AssertionError('Native keyboard traversal exceeded 180 Tab presses or 90 seconds')

    def keyboard_visible(locator, label):
        # Native selection starts the existing camera approach. Tab can reach
        # its real DOM control before that visible approach has settled.
        # Observe the rendered result without moving the camera or scrolling.
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            assert locator.evaluate('(el)=>el===document.activeElement'), 'Native keyboard target lost focus: ' + label
            if locator.evaluate_all(HIT) is not None:
                return
            paint()
        diagnostic = locator.evaluate("""el=>{
          const describe=node=>node?{tag:node.tagName,id:node.id,role:node.getAttribute('role'),
            owner:node.closest('[data-fixture-owner]')?.getAttribute('data-fixture-owner')??null}:null;
          const r=el.getBoundingClientRect(),ancestors=[];
          for(let node=el;node&&ancestors.length<8;node=node.parentElement){
            const style=getComputedStyle(node);
            ancestors.push({...describe(node),hidden:node.hidden,display:style.display,visibility:style.visibility,
              overflowY:style.overflowY,scrollTop:node.scrollTop,clientHeight:node.clientHeight,scrollHeight:node.scrollHeight});
          }
          return {target:describe(el),rect:r.toJSON(),active:describe(document.activeElement),ancestors,
            centerHit:describe(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
        }""")
        run.setdefault('unreachable_controls', []).append({'label': label, **diagnostic})
        record('unreachable-control', label=label, **diagnostic)
        raise AssertionError('Focused control remained visually unreachable: ' + label)

    def activate(locator, label):
        if keyboard:
            count = tabs_to(locator)
            keyboard_visible(locator, label)
            page.keyboard.press('Enter')
            action('activate', label, native='keyboard', tabPresses=count)
        else:
            point = stable_hit(locator, label)
            if mobile:
                page.touchscreen.tap(point['x'], point['y'])
            else:
                page.mouse.click(point['x'], point['y'])
            action('activate', label, native='touch' if mobile else 'mouse')
        paint()
        alignment()

    def type_text(locator, text, label):
        if keyboard:
            tabs_to(locator)
            keyboard_visible(locator, label)
        else:
            point = stable_hit(locator, label)
            if mobile:
                page.touchscreen.tap(point['x'], point['y'])
            else:
                page.mouse.click(point['x'], point['y'])
        page.keyboard.press('Control+A')
        page.keyboard.insert_text(text)
        expect(locator).to_have_value(text)
        action('type', label, characters=len(text))
        alignment()

    def select_owner(oid):
        root = page.locator('#reality-assembly')
        quick = root.locator('[data-quick-search]')
        if quick.is_visible():
            type_text(quick, LABELS[oid], 'Find ' + LABELS[oid])
            activate(root.locator('[data-quick-find] button[type=submit]'), 'Locate ' + LABELS[oid])
        else:
            toggle = root.locator('[data-directory-toggle]')
            if toggle.get_attribute('aria-expanded') != 'true':
                activate(toggle, 'Open object directory')
            type_text(root.locator('[data-search]'), LABELS[oid], 'Find ' + LABELS[oid])
            activate(root.get_by_role('button', name='Select ' + LABELS[oid], exact=True), 'Select ' + LABELS[oid])
        wait_observed('id=>window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().selectedOwnerId===id', arg=oid)
        expect(panel(oid)).to_have_attribute('data-lens-surface-attached', 'true')

    def open_link(source, target):
        activate(panel(source).locator('[data-open-owner="' + target + '"]'), 'Open ' + LABELS[target])
        wait_observed('id=>window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().selectedOwnerId===id', arg=target)
        expect(panel(target)).to_have_attribute('data-lens-surface-attached', 'true')

    def no_projection_leaks():
        projected = page.evaluate('JSON.stringify(window.__PROTECTED_RENDERER_FIXTURE__.getProjectionData())')
        storage = page.evaluate('JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])')
        for marker in MARKERS.values():
            assert marker not in projected, 'Private value escaped into scene/runtime/presentation diagnostics'
            assert marker not in storage, 'Private value escaped into browser storage'
        assert 'synthetic-renderer-record:' not in projected, 'Canonical protected source ID entered a public projection'

    def sealed():
        for oid in (PARENT_A, CHILD, PARENT_B):
            expect(detail(oid)).to_have_text('')
        no_projection_leaks()

    def opaque(oid):
        expect(panel(oid).locator('[data-protected-artifact]')).to_have_count(1)
        entry = snapshot()['bridge']
        assert entry['active'] is True and entry['binding']['objectId'] == oid
        meshes = snapshot()['opaqueArtifacts']
        assert meshes and all(mesh['protected'] is True and mesh['objectId'] == oid for mesh in meshes)
        no_projection_leaks()

    def inspect(oid):
        opaque(oid)
        with page.expect_response(lambda response: response.url.endswith('/resolve')) as result:
            activate(panel(oid).locator('[data-protected-artifact]'), 'Inspect ' + LABELS[oid])
        response = result.value
        assert response.status == 200 and 'no-store' in response.headers.get('cache-control', '')
        expect(detail(oid)).to_contain_text(MARKERS[oid])
        expect(detail(oid)).to_be_visible()
        assert detail(oid).locator('*').count() == 0, 'Private detail was interpreted as markup'
        for other in (PARENT_A, CHILD, PARENT_B):
            if other != oid:
                expect(detail(other)).to_have_text('')
        no_projection_leaks()

    def screenshot(label):
        name = mode + '-' + label + '.png'
        page.screenshot(path=str(out / name), timeout=30000)
        run['screenshots'].append(name)

    def neighbors(reference=None):
        observed = snapshot()
        assert all(observed['identity'].values()), 'Renderer/camera/control/canvas identity changed'
        assert observed['identity']['canvases'] == 1, 'A second WebGL canvas appeared'
        values = {}
        for oid in (NEIGHBOR, PINNED):
            owner = next(item for item in observed['retained'] if item['id'] == oid)
            assert owner['rootStable'] and owner['panelStable'] and owner['rootVisible'], 'Neighbor identity or visibility lost'
            assert owner['attached'] and not owner['hidden'], 'Neighbor detached or closed'
            geometry = owner['geometry']
            values[oid] = {'geometry': {key: geometry[key] for key in ('id', 'position', 'shape', 'size', 'locked')},
                           'draft': panel(oid).locator('[data-owner-draft]').input_value(),
                           'disclosure': panel(oid).locator('details').first.evaluate('(el)=>el.open')}
        assert values[PINNED]['geometry']['locked'] is True, 'Pinned companion lost pin'
        if reference is not None:
            assert values == reference, 'Independent neighbor state changed during protected navigation'
        return values

    def enter_root(oid):
        activate(panel(oid).locator('[data-enter-root]'), 'Enter ' + LABELS[oid] + ' contents')
        wait_path([oid])
        opaque(oid)

    def enter_child(parent_id):
        activate(panel(parent_id).locator('[data-enter-child="' + CHILD + '"]'), 'Enter nested child')
        wait_path([parent_id, CHILD])
        opaque(CHILD)

    def back(owner, expected):
        if keyboard:
            # A real Tab endpoint ensures Escape originates in the exact owner.
            tabs_to(panel(owner).locator('[data-back]'))
            keyboard_visible(panel(owner).locator('[data-back]'), 'Back one level')
            page.keyboard.press('Escape')
            action('activate', 'Back one level', native='keyboard-Escape')
        else:
            activate(panel(owner).locator('[data-back]'), 'Back one level')
        wait_path(expected)
        expect(detail(owner)).to_have_text('')

    def wait_request_done(request):
        deadline = time.monotonic() + 8
        while request not in completed_requests and time.monotonic() < deadline:
            # Pump actual browser events; not application-state manipulation.
            page.wait_for_timeout(50)
        assert request in completed_requests, 'Paused native request did not complete or abort'
        paint()

    try:
        token, authenticated_session = new_session()
        begin('authenticated existing renderer bootstrap')
        page.goto(server.url + '/', wait_until='domcontentloaded', timeout=60000)
        wait_observed('Boolean(window.__PROTECTED_RENDERER_FIXTURE__)', timeout=60000)
        assert page.evaluate('isSecureContext && location.protocol === "https:"')
        assert page.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches') == mobile
        assert snapshot()['identity']['canvases'] == 1
        sealed()
        passed('trusted HTTPS and existing renderer bootstrap', reducedMotion=mobile)

        begin('retain ordinary and pinned independent owners')
        select_owner(NEIGHBOR)
        type_text(panel(NEIGHBOR).locator('[data-owner-draft]'), 'ordinary-' + mode, 'Ordinary owner draft')
        activate(panel(NEIGHBOR).get_by_text('Keep this object open', exact=True), 'Open ordinary disclosure')
        open_link(NEIGHBOR, PINNED)
        type_text(panel(PINNED).locator('[data-owner-draft]'), 'pinned-' + mode, 'Pinned owner draft')
        activate(panel(PINNED).get_by_text('Keep this object open', exact=True), 'Open pinned disclosure')
        activate(page.locator('#reality-assembly [data-clean]'), 'Open selected object inspector')
        activate(page.locator('#reality-assembly [data-lock-toggle]'), 'Pin companion using real owner control')
        activate(page.locator('#reality-assembly [data-clean]'), 'Close selected object inspector')
        reference = neighbors()
        passed('ordinary and pinned owners opened through native controls')

        begin('encrypted parent and nested child in the existing renderer')
        open_link(PINNED, PARENT_A)
        with page.expect_response(lambda response: response.url.endswith('/manifest')) as manifest_result:
            enter_root(PARENT_A)
        manifest_response = manifest_result.value
        assert manifest_response.status == 200 and 'no-store' in manifest_response.headers.get('cache-control', '')
        assert all(marker not in manifest_response.text() for marker in MARKERS.values())
        assert 'synthetic-renderer-record:' not in manifest_response.text()
        inspect(PARENT_A)
        neighbors(reference)
        passed('encrypted parent inspection stays on its existing owner surface')
        enter_child(PARENT_A)
        inspect(CHILD)
        neighbors(reference)
        active = snapshot()
        assert active['cameraRange']['max'] >= active['cameraRange']['readingDistance']
        screenshot('encrypted-child')
        passed('encrypted nested child inspection preserves both neighboring owners and pin')

        begin('interact with neighboring owners while nested')
        open_link(CHILD, NEIGHBOR)
        wait_observed('!window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().bridge.active')
        assert path() == [PARENT_A, CHILD], 'Selecting a neighbor changed the canonical inside path'
        sealed()
        ordinary_draft = 'ordinary-active-' + mode
        type_text(panel(NEIGHBOR).locator('[data-owner-draft]'), ordinary_draft, 'Edit ordinary owner while child remains open')
        reference[NEIGHBOR]['draft'] = ordinary_draft
        open_link(NEIGHBOR, PINNED)
        pinned_draft = 'pinned-active-' + mode
        type_text(panel(PINNED).locator('[data-owner-draft]'), pinned_draft, 'Edit pinned owner while child remains open')
        reference[PINNED]['draft'] = pinned_draft
        neighbors(reference)
        assert path() == [PARENT_A, CHILD]
        select_owner(CHILD)
        activate(panel(CHILD).locator('[data-refresh]'), 'Refresh child after independent owner edits')
        wait_observed('!window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().busy')
        inspect(CHILD)
        neighbors(reference)
        passed('ordinary and pinned owners remain editable during nesting; child reauthorizes on return')

        begin('late encrypted response after native Back')
        activate(panel(CHILD).locator('[data-refresh]'), 'Refresh child opaque handles')
        wait_observed('!window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().busy')
        opaque(CHILD)
        server.pause_read()
        try:
            with page.expect_request(lambda request: request.url.endswith('/resolve')) as request_result:
                activate(panel(CHILD).locator('[data-protected-artifact]'), 'Start paused child read')
            pending_request = request_result.value
            wait_authority(server.authority.read_started, 'Encrypted fixture never began paused read')
            back(CHILD, [PARENT_A])
        finally:
            server.release_read()
        wait_authority(server.authority.read_finished, 'Paused encrypted read did not finish')
        wait_request_done(pending_request)
        expect(detail(CHILD)).to_have_text('')
        assert path() == [PARENT_A]
        neighbors(reference)
        no_projection_leaks()
        passed('late encrypted response cannot restore child detail after native Back')

        begin('stale old-parent route and fresh-parent recovery')
        old_child_button = panel(PARENT_A).locator('[data-enter-child="' + CHILD + '"]')
        expect(old_child_button).to_have_count(1)
        old_revision = next(record['revision']['aggregate'] for record in
                            page.evaluate('window.__PROTECTED_RENDERER_FIXTURE__.getProjectionData().records') if record['id'] == CHILD)
        moved = server.move_child(PARENT_B)
        assert moved['revision']['aggregate'] > old_revision
        activate(old_child_button, 'Attempt cached old-parent child route')
        expect(status(PARENT_A)).to_contain_text('NESTED_OBJECT_PARENT_CHANGED')
        wait_path([PARENT_A])
        sealed()
        neighbors(reference)
        passed('old-parent route rejects after synthetic canonical authority move')
        back(PARENT_A, [])
        open_link(PARENT_A, PARENT_B)
        enter_root(PARENT_B)
        enter_child(PARENT_B)
        inspect(CHILD)
        assert snapshot()['runtime']['objectPath'][-1]['objectRevision'] == moved['revision']['aggregate']
        neighbors(reference)
        passed('fresh parent route enters and decrypts the current child revision')

        begin('revocation during a paused encrypted read')
        activate(panel(CHILD).locator('[data-refresh]'), 'Refresh before revocation')
        wait_observed('!window.__PROTECTED_RENDERER_FIXTURE__.getSnapshot().busy')
        opaque(CHILD)
        server.pause_read()
        try:
            with page.expect_request(lambda request: request.url.endswith('/resolve')) as request_result:
                activate(panel(CHILD).locator('[data-protected-artifact]'), 'Start read before revocation')
            revoked_request = request_result.value
            wait_authority(server.authority.read_started, 'Encrypted fixture never began read before revocation')
            server.revoke(token, authenticated_session)
            # This fixture has no production push channel. Native Refresh is
            # the explicit event that communicates revocation to the browser.
            activate(panel(CHILD).locator('[data-refresh]'), 'Refresh access after authority revocation')
            expect(status(CHILD)).to_contain_text('FIXTURE_AUTHORITY_UNAVAILABLE:403')
            sealed()
            assert snapshot()['bridge']['active'] is False
        finally:
            server.release_read()
        wait_authority(server.authority.read_finished, 'Revoked encrypted read did not finish')
        wait_request_done(revoked_request)
        sealed()
        neighbors(reference)
        passed('revocation observed by native refresh clears detail and rejects late delivery')
        screenshot('revoked')

        begin('reload clears details and validates native inputs')
        new_session()
        page.reload(wait_until='domcontentloaded', timeout=60000)
        wait_observed('Boolean(window.__PROTECTED_RENDERER_FIXTURE__)', timeout=60000)
        sealed()
        assert path() == [] and snapshot()['bridge']['active'] is False
        assert page.locator('[data-protected-artifact]').count() == 0
        passed('reload starts sealed with no private detail or restored handles')
        select_owner(PARENT_B)
        enter_root(PARENT_B)
        inspect(PARENT_B)
        back(PARENT_B, [])
        events = page.evaluate('window.__PROTECTED_RENDERER_FIXTURE__.getInputEvents()')
        assert any(event['kind'] == 'click' and event['trusted'] for event in events)
        if keyboard:
            assert any(event['kind'] == 'keydown' and event['key'] == 'Enter' and event['trusted'] for event in events)
            assert any(event['kind'] == 'keydown' and event['key'] == 'Escape' and event['trusted'] for event in events)
        else:
            pointer_type = 'touch' if mobile else 'mouse'
            assert any(event['kind'] == 'pointerdown' and event['pointerType'] == pointer_type and event['trusted'] for event in events)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
        alignment()
        assert not run['page_errors'], 'Browser reported a page error'
        assert not run['unexpected_requests'], 'Unexpected external request from isolated fixture'
        passed('trusted native input, reachable viewport width and no page errors', trustedEvents=sum(bool(e['trusted']) for e in events))
        frames = snapshot()['frameMilliseconds']
        frames = sorted(value for value in frames if value >= 0)
        run['renderObservation'] = {'framesSampled': len(frames),
            'medianFrameMilliseconds': frames[len(frames)//2] if frames else None,
            'p95FrameMilliseconds': frames[min(len(frames)-1, int(len(frames)*.95))] if frames else None,
            'draw': snapshot()['renderInfo'],
            'scope': 'Software/browser runner observation; not a physical-phone performance certification'}
        screenshot('cleared')
        run['status'] = 'PASS'
        record('completed', status='PASS', checks=len(run['checks']))
        print(mode, 'PASS', len(run['checks']), flush=True)
    except BaseException as error:
        run.update(status='FAIL', failure_class=type(error).__name__, failed_stage=stage)
        record('failed', failure_class=type(error).__name__)
        try:
            screenshot('failure')
        except Exception:
            run['failure_screenshot_unavailable'] = True
        raise
    finally:
        server.release_read()
        for token, session in sessions:
            server.revoke(token, session)
        context.close()
        (out / (mode + '-result.json')).write_text(json.dumps(run, indent=2) + '\n')
