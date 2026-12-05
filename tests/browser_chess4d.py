"""Actual app path: existing ChessArena, keyboard/touch, same renderer, bounded 4D slice."""
from pathlib import Path
import functools,json,threading,os,time
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ.get('VIVO_BROWSER_EVIDENCE', ROOT/'artifacts'/'chess4d'))
OUT.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=ROOT))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/?feature=chess'
report={'url':url,'checks':[]}
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(**({'executable_path':os.environ['VIVO_CHROMIUM_PATH']} if os.environ.get('VIVO_CHROMIUM_PATH') else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  for mobile in [False,True]:
   context=browser.new_context(viewport={'width':390 if mobile else 1440,'height':844 if mobile else 1000},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce')
   page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
   page.add_init_script("""(()=>{let count=0;const seen=new WeakSet(),original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){const context=original.call(this,type,...args);if(context&&['webgl','webgl2','experimental-webgl'].includes(type)&&!seen.has(this)){seen.add(this);count++;}return context;};window.chessContextCount=()=>count;})();""")
   page.goto(url,wait_until='domcontentloaded',timeout=45000)
   page.wait_for_function('!!window.__TUMBO_CHESS_ARENA__',timeout=45000)
   page.evaluate("document.getElementById('chess-console').open()")
   arena=page.locator('#chess-console')
   before=page.evaluate('({contexts:window.chessContextCount(),classic:window.__TUMBO_CHESS_ARENA__.getSnapshot().state.fen})')
   arena.get_by_label('Chess dimension',exact=True).select_option('4d')
   arena.get_by_label('4D piece',exact=True).select_option(label='Pawn e2 · Y pawn')
   arena.get_by_label('4D legal destination',exact=True).select_option(label='Move e3 · Z3 W3')
   move=arena.get_by_role('button',name='Move',exact=True)
   started=time.monotonic()
   if mobile:move.tap()
   else:move.press('Enter')
   page.wait_for_function('window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.ply===1')
   move_ms=round((time.monotonic()-started)*1000,1)
   arena.get_by_role('button',name='Undo 4D move').click()
   assert page.evaluate('window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.ply')==0
   arena.get_by_role('button',name='Redo 4D move').click()
   assert page.evaluate('window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.ply')==1
   arena.get_by_label('Chess dimension',exact=True).select_option('classic')
   assert page.evaluate('window.__TUMBO_CHESS_ARENA__.getSnapshot().state.fen')==before['classic']
   arena.get_by_label('Chess dimension',exact=True).select_option('4d')
   after=page.evaluate('({contexts:window.chessContextCount(),ply:window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.ply,extraHosts:document.querySelectorAll(".matumbo-dimensional-chess-host").length,arenaCanvases:document.querySelectorAll(".chess-arena-canvas").length,overflow:document.documentElement.scrollWidth>innerWidth,visiblePieces:window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.pieces.length})')
   assert after['contexts']==before['contexts'],(before,after)
   assert after['ply']==1 and after['extraHosts']==0 and after['arenaCanvases']==1,after
   assert not after['overflow'],after
   assert after['visiblePieces']<=64,after
   assert not errors,errors
   page.screenshot(path=str(OUT/('pr-59-phone.png' if mobile else 'pr-59-desktop.png')),full_page=False)
   report['checks'].append({'mobile':mobile,'before':before,'after':after,'errors':errors,'keyboardOrTouchMove':True,'undoRedo':True,'classicStatePreserved':True,'reducedMotion':True,'moveMs':move_ms})
   context.close()
  browser.close()
except Exception as e:
 report['error']=str(e);raise
finally:
 (OUT/'pr-59-browser.json').write_text(json.dumps(report,indent=2))
 server.shutdown();server.server_close()
