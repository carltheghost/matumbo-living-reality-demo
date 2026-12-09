"""Native activity/economic links, Token transfers and manual Contract reload."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json, os, threading
from playwright.sync_api import expect, sync_playwright
from browser_proof_diagnostics import browser_failure_evidence

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get('VIVO_BROWSER_EVIDENCE', ROOT / 'artifacts' / 'local-owner-tools'))
OUT.mkdir(parents=True, exist_ok=True)

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'
report = {'checks': []}
page = None
errors = []

def ready(page, feature):
    page.goto(base + '?feature=' + feature, wait_until='domcontentloaded', timeout=60000)
    page.wait_for_function('!!window.__TUMBO_REALITY_ASSEMBLY__ && !!window.TumboToken?.engine && !!window.__TUMBO_TOKEN_ACTIVITY_TOOLS__ && !!window.__TUMBO_ECONOMIC_OWNER_LINKS__', timeout=60000)

def activate(control, mobile):
    control.tap() if mobile else control.press('Enter')

def tap_projected_replay(page, control):
    """Tap the observed CSS3D control, with no forced action or DOM click."""
    # Locator.tap already scrolls before dispatching. Keep that preparation,
    # then measure the actual viewport hit instead of an inferred 3D quad.
    control.scroll_into_view_if_needed()
    assert_world_alignment(page)
    expect(control).to_be_enabled()
    previous = None
    for _ in range(20):
        point = control.evaluate(r'''element => {
          if (!element.isConnected || element.matches(':disabled')) return null;
          const rect = element.getBoundingClientRect();
          if (rect.width<=0 || rect.height<=0) return null;
          const x=rect.left+rect.width/2, y=rect.top+rect.height/2;
          if (x<1 || y<1 || x>=innerWidth-1 || y>=innerHeight-1) return null;
          const hit=document.elementFromPoint(x,y);
          return hit===element || element.contains(hit) ? {x,y,width:rect.width,height:rect.height} : null;
        }''')
        if point and previous and all(abs(point[key]-previous[key])<1 for key in ['x','y','width','height']):
            control.evaluate(r'''element => {
              window.__nativeReplayEvents=[];
              element.addEventListener('click',event=>window.__nativeReplayEvents.push({
                trusted:event.isTrusted,pointerType:event.pointerType,target:event.target.id,owner:event.currentTarget.id
              }),{once:true,capture:true});
            }''')
            page.touchscreen.tap(point['x'],point['y'])
            page.wait_for_function('__nativeReplayEvents.length===1')
            events=page.evaluate('__nativeReplayEvents')
            assert events[0]['trusted'] and events[0]['pointerType']=='touch' and events[0]['owner']=='tt-replay', events
            report['projectedReplayTap']={'point':point,'events':events}
            return
        previous = point
        page.wait_for_function('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))', timeout=5000)
    raise AssertionError('Replay has no stable native touch point on its actual projected surface')

def select_feature(page, feature, mobile):
    """Follow the current visible directory action, including its exact name."""
    assembly = page.locator('#reality-assembly')
    if 'assembly-directory-open' not in (assembly.get_attribute('class') or '').split():
        if mobile:
            assembly.locator('[data-directory-toggle]').tap()
        else:
            # Focusing the search opens the directory. Enter would submit its
            # previous query and close it before we can choose the next owner.
            assembly.locator('[data-quick-search]').click()
    search = assembly.locator('[data-search]')
    search.wait_for(state='visible')
    search.fill(feature)
    name = {'asset-token': 'Select TUMBO Asset Token · simulation only', 'paycore': 'Select Pecunia · PAYCORE',
            't402': 'Select Iter Valor', 'ledger': 'Select Liber & EchoProof'}[feature]
    result = assembly.locator('.assembly-domain-features').get_by_role('button', name=name, exact=True)
    assert result.count() == 1
    activate(result, mobile)
    page.wait_for_function('(id)=>__TUMBO_REALITY_ASSEMBLY__.getSnapshot().selectedId===id', arg=feature)

def activity_state(page):
    """Read owner state and authority without invoking economic operations."""
    return page.evaluate(r'''() => {
      const economy = __TUMBO_ECONOMIC_RUNTIME__.snapshot();
      return {
        activity: __TUMBO_TOKEN_GAMIFICATION__.gamification.snapshot('u:you'),
        balance: __ownerLedger.balance('u:you', 'TUMBO'),
        authority: {
          simulation: economy.simulation, authority: economy.authority,
          externalSettlement: economy.externalSettlement,
          adoptionAuthority: economy.adoptionAuthority,
          publishAuthority: economy.publishAuthority,
          supplyPolicy: economy.supplyPolicy, commandCount: economy.commandCount,
          eventRoot: economy.eventRoot, pools: economy.pools,
          canonicalChainValid: economy.canonicalChainValid
        }
      };
    }''')

def assert_world_alignment(page):
    """Native form focus may scroll its skin, but cannot scroll the world."""
    alignment = page.evaluate(r'''() => {
      const world = document.getElementById('reality-assembly');
      const host = world.querySelector('.assembly-css3d-host');
      const frame = world.getBoundingClientRect(), surface = host.getBoundingClientRect();
      return {scrollLeft: world.scrollLeft, scrollTop: world.scrollTop,
        offsetX: surface.left - frame.left, offsetY: surface.top - frame.top};
    }''')
    assert all(abs(value) < 1 for value in alignment.values()), alignment

def assert_activity_owner(page, expected_state, opened=True):
    """Navigation retains the exact owner; only explicit closure hides it."""
    integrity = page.evaluate(r'''opened => {
      const owner = __TUMBO_TOKEN_GAMIFICATION__;
      const tools = __TUMBO_TOKEN_ACTIVITY_TOOLS__;
      const host = document.getElementById('asset-launch');
      const panel = document.getElementById('tg-console');
      const button = document.getElementById('asset-token-activity');
      return {
        sameOwner: owner === __activityController && tools === __activityToolsOwner,
        sameEngine: TumboToken.engine === __activityEngine
          && owner.token.ledger.engine === __activityEngine
          && __activityEngine.ledger === __ownerLedger,
        sameRuntime: __TUMBO_ECONOMIC_RUNTIME__ === __activityRuntime,
        sameDom: host === __activityHost && panel === __activityPanel
          && panel.parentElement === __activityContent && host.contains(panel)
          && panel.isConnected && document.querySelectorAll('#tg-console').length === 1,
        attached: !host.hidden && host.dataset.lensSurfaceAttached === 'true'
          && Boolean(host.closest('#reality-assembly'))
          && __TUMBO_REALITY_ASSEMBLY__.getSnapshot().liveSurfaces.filter(surface =>
            surface.featureId === 'asset-token' && surface.panelId === 'asset-launch').length === 1,
        ownerState: tools.getSnapshot().account === 'u:you'
          && tools.getSnapshot().opened === opened && owner.getSnapshot().opened === opened
          && owner.getSnapshot().visible === opened,
        visibleState: panel.hidden === !opened
          && panel.getAttribute('aria-hidden') === String(!opened)
          && button.getAttribute('aria-expanded') === String(opened),
        embeddedOnly: !owner.cube.visible && document.getElementById('tg-chip').hidden,
        checkinPreserved: document.getElementById('tg-checkin-btn').disabled
      };
    }''', opened)
    assert all(integrity.values()), integrity
    assert activity_state(page) == expected_state, 'Navigation/visibility must preserve activity and economic authority'

def open_token_tools(page):
    root = page.locator('#asset-launch [data-token-owner-tools]')
    root.locator(':scope > summary').click()
    page.wait_for_function('!!document.__TUMBO_TOKEN_TRANSFER_UI__ && !!window.__TUMBO_TOKEN_VAULT_UI__', timeout=30000)
    root.locator('[data-token-owner-section="Local transfers"] > summary').click()
    return root

def open_manual_rehearsals(page, mobile):
    """The manual form and its backup live in the existing saved local desk."""
    panel = page.locator('#contract-atelier-console')
    panel.wait_for(state='visible')
    summary = panel.get_by_text('Pooled markets & live review queue · saved local desk', exact=True)
    desk = summary.locator('..')
    assert desk.evaluate('element=>element.tagName') == 'DETAILS'
    if desk.get_attribute('open') is None:
        activate(summary, mobile)
    expect(desk).to_have_attribute('open', '')
    return panel

try:
    with sync_playwright() as p, browser_failure_evidence(report, OUT, lambda: page,
            selectors=['#reality-assembly', '#asset-launch', '#tt-replay', '#t402-console', '#contract-atelier-console',
                       '#contract-atelier-console details', '#contract-atelier-create', '#contract-atelier-status'],
            errors=lambda: errors):
        browser = p.chromium.launch(headless=True, args=['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for mobile in (False, True):
            context = browser.new_context(viewport={'width': 390 if mobile else 1440, 'height': 844 if mobile else 1000}, has_touch=mobile, is_mobile=mobile, reduced_motion='reduce')
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.add_init_script(r'''(()=>{
              window.tokenToolContexts=[];const original=HTMLCanvasElement.prototype.getContext;
              HTMLCanvasElement.prototype.getContext=function(type,...args){
                const value=original.call(this,type,...args);
                if(value&&/^(webgl2?|experimental-webgl)$/.test(type)&&/(?:token-(?:transfers-ui|vault-ui|owner-tools|activity-tools|gamification)|economic-owner-links|creator-economy-tools|ourplace-economy)\.js/.test(new Error().stack))window.tokenToolContexts.push(type);
                return value;
              };
            })();''')
            report['active'] = {'mobile': mobile, 'stage': 'token-open'}
            ready(page, 'asset-token')
            page.evaluate('window.__ownerLedger=window.TumboToken.engine.ledger')
            report['active']['stage'] = 'explicit-activity'
            assert page.evaluate('!__TUMBO_TOKEN_ACTIVITY_TOOLS__.getSnapshot().loaded && !window.__TUMBO_TOKEN_GAMIFICATION__ && !document.getElementById("tg-console")')
            activity_before = page.evaluate('({journals:__ownerLedger._journals,balance:__ownerLedger.balance("u:you","TUMBO")})')
            activate(page.locator('#asset-token-activity'), mobile)
            page.wait_for_function('__TUMBO_TOKEN_ACTIVITY_TOOLS__.getSnapshot().opened')
            assert page.evaluate('__TUMBO_TOKEN_GAMIFICATION__.token.ledger.engine.ledger===__ownerLedger && !__TUMBO_TOKEN_GAMIFICATION__.cube.visible && document.getElementById("tg-chip").hidden')
            assert page.locator('#asset-token-activity-content #tg-console').is_visible()
            assert page.evaluate('__ownerLedger._journals') == activity_before['journals'], 'Opening activity must not fund a demo burrow'
            activate(page.locator('#tg-checkin-btn'), mobile)
            page.wait_for_function('(count)=>__ownerLedger.journalCount()===count+1', arg=len(activity_before['journals']))
            assert page.evaluate('JSON.parse(__ownerLedger._journals.at(-1).memo).refs.account') == 'u:you'
            assert page.evaluate('__ownerLedger.balance("u:you","TUMBO")') == activity_before['balance']
            page.evaluate(r'''() => {
              window.__activityController = __TUMBO_TOKEN_GAMIFICATION__;
              window.__activityToolsOwner = __TUMBO_TOKEN_ACTIVITY_TOOLS__;
              window.__activityEngine = TumboToken.engine;
              window.__activityRuntime = __TUMBO_ECONOMIC_RUNTIME__;
              window.__activityHost = document.getElementById('asset-launch');
              window.__activityPanel = document.getElementById('tg-console');
              window.__activityContent = document.getElementById('asset-token-activity-content');
            }''')
            retained_activity = activity_state(page)
            assert retained_activity['activity']['presenceToday'] is True
            assert retained_activity['authority']['simulation'] is True
            assert retained_activity['authority']['authority'] == 'local-browser-rehearsal'
            assert retained_activity['authority']['externalSettlement'] is False
            assert retained_activity['authority']['canonicalChainValid'] is True
            assert_activity_owner(page, retained_activity)
            navigation_before = page.evaluate('__ownerLedger._journals')
            report['active']['stage'] = 'shared-economic-navigation'
            for feature, host_id, tab in [('paycore', 'paycore-console', 'services'), ('t402', 't402-console', 'services'), ('ledger', 'ledger-proof-console', 'proof')]:
                select_feature(page, feature, mobile)
                owner = page.locator('#' + host_id)
                owner.wait_for(state='visible')
                assert_activity_owner(page, retained_activity)
                assert 'Local simulation' in owner.locator('[data-shared-economic-summary]').inner_text()
                activate(owner.locator('[data-open-shared-economy="' + tab + '"]'), mobile)
                page.wait_for_function('__TUMBO_REALITY_ASSEMBLY__.getSnapshot().selectedId==="nft-atelier"')
                page.locator('#nft-atelier-console #ourplace-' + tab).wait_for(state='visible')
                assert page.locator('#ourplace-economy').count() == 1
                assert_activity_owner(page, retained_activity)
                assert page.evaluate('__ownerLedger._journals') == navigation_before, 'Navigation is not economic authorization'
            select_feature(page, 'asset-token', mobile)
            assert page.evaluate('!document.getElementById("asset-launch").hidden && document.getElementById("asset-launch").getAttribute("aria-hidden")!=="true"')
            assert_activity_owner(page, retained_activity)
            expect(page.locator('#asset-token-activity-content #tg-console')).to_be_visible()
            assert page.evaluate('__ownerLedger._journals') == navigation_before
            report['active']['stage'] = 'explicit-activity-close-and-reopen'
            activate(page.locator('#tg-close'), mobile)
            page.wait_for_function('!__TUMBO_TOKEN_ACTIVITY_TOOLS__.getSnapshot().opened && !__TUMBO_TOKEN_GAMIFICATION__.getSnapshot().opened')
            assert_activity_owner(page, retained_activity, opened=False)
            expect(page.locator('#tg-console')).to_be_hidden()
            expect(page.locator('#asset-token-activity')).to_be_focused()
            assert page.evaluate('__ownerLedger._journals') == navigation_before, 'Closing activity is not economic authorization'
            activate(page.locator('#asset-token-activity'), mobile)
            page.wait_for_function('__TUMBO_TOKEN_ACTIVITY_TOOLS__.getSnapshot().opened')
            assert_activity_owner(page, retained_activity)
            expect(page.locator('#asset-token-activity-content #tg-console')).to_be_visible()
            assert page.evaluate('__ownerLedger._journals') == navigation_before, 'Reopening must reuse the same unfunded owner'
            activate(page.locator('#tg-close'), mobile)
            page.wait_for_function('!__TUMBO_TOKEN_ACTIVITY_TOOLS__.getSnapshot().opened')
            assert_activity_owner(page, retained_activity, opened=False)
            expect(page.locator('#tg-console')).to_be_hidden()
            expect(page.locator('#asset-token-activity')).to_be_focused()
            assert page.evaluate('__ownerLedger._journals') == navigation_before
            report['active']['stage'] = 'token-transfers'
            before = page.evaluate('({count:__ownerLedger.journalCount(),tum:__ownerLedger.balance("u:you","TUMBO"),sm:__ownerLedger.balance("u:you","sMIMAS"),vault:__ownerLedger.balance("sys:vault","TUMBO"),escrow:__ownerLedger.balance("sys:escrow","TUMBO")})')
            root = open_token_tools(page)
            assert page.evaluate('__ownerLedger.journalCount()') == before['count'], 'Opening tools must not grant balances'
            assert page.evaluate('document.__TUMBO_TOKEN_TRANSFER_UI__.engine.engine.ledger===__ownerLedger && window.__TUMBO_TOKEN_VAULT_UI__.engine.engine.ledger===__ownerLedger')
            page.locator('#tt-faucet').click()
            assert page.evaluate('__ownerLedger.balance("u:you","TUMBO")') == before['tum'] + 100000
            assert page.evaluate('__ownerLedger.balance("u:you","sMIMAS")') == before['sm']
            page.locator('#tt-action').select_option('send')
            page.locator('#tt-from').fill('u:you')
            page.locator('#tt-to').fill('u:owner-browser-friend')
            page.locator('#tt-asset').select_option('TUMBO')
            page.locator('#tt-amount').fill('1.000')
            page.locator('#tt-key').fill('owner-browser-transfer')
            page.locator('#tt-submit').press('Enter')
            assert page.evaluate('__ownerLedger.balance("u:owner-browser-friend","TUMBO")') == 1000
            transferred = page.evaluate('__ownerLedger.journalCount()')
            page.locator('#tt-to').fill('u:unintended-replay-target')
            page.locator('#tt-amount').fill('6.000')
            page.locator('#tt-key').fill('new-form-key-must-not-be-used')
            assert_world_alignment(page)
            replay = page.locator('#tt-replay')
            tap_projected_replay(page, replay) if mobile else replay.press('Enter')
            assert_world_alignment(page)
            assert page.evaluate('__ownerLedger.journalCount()') == transferred
            assert page.evaluate('__ownerLedger.balance("u:unintended-replay-target","TUMBO")') == 0
            assert 'no new journal' in page.locator('#tt-status').inner_text()
            root.locator('[data-token-owner-section="Vault & savings"] > summary').click()
            deposit = root.locator('.tv-form').filter(has=page.get_by_role('button', name='Deposit', exact=True))
            deposit.locator('input[data-f]').fill('1.000')
            deposit.get_by_role('button', name='Deposit', exact=True).click()
            page.wait_for_function('window.__TUMBO_TOKEN_VAULT_UI__.engine.openPositions({owner:"u:you",kind:"deposit"}).length===1')
            assert page.evaluate('__ownerLedger.balance("sys:vault","TUMBO")') == before['vault'] + 1000
            assert page.evaluate('__ownerLedger.balance("sys:escrow","TUMBO")') == before['escrow']
            # The ledger commits synchronously; the native vault paints on the
            # next animation frame. Verify the visible receipt after that paint.
            expect(root.locator('.tv-positions')).to_contain_text('1.000')
            assert page.evaluate('tokenToolContexts') == [], 'Native token tools must not create a second renderer'
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            page.wait_for_function('JSON.parse(localStorage.getItem("tumbo.token.engine.v2"))?.journals.length===__ownerLedger.journalCount()')
            token_checkpoint = page.evaluate('({journals:__ownerLedger._journals,positions:window.__TUMBO_TOKEN_VAULT_UI__.engine.openPositions({owner:"u:you"}),policy:__TUMBO_ECONOMIC_RUNTIME__.snapshot().supplyPolicy})')
            assert token_checkpoint['policy']['intendedMaximum']['wholeTumbo'] == '40000000000000'
            page.screenshot(path=str(OUT / ('phone-token.png' if mobile else 'desktop-token.png')), timeout=60000)
            ready(page, 'asset-token')
            open_token_tools(page)
            restored = page.evaluate('({journals:window.TumboToken.engine.ledger._journals,positions:window.__TUMBO_TOKEN_VAULT_UI__.engine.openPositions({owner:"u:you"}),valid:window.TumboToken.engine.ledger.verifyChain().ok})')
            assert restored['journals'] == token_checkpoint['journals'] and restored['positions'] == token_checkpoint['positions'] and restored['valid']

            report['active']['stage'] = 'manual-create'
            ready(page, 'contract-atelier')
            manual = open_manual_rehearsals(page, mobile)
            activate(manual.get_by_text('Optional house accounting', exact=True), mobile)
            manual.get_by_label('Manual contract house mode', exact=True).select_option('pool')
            manual.get_by_label('House capacity in rehearsal credits', exact=True).fill('100')
            page.locator('#contract-atelier-type').select_option('pool')
            page.locator('#contract-atelier-role').select_option('house')
            page.locator('#contract-atelier-topic').select_option('custom')
            page.locator('#contract-atelier-title-input').fill('Browser exact house rehearsal')
            page.locator('#contract-atelier-prop-a').fill('accepted')
            page.locator('#contract-atelier-outcomes').fill('YES, NO')
            page.locator('#contract-atelier-create').press('Enter')
            contract_id = page.evaluate('__TUMBO_CONTRACT_ATELIER__.getSnapshot().selectedId')
            assert contract_id
            house = manual.locator('[data-manual-house-accounting]')
            house.get_by_label('House name', exact=True).fill('Tumbo')
            house.get_by_label('Declared house capital in rehearsal credits', exact=True).fill('50.01')
            house.get_by_role('button', name='Register declared house capital', exact=True).click()
            house.get_by_label('House name', exact=True).fill('Tumbo')
            house.get_by_label('House contribution in rehearsal credits', exact=True).fill('10.01')
            contribute = house.get_by_role('button', name='Record house contribution', exact=True)
            contribute.tap() if mobile else contribute.press('Enter')
            pool = page.evaluate('(id)=>__TUMBO_CONTRACT_ATELIER__.getHousePool(id)', contract_id)
            assert pool['declaredCapitalUnits'] == 5001 and pool['committedCapitalUnits'] == 1001 and pool['availableCapitalUnits'] == 4000
            assert pool['investorPayouts']['available'] is False
            assert page.evaluate('window.TumboToken.engine.ledger._journals') == token_checkpoint['journals']
            backup = page.evaluate('__TUMBO_CONTRACT_ATELIER__.exportState()')
            assert all(command['input'].get('operationId') for command in json.loads(backup)['commands'] if command['method'] in ('registerHouse', 'joinHousePool'))
            ready(page, 'contract-atelier')
            assert page.evaluate('__TUMBO_CONTRACT_ATELIER__.exportState()') == backup
            assert page.evaluate('(id)=>__TUMBO_CONTRACT_ATELIER__.getHousePool(id)', contract_id) == pool
            manual = open_manual_rehearsals(page, mobile)
            activate(manual.get_by_text('Save or restore manual contract rehearsals', exact=True), mobile)
            manual.get_by_label('Manual contract backup JSON', exact=True).fill('{invalid')
            manual.get_by_role('button', name='Replace manual contracts from backup', exact=True).click()
            assert page.evaluate('__TUMBO_CONTRACT_ATELIER__.exportState()') == backup
            assert 'blocked' in page.locator('#contract-atelier-status').inner_text().lower()
            shared_before = page.evaluate('__TUMBO_CONTRACT_WORKSPACE__.outcomeDesk.list()')
            page.locator('#contract-atelier-reset').click()
            assert page.evaluate('__TUMBO_CONTRACT_WORKSPACE__.outcomeDesk.list()') == shared_before
            assert page.evaluate('window.TumboToken.engine.ledger._journals') == token_checkpoint['journals']
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            page.screenshot(path=str(OUT / ('phone-contract.png' if mobile else 'desktop-contract.png')), timeout=60000)
            report['checks'].append({'mobile': mobile, 'tokenJournalCount': len(token_checkpoint['journals']), 'sameTokenOwner': True, 'activityExplicitAndUnfunded': True, 'activityUsesCurrentAccount': True, 'activityRetainedAcrossNavigation': True, 'activityExactOwnerAndDom': True, 'activityExplicitCloseAndReopen': True, 'navigationPreservedEconomicAuthority': True, 'nativeEconomicLinks': ['PAYCORE/services', 'T402/services', 'Ledger/proof'], 'navigationDidNotSpend': True, 'replayDidNotSpend': True, 'vaultReloaded': True, 'manualPool': pool, 'backupReloaded': True, 'resetPreservedSharedOutcomes': True, 'pageErrors': errors})
            assert not errors
            context.close()
        browser.close()
except Exception as error:
    report['failure'] = str(error)
    raise
finally:
    (OUT / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    server.shutdown()
    server.server_close()
