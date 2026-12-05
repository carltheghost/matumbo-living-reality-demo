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
   page.add_init_script(r"""(()=>{
     const contexts=[],byCanvas=new WeakMap(),original=HTMLCanvasElement.prototype.getContext;
     HTMLCanvasElement.prototype.getContext=function(type,...args){
       const context=original.call(this,type,...args);
       if(context&&['webgl','webgl2','experimental-webgl'].includes(type)){
         let entry=byCanvas.get(this);
         if(!entry){entry={canvas:this,context,stack:new Error('WebGL owner').stack,requests:0,lost:0};
           byCanvas.set(this,entry);contexts.push(entry);this.addEventListener('webglcontextlost',()=>entry.lost++);}
         entry.requests++;
       }
       return context;
     };
     window.chessContextAudit=()=>contexts.map((e,index)=>({index,id:e.canvas.id,className:e.canvas.className,
       parent:e.canvas.parentElement?.className||null,connected:e.canvas.isConnected,requests:e.requests,lost:e.lost,
       chessOwner:/\/src\/render\/(?:chess-arena|dimensional-chess)\.js/.test(e.stack),stack:e.stack}));
     window.captureChessContext=()=>{const canvas=document.querySelector('.chess-arena-canvas');
       window.__chessOriginalCanvas=canvas;window.__chessOriginalContext=byCanvas.get(canvas)?.context;};
     window.sameChessContext=()=>{const canvas=document.querySelector('.chess-arena-canvas');return {
       sameCanvas:canvas===window.__chessOriginalCanvas,sameContext:!!window.__chessOriginalContext&&byCanvas.get(canvas)?.context===window.__chessOriginalContext};};
   })();""")
   page.goto(url,wait_until='domcontentloaded',timeout=45000)
   page.wait_for_function('!!window.__TUMBO_CHESS_ARENA__',timeout=45000)
   page.evaluate("document.getElementById('chess-console').open()")
   arena=page.locator('#chess-console')
   page.evaluate('window.captureChessContext()')
   before=page.evaluate('({contexts:window.chessContextAudit(),classic:window.__TUMBO_CHESS_ARENA__.getSnapshot().state.fen})')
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
   after=page.evaluate('({contexts:window.chessContextAudit(),identity:window.sameChessContext(),ply:window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.ply,extraHosts:document.querySelectorAll(".matumbo-dimensional-chess-host").length,arenaCanvases:document.querySelectorAll(".chess-arena-canvas").length,overflow:document.documentElement.scrollWidth>innerWidth,visiblePieces:window.__TUMBO_CHESS_ARENA__.getSnapshot().dimensional.pieces.length})')
   # Other app owners can finish lazy WebGL startup during this real app path.
   # Track the Chess canvas/context by identity and retain every owner trace,
   # including detached canvases, so a second Chess renderer still fails.
   report['checks'].append({'mobile':mobile,'before':before,'after':after,'errors':errors,'moveMs':move_ms})
   chess_before=[entry for entry in before['contexts'] if entry['chessOwner']]
   chess_after=[entry for entry in after['contexts'] if entry['chessOwner']]
   assert len(chess_before)==len(chess_after)==1,(before,after)
   assert chess_before==chess_after,(before,after)
   assert after['identity']=={'sameCanvas':True,'sameContext':True},after
   assert chess_after[0]['lost']==0,chess_after
   assert after['ply']==1 and after['extraHosts']==0 and after['arenaCanvases']==1,after
   assert not after['overflow'],after
   assert after['visiblePieces']<=64,after
   assert not errors,errors
   page.screenshot(path=str(OUT/('pr-59-phone.png' if mobile else 'pr-59-desktop.png')),full_page=False)
   report['checks'][-1].update({'keyboardOrTouchMove':True,'undoRedo':True,'classicStatePreserved':True,'reducedMotion':True})
   context.close()
  browser.close()
except Exception as e:
 report['error']=str(e);raise
finally:
 (OUT/'pr-59-browser.json').write_text(json.dumps(report,indent=2))
 server.shutdown();server.server_close()
