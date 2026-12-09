"""Native browser acceptance for the current encrypted inspection modules.
Synthetic fixture authority; not a replacement for the actual ObjectSpace runtime.
No production data, accounts, deploy, secrets or external network requests.
"""
import argparse, asyncio, hashlib, json, os, pathlib, secrets, select, subprocess, sys, tempfile, threading, time
from dataclasses import replace
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from aiohttp import web
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
ROOT=pathlib.Path(__file__).resolve().parents[3]
FIXTURE_DIR=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
from services.vivo.server.contextual_content import (
 ContentGateway, Session, Scope, VisibleRef, Denied, AuthorizedEncryptedContent,
 PAYLOAD_PURPOSE, contextual_crypto_binding, contextual_content_statement,
 install_contextual_content_routes,
)
from crypto_lab.production_crypto import (
 encrypt_payload, generate_hybrid_signing_keys, public_signing_keys,
 sign_versioned_statement,
)

REVIEWED_COMMIT="108541b29a97601d9ba40fdc24deb90d1e0ec23e"
SOURCES={
 'services/vivo/server/contextual_content.py':'b284dfb3cd7c9cf1788d6f7db666fe4010d7423a',
 'crypto_lab/production_crypto.py':'0383a026282e6e5c8c870d41e1ef5d438e5c1bff',
 'services/vivo/server/production_crypto_policy.py':'a84362f1fad353af2ec497ebb85f7f8f693b303d',
 'src/render/contextual-content-client.js':'b6b63c4590b744a5c7432ad3b511e5dd7282606d',
 'src/render/protected-objectspace-inspection.js':'6e16ad8a10b7c0c4fa8752f3f900e106913157f9',
 'src/domains/object-interior-content-contract.js':'6a5050e2458faa47138a8f625754a114cfabf1e7'}
# Source pins for the additional native component gate; the original gate remains.
# The projection hand/orbit integration updates world movement; pin its reviewed candidate blob.
RENDERER_SOURCES={
 "src/render/world-movement.js": "9e8ea090337ea5ae84253bbe522cec751489f3da",
 "src/render/object-space-runtime.js": "47a50ef837d5a9fe072db033f6423db1e2c68cd5",
 "src/render/object-space-information.js": "942d05a47fd7722659d46af3d103432ea17da51e",
 "src/render/object-interior-hierarchy.js": "eb1357bb7f8134bd6011a11d9876748a751eab6c",
 "src/domains/interior-content-status.js": "12659f15d15811c2be73c35d2ce670203253ca58",
 "src/domains/object-space.js": "9b63af0bacb247341e9393ceb13fe1b8388a4bbf",
 "src/domains/view-context.js": "8a26c6dc68c7e1020b6c462c2b79841fa719ada2",
 "src/domains/object-interior.js": "4ac45efb8f09cca596ab98e604e680e3d1246057",
 "src/render/protected-objectspace-runtime-bridge.js": "e6a1136986201316ca680320ecd0996885c3b4cb",
 "src/render/protected-interior-surface.js": "a280fd9359732117caafc4172b276e0d8c83fe2a",
 "src/render/object-interior.js": "e61bc651a59c4d8f92f75e98f396068f9c60ccee"
}
OID='obj_'+'a'*32
MARKER='SYNTHETIC_PRIVATE_DETAIL_763B'
class FixtureAuthority:
 def __init__(self):
  self.sessions={}; self.revision=1; self.allowed=True
  self.pause=False; self.read_started=threading.Event(); self.read_finished=threading.Event()
  self.release=asyncio.Event(); self.read_count=0
  self.pause_confirm=False; self.confirm_started=threading.Event(); self.confirm_release=asyncio.Event()
  self.private=generate_hybrid_signing_keys(); self.key=secrets.token_bytes(32)
  self.sealed=self.make_envelope()
 def scope(self):return Scope('fixture-world','1',OID,self.revision,1,'object:contents')
 def make_envelope(self,*,scope=None,kind='information',purpose=PAYLOAD_PURPOSE):
  binding=contextual_crypto_binding(scope or self.scope(),'synthetic-private-record')
  ciphertext=encrypt_payload(self.key,json.dumps({'text':MARKER}).encode(),binding,purpose=purpose)
  signature=sign_versioned_statement(contextual_content_statement(binding,kind,ciphertext),self.private)
  return AuthorizedEncryptedContent(ciphertext,signature,self.key,public_signing_keys(self.private))
 def set_revision(self,revision):
  self.revision=revision;self.sealed=self.make_envelope()
 def validate(self,s,scope):
  if not self.allowed or s not in self.sessions.values() or scope != self.scope(): raise Denied()
 async def list_allowed(self,s,scope,*,limit):
  self.validate(s,scope);return (VisibleRef('synthetic-private-record','information'),)
 async def read_allowed(self,s,scope,cid):
  self.validate(s,scope)
  if cid!='synthetic-private-record':raise Denied()
  sealed=self.sealed;self.read_count+=1;self.read_started.set()
  try:
   if self.pause: await asyncio.wait_for(self.release.wait(),timeout=10)
   self.validate(s,scope)
   return sealed
  finally: self.read_finished.set()
 async def confirm_allowed(self,s,scope,cid,expected):
  self.confirm_started.set()
  if self.pause_confirm:await asyncio.wait_for(self.confirm_release.wait(),timeout=10)
  self.validate(s,scope)
  return cid=='synthetic-private-record' and expected is self.sealed

def certificates(tmp):
 now=datetime.now(timezone.utc); ca=rsa.generate_private_key(public_exponent=65537,key_size=2048); leaf=rsa.generate_private_key(public_exponent=65537,key_size=2048)
 ca_name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'Temporary ObjectSpace Test CA')]); leaf_name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'127.0.0.1')])
 base=lambda pub,sub,iss:x509.CertificateBuilder().subject_name(sub).issuer_name(iss).public_key(pub).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(hours=2))
 cacert=(base(ca.public_key(),ca_name,ca_name)
  .add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True)
  .add_extension(x509.KeyUsage(digital_signature=False,content_commitment=False,key_encipherment=False,data_encipherment=False,key_agreement=False,key_cert_sign=True,crl_sign=True,encipher_only=False,decipher_only=False),critical=True)
  .add_extension(x509.SubjectKeyIdentifier.from_public_key(ca.public_key()),critical=False)
  .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca.public_key()),critical=False)
  .sign(ca,hashes.SHA256()))
 cert=(base(leaf.public_key(),leaf_name,ca_name)
  .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip_address('127.0.0.1'))]),critical=False)
  .add_extension(x509.BasicConstraints(ca=False,path_length=None),critical=True)
  .add_extension(x509.KeyUsage(digital_signature=True,content_commitment=False,key_encipherment=True,data_encipherment=False,key_agreement=False,key_cert_sign=False,crl_sign=False,encipher_only=False,decipher_only=False),critical=True)
  .add_extension(x509.SubjectKeyIdentifier.from_public_key(leaf.public_key()),critical=False)
  .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca.public_key()),critical=False)
  .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),critical=False)
  .sign(ca,hashes.SHA256()))
 (tmp/'ca.pem').write_bytes(cacert.public_bytes(serialization.Encoding.PEM)); (tmp/'server.pem').write_bytes(cert.public_bytes(serialization.Encoding.PEM));(tmp/'server.key').write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
 (tmp/'server.key').chmod(0o600)

class FixtureServer:
 def __init__(self,tmp):
  self.tmp=tmp;self.socket_path=tmp/'gateway.sock';self.bridge_token=secrets.token_urlsafe(32)
  self.authority=FixtureAuthority();self.gateway=ContentGateway(self.authority);self.loop=asyncio.new_event_loop();self.ready=threading.Event();self.error=None
  self.frontend=None;self.thread=None;self.runner=None
 def start(self):
  # Only the Node/OpenSSL terminator has a TCP listener. Its single permitted
  # group + fresh TLS1.3 handshake establish the transport metadata; browser
  # headers are overwritten before crossing the private Unix socket.
  self.frontend=subprocess.Popen(['node',str(FIXTURE_DIR/'transport.mjs'),'--serve'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
  self.frontend.stdin.write(json.dumps({'socketPath':str(self.socket_path),'certPath':str(self.tmp/'server.pem'),'keyPath':str(self.tmp/'server.key'),'bridgeToken':self.bridge_token}))
  self.frontend.stdin.close()
  if not select.select([self.frontend.stdout],[],[],10)[0]:raise RuntimeError('TLS fixture did not start')
  info=json.loads(self.frontend.stdout.readline());self.url=info['url'];self.tls_policy=info
  self.thread=threading.Thread(target=self.run,daemon=True);self.thread.start()
  if not self.ready.wait(10):raise RuntimeError('gateway fixture did not start')
  if self.error is not None:raise RuntimeError('gateway fixture setup failed') from self.error
 def run(self):
  asyncio.set_event_loop(self.loop)
  try:
   self.loop.run_until_complete(self.setup());self.ready.set();self.loop.run_forever()
  except Exception as e:self.error=e;self.ready.set()
  finally:
   if self.runner is not None:self.loop.run_until_complete(self.runner.cleanup())
   self.loop.close()
 async def setup(self):
  app=web.Application(client_max_size=8192)
  async def auth(req):
   s=self.authority.sessions.get(req.cookies.get('fixture_session'))
   if s is None:raise Denied()
   return s
  async def context(req):
   try:
    s=await auth(req);scope=self.authority.scope();self.authority.validate(s,scope)
    return web.json_response(scope.public_binding(s),headers={'Cache-Control':'no-store'})
   except Denied:return web.json_response({'error':'DENIED'},status=403)
  async def index(req):return web.FileResponse(FIXTURE_DIR/'fixture.html',headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"})
  async def module(req):
   name='src/'+req.match_info['path']
   if name not in SOURCES and name not in RENDERER_SOURCES:raise web.HTTPNotFound()
   if not name.endswith('.js'):raise web.HTTPNotFound()
   return web.FileResponse(ROOT/name,headers={'Cache-Control':'no-store','Content-Type':'text/javascript'})
  async def tls_metadata(req):
   if not secrets.compare_digest(req.headers.get('x-matumbo-fixture-token',''),self.bridge_token):raise Denied()
   return (req.headers.get('x-matumbo-fixture-protocol'),req.headers.get('x-matumbo-fixture-group'))
  async def renderer_index(req):return web.FileResponse(FIXTURE_DIR/'renderer-fixture.html',headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"})
  app.router.add_get('/',index);app.router.add_get('/renderer-fixture',renderer_index);app.router.add_get('/fixture/context',context);app.router.add_get('/src/{path:.*}',module)
  install_contextual_content_routes(app,self.gateway,authenticate=auth,tls_metadata=tls_metadata,allowed_origins=frozenset((self.url,)))
  self.runner=web.AppRunner(app,access_log=None);await self.runner.setup();await web.UnixSite(self.runner,str(self.socket_path)).start()
  self.socket_path.chmod(0o600)
 def invoke(self,fn):
  async def call():return fn()
  return asyncio.run_coroutine_threadsafe(call(),self.loop).result(timeout=5)
 def session(self):
  token=secrets.token_urlsafe(32);s=Session('fixture-owner',secrets.token_hex(16),'1');self.invoke(lambda:self.authority.sessions.update({token:s}));return token,s
 def revoke(self,token,s):
  async def apply():self.authority.sessions.pop(token,None);await self.gateway.revoke_session(s.session_id)
  asyncio.run_coroutine_threadsafe(apply(),self.loop).result(timeout=5)
 def revoke_handle(self,s):
  asyncio.run_coroutine_threadsafe(self.gateway.revoke_session(s.session_id),self.loop).result(timeout=5)
 def pause_read(self):
  def apply():
   self.authority.release.clear(); self.authority.read_started.clear(); self.authority.read_finished.clear(); self.authority.pause=True
  self.invoke(apply)
 def release_read(self):
  def apply(): self.authority.pause=False; self.authority.release.set()
  self.invoke(apply)
 def pause_confirmation(self):
  def apply():
   self.authority.confirm_release.clear();self.authority.confirm_started.clear();self.authority.pause_confirm=True
  self.invoke(apply)
 def release_confirmation(self):
  def apply():self.authority.pause_confirm=False;self.authority.confirm_release.set()
  self.invoke(apply)
 def stop(self):
  try:
   if self.thread is not None and self.thread.is_alive():
    if self.loop.is_running():
     self.release_read();self.release_confirmation();self.loop.call_soon_threadsafe(self.loop.stop)
    self.thread.join(timeout=15)
    if self.thread.is_alive():raise RuntimeError('fixture server did not stop')
   elif self.thread is None and not self.loop.is_closed():self.loop.close()
  finally:
   if self.frontend is not None:
    if self.frontend.poll() is None:
     self.frontend.terminate()
     try:self.frontend.wait(timeout=5)
     except subprocess.TimeoutExpired:self.frontend.kill();self.frontend.wait(timeout=5)
    self.frontend.stdout.close();self.frontend.stderr.close()

def sha_blob(path):
 b=path.read_bytes();return hashlib.sha1(f'blob {len(b)}\0'.encode()+b).hexdigest()

def http_checks(server,ca):
 """Real hybrid TLS + HTTP and native encrypted gateway; no browser claim."""
 checks=[]
 transports=[]
 a,sa=server.session();b,sb=server.session()
 def req(endpoint,token=None,body=None,origin=None):
  headers={'Accept':'application/json'}
  if token:headers['Cookie']='fixture_session='+token
  if origin is not None:headers['Origin']=origin
  if body is not None:headers['Content-Type']='application/json'
  path=endpoint if endpoint.startswith('/') else '/api/v1/object-space/contextual-content/'+endpoint
  payload={'url':server.url+path,'caPath':str(ca),'method':'POST' if body is not None else 'GET','headers':headers,'body':None if body is None else json.dumps(body)}
  result=subprocess.run(['node',str(FIXTURE_DIR/'transport.mjs'),'--request'],input=json.dumps(payload),capture_output=True,text=True,timeout=20)
  if result.returncode:raise RuntimeError('hybrid HTTPS request process failed')
  response=json.loads(result.stdout);transport=response.get('transport')
  assert transport and transport['protocol']=='TLSv1.3' and transport['group']=='X25519MLKEM768' and transport['authorized'] is True and transport['reused'] is False
  transports.append(transport)
  return response['status'],response['headers'],json.loads(response['body'])
 def context(t):
  code,h,d=req('/fixture/context',t);assert code==200 and 'no-store' in h['cache-control'];return {k:v for k,v in d.items() if k!='sessionId'}
 def check(label,expression):
  assert expression,label;checks.append(label)
 scope=context(a)
 check('missing session denied',req('manifest',None,scope,server.url)[0]==403)
 check('missing Origin denied',req('manifest',a,scope)[0]==403)
 check('foreign Origin denied',req('manifest',a,scope,'https://untrusted.example')[0]==403)
 status,headers,index=req('manifest',a,scope,server.url)
 check('authenticated opaque discovery',status==200 and 'no-store' in headers['cache-control'] and MARKER not in json.dumps(index) and 'synthetic-private-record' not in json.dumps(index))
 h=index['entries'][0]['id']; read={**scope,'contentId':h}
 status,headers,value=req('resolve',a,read,server.url)
 check('selected native encrypted detail and no-store',status==200 and value['content']['value']['text']==MARKER and value['readOnly'] is True and 'no-store' in headers['cache-control'])
 check('cross-session handle rejected',req('resolve',b,read,server.url)[0]==403)
 check('different canonical object rejected',req('resolve',a,{**read,'objectId':'obj_'+'b'*32},server.url)[0]==403)
 check('wrong region rejected',req('resolve',a,{**read,'regionId':'object:identity'},server.url)[0]==403)
 check('unexpected request field rejected',req('resolve',a,{**read,'sessionId':sa.session_id},server.url)[0]==400)
 # Every tampering case crosses the real HTTPS route and production verifier.
 original=server.authority.sealed
 bad_records={
  'plaintext provider':{'text':MARKER},
  'invalid signature':replace(original,signature_envelope=b'{}'),
  'wrong AES key':replace(original,payload_key=secrets.token_bytes(32)),
  'wrong pinned signing keys':replace(original,signing_keys=public_signing_keys(generate_hybrid_signing_keys())),
  'wrong source revision':server.authority.make_envelope(scope=replace(server.authority.scope(),source_revision=2)),
  'wrong content kind':server.authority.make_envelope(kind='history'),
  'wrong encryption purpose':server.authority.make_envelope(purpose='different-purpose'),
 }
 try:
  for label,sealed in bad_records.items():
   server.invoke(lambda:setattr(server.authority,'sealed',sealed))
   code,_,denial=req('resolve',a,read,server.url)
   check(label+' rejected over hybrid HTTPS',code==403 and MARKER not in json.dumps(denial))
 finally:server.invoke(lambda:setattr(server.authority,'sealed',original))
 # Replacing a record after successful crypto verification must still fail the
 # exact-record confirmation, even with unchanged scope/revision fields.
 server.pause_confirmation()
 with ThreadPoolExecutor(max_workers=1) as pool:
  future=pool.submit(req,'resolve',a,read,server.url)
  try:
   assert server.authority.confirm_started.wait(5),'confirmation did not start'
   server.invoke(lambda:setattr(server.authority,'sealed',server.authority.make_envelope()))
  finally:server.release_confirmation()
  check('record replacement before final confirmation denied',future.result(timeout=20)[0]==403)
 # Unlike full session revocation below, this deliberately leaves canonical
 # authorization valid. Removing the gateway's final handle check breaks it.
 server.pause_read()
 with ThreadPoolExecutor(max_workers=1) as pool:
  future=pool.submit(req,'resolve',a,read,server.url)
  try:
   assert server.authority.read_started.wait(5),'read did not start'
   server.revoke_handle(sa)
  finally:server.release_read()
  check('broker-only revocation during authorized read denied',future.result(timeout=20)[0]==403)
 # Get a fresh handle before checking revision and full logout independently.
 index=req('manifest',a,scope,server.url)[2];read={**scope,'contentId':index['entries'][0]['id']}
 server.invoke(lambda:server.authority.set_revision(2))
 check('old revision rejected',req('resolve',a,read,server.url)[0]==403)
 scope=context(a);index=req('manifest',a,scope,server.url)[2];read={**scope,'contentId':index['entries'][0]['id']}
 server.pause_read()
 with ThreadPoolExecutor(max_workers=1) as pool:
  future=pool.submit(req,'resolve',a,read,server.url)
  try:
   assert server.authority.read_started.wait(5),'read did not start'
   server.revoke(a,sa)
  finally:server.release_read()
  check('revocation during in-flight HTTP read denied',future.result(timeout=15)[0]==403)
 check('revoked session still denied',req('resolve',a,read,server.url)[0]==403)
 server.revoke(b,sb)
 classical=subprocess.run(['node',str(FIXTURE_DIR/'transport.mjs'),'--request'],input=json.dumps({'url':server.url+'/','caPath':str(ca),'group':'X25519','method':'GET'}),capture_output=True,text=True,timeout=20)
 assert classical.returncode==0
 rejected=json.loads(classical.stdout)
 check('classical-only TLS group rejected before HTTP',rejected.get('status') is None and bool(rejected.get('errorCode')))
 check('every HTTP response used a verified fresh hybrid TLS connection',len(transports)>0 and all(t['group']=='X25519MLKEM768' for t in transports))
 return {'status':'PASS','checks':checks,'verified_hybrid_connections':len(transports),'negotiated_group':'X25519MLKEM768','protocol':'TLSv1.3'}

def node_checks(server,ca):
 """Execute exact JS modules over real TLS. No DOM/browser claim."""
 a,sa=server.session();b,sb=server.session()
 try:
  p=subprocess.run(['node',str(FIXTURE_DIR/'node_probe.mjs')],input=json.dumps({'url':server.url,'tokenA':a,'tokenB':b,'caPath':str(ca)}),text=True,capture_output=True,timeout=30)
  if p.returncode:raise RuntimeError('Node transport probe failed (no credential-bearing stdout logged): '+str(p.returncode))
  result=json.loads(p.stdout)
  assert result['status']=='PASS'
  return result
 finally:
  server.revoke(a,sa);server.revoke(b,sb)

@contextmanager
def temporary_browser_trust(ca):
 """Install one temporary CA in a disposable runner's existing user NSS DB.

 HOME and Chromium policy are not changed. Only our uniquely named CA entry
 is removed afterwards; existing trust entries and database files are retained.
 """
 if os.environ.get('MATUMBO_DISPOSABLE_BROWSER_RUNNER')!='1':
  raise RuntimeError('Browser fixture requires an explicitly disposable browser runner')
 nss=pathlib.Path.home()/'.pki/nssdb';nss.mkdir(parents=True,exist_ok=True)
 if not (nss/'cert9.db').exists():
  subprocess.run(['certutil','-N','--empty-password','-d','sql:'+str(nss)],check=True,capture_output=True)
 nickname='maTumbo fixture '+secrets.token_hex(16)
 subprocess.run(['certutil','-A','-d','sql:'+str(nss),'-n',nickname,'-t','C,,','-i',str(ca)],check=True,capture_output=True)
 try:yield
 finally:subprocess.run(['certutil','-D','-d','sql:'+str(nss),'-n',nickname],check=True,capture_output=True)

def browser_checks(server,ca,out,receipt):
 from playwright.sync_api import sync_playwright,expect
 with temporary_browser_trust(ca),sync_playwright() as p:
  executable=os.environ.get('MATUMBO_CHROMIUM_EXECUTABLE')
  # CI uses the pinned Playwright browser. Never change machine/browser policy.
  # The default sandbox remains enabled for this non-root fixture.
  if os.geteuid()==0:raise RuntimeError('Browser fixture requires a non-root user')
  browser=p.chromium.launch(headless=True,chromium_sandbox=True,**({'executable_path':executable} if executable else {}))
  receipt['browser']=browser.version
  try:
   for mode in ('desktop-mouse','desktop-keyboard','touch-reduced-motion'):
    mobile=mode.startswith('touch');keyboard=mode.endswith('keyboard')
    server.invoke(lambda:server.authority.set_revision(1));server.invoke(lambda:setattr(server.authority,'allowed',True));server.release_read()
    bc=browser.new_context(viewport={'width':390 if mobile else 1365,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce' if mobile else 'no-preference',ignore_https_errors=False)
    sessions=[];checks=[];errors=[]
    try:
     pg=bc.new_page();pg.set_default_timeout(8000);pg.on('pageerror',lambda e:errors.append(str(e)))
     def route_only_fixture(route):
      if route.request.url.startswith(server.url+'/'):route.continue_()
      else:route.abort()
     pg.route('**/*',route_only_fixture)
     pg.goto(server.url+'/',timeout=20000);expect(pg.get_by_role('heading',name='Protected inspection fixture')).to_be_visible();expect(pg.locator('body')).to_have_attribute('data-fixture-ready','true')
     def act(selector):
      target=pg.locator(selector)
      if mobile:target.tap()
      elif keyboard:
       for _ in range(12):
        if target.evaluate('(el)=>el===document.activeElement'):break
        pg.keyboard.press('Tab')
       else:raise AssertionError('Control unreachable by Tab: '+selector)
       pg.keyboard.press('Enter')
      else:target.click()
     def wait_status(s):expect(pg.locator('#status')).to_have_text(s)
     def opened():act('#open');wait_status('Opened');expect(pg.locator('#artifact')).to_be_visible();assert MARKER not in pg.locator('body').inner_text()
     def blank():expect(pg.locator('#detail')).to_have_text('')
     def back():
      if keyboard:pg.keyboard.press('Escape')
      else:act('#back')
      wait_status('Back');blank();expect(pg.locator('#artifact')).to_have_count(0)
     def new_session():
      tok,s=server.session();sessions.append((tok,s));bc.add_cookies([{'name':'fixture_session','value':tok,'url':server.url,'httpOnly':True,'secure':True,'sameSite':'Strict'}]);return tok,s
     act('#open');wait_status('Denied');blank();checks.append('unauthenticated context denied')
     tok,s=new_session();pg.reload();expect(pg.locator('body')).to_have_attribute('data-fixture-ready','true')
     assert pg.evaluate('window.isSecureContext') and pg.evaluate('location.protocol')=='https:';assert pg.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches')==mobile;checks.append('trusted HTTPS and declared motion preference')
     with pg.expect_response(lambda r:r.url.endswith('/manifest')) as resp:opened()
     manifest=resp.value;assert manifest.status==200 and 'no-store' in manifest.headers['cache-control'];assert MARKER not in manifest.text() and 'synthetic-private-record' not in manifest.text();checks.append('opaque discovery over HTTPS')
     with pg.expect_response(lambda r:r.url.endswith('/resolve')) as rr:act('#artifact');wait_status('Read')
     assert rr.value.status==200 and 'no-store' in rr.value.headers['cache-control'];expect(pg.locator('#detail')).to_have_text(MARKER);checks.append('visible trusted input opens selected detail')
     pg.screenshot(path=str(out/(mode+'-read.png')))
     back();checks.append('Back or Escape clears selected detail')
     if keyboard:assert pg.locator('#open').evaluate('(el)=>el===document.activeElement');checks.append('keyboard focus returns to Open')
     opened();server.invoke(lambda:server.authority.set_revision(2))
     with pg.expect_response(lambda r:r.url.endswith('/resolve')) as rr:act('#artifact');wait_status('Denied')
     assert rr.value.status==403;blank();checks.append('stale revision rejects old handle')
     opened();server.revoke(tok,s)
     with pg.expect_response(lambda r:r.url.endswith('/resolve')) as rr:act('#artifact');wait_status('Denied')
     assert rr.value.status==403;blank();checks.append('revoked session rejects old handle')
     tok,s=new_session();opened();server.pause_read()
     try:
      act('#artifact');assert server.authority.read_started.wait(5);back()
     finally:server.release_read()
     assert server.authority.read_finished.wait(5)
     expect(pg.locator('body')).to_have_attribute('data-pending','0');blank();wait_status('Back');checks.append('delayed response cannot restore detail after Back')
     opened();act('#artifact');wait_status('Read');pg.reload();expect(pg.locator('body')).to_have_attribute('data-fixture-ready','true');blank();expect(pg.locator('#artifact')).to_have_count(0);checks.append('reload does not restore private detail')
     # Reopen after reload, then check this document's actual input events.
     opened();act('#artifact');wait_status('Read');back()
     events=pg.evaluate('window.fixtureInputEvents');assert any(e['kind']=='click' and e['trusted'] for e in events)
     if mobile:assert any(e['kind']=='pointer' and e['pointerType']=='touch' and e['trusted'] for e in events)
     elif keyboard:assert any(e['kind']=='key' and e['key']=='Enter' and e['trusted'] for e in events)
     else:assert any(e['kind']=='pointer' and e['pointerType']=='mouse' and e['trusted'] for e in events)
     assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors;checks.append('trusted input events, reachable width and no page errors')
     pg.screenshot(path=str(out/(mode+'-cleared.png')));receipt['runs'].append({'mode':mode,'checks':checks,'trusted_events':sum(e.get('trusted',False) for e in events),'status':'PASS'});print(mode,'PASS',len(checks),flush=True)
    finally:
     server.release_read()
     for tok,s in sessions:server.revoke(tok,s)
     bc.close()
   renderer_browser_checks(browser,server,out,receipt)
  finally:browser.close()

def renderer_browser_checks(browser,server,out,receipt):
 """Real gateway + actual renderer components; not full hosted application.
 Static vendor JS is fulfilled from exact checkout paths only, because the
 original protected response cap deliberately remains 256 KiB.
 The credentialed context/manifest/resolve requests are never intercepted.
 Neighbor/pinned meshes and controls are synthetic component fixtures."""
 from playwright.sync_api import expect
 receipt['renderer_runs']=[]
 assets={ '/vendor/three-r179.1/build/three.module.js','/vendor/three-r179.1/build/three.core.js','/vendor/three-r179.1/examples/jsm/controls/OrbitControls.js'}
 for mode in ('desktop-mouse','desktop-keyboard','touch-reduced-motion'):
  mobile=mode.startswith('touch');keyboard=mode.endswith('keyboard')
  server.invoke(lambda:server.authority.set_revision(1));server.invoke(lambda:setattr(server.authority,'allowed',True));server.release_read()
  tok,s=server.session();bc=browser.new_context(viewport={'width':390 if mobile else 1365,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce' if mobile else 'no-preference',ignore_https_errors=False)
  checks=[];errors=[]
  try:
   bc.add_cookies([{'name':'fixture_session','value':tok,'url':server.url,'httpOnly':True,'secure':True,'sameSite':'Strict'}])
   pg=bc.new_page();pg.set_default_timeout(12000);pg.on('pageerror',lambda e:errors.append(type(e).__name__))
   def route_fixture(route):
    url=route.request.url
    if not url.startswith(server.url+'/'):route.abort();return
    path=url[len(server.url):]
    if path in assets:route.fulfill(status=200,path=str(ROOT/path.lstrip('/')),content_type='text/javascript');return
    route.continue_()
   pg.route('**/*',route_fixture)
   pg.goto(server.url+'/renderer-fixture',timeout=25000);expect(pg.locator('body')).to_have_attribute('data-fixture-ready','true')
   def act(locator):
    if mobile:locator.tap()
    elif keyboard:
     for _ in range(32):
      if locator.evaluate('(el)=>el===document.activeElement'):break
      pg.keyboard.press('Tab')
     else:raise AssertionError('Native keyboard control unreachable')
     pg.keyboard.press('Enter')
    else:locator.click()
   def state():return pg.evaluate('protectedRendererFixture.state()')
   def depth(n):pg.wait_for_function('(n)=>protectedRendererFixture.state().depth===n',arg=n)
   parent=pg.locator('[data-protected-interior-owner="obj_'+'b'*32+'"]')
   child=pg.locator('[data-protected-interior-owner="'+OID+'"]')
   def enter_child():
    try:
     act(parent.get_by_role('button',name='Enter protected object'));depth(2);expect(child).to_be_visible()
    except Exception:
     observed=pg.evaluate('protectedRendererFixture.childEntryDiagnostic()')
     receipt['renderer_entry_failure']={'mode':mode,'step':'enter-protected-child',**observed}
     print('Sanitized child entry failure:',json.dumps(receipt['renderer_entry_failure']),flush=True)
     raise
   def read():
    with pg.expect_response(lambda r:r.url.endswith('/resolve')) as rr:act(child.get_by_role('button',name='Artifact 1'))
    assert rr.value.status==200 and 'no-store' in rr.value.headers['cache-control']
    expect(child.get_by_label('Private artifact detail')).to_contain_text(MARKER)
   def back():
    act(child.get_by_role('button',name='Back'));depth(1);expect(child).to_have_count(0);assert MARKER not in pg.locator('body').inner_text()
   assert pg.evaluate('window.isSecureContext') and pg.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches')==mobile
   act(pg.locator('#parent'));depth(1);expect(parent).to_be_visible()
   act(pg.locator('#neighbor'));act(pg.locator('#pinned'));enter_child()
   assert state()['rendererIdentity'] and state()['parentMounted'] and state()['childMounted'];checks.append('native parent to protected child in existing renderer and movement components')
   assert MARKER not in pg.locator('body').inner_text()
   read();snapshot=state();assert MARKER not in json.dumps(snapshot) and snapshot['protected'];checks.append('real encrypted gateway read appears only in object-local DOM')
   act(pg.locator('#neighbor'));act(pg.locator('#pinned'));snapshot=state()
   assert snapshot['neighborCount']==2 and snapshot['pinCount']==2 and snapshot['neighborVisible'] and snapshot['pinnedVisible'] and snapshot['rendererIdentity'];checks.append('independent synthetic neighboring and pinned mesh controls retained')
   pg.screenshot(path=str(out/(mode+'-3d-read.png')))
   back();checks.append('Back removes private surface and retains parent')
   pg.evaluate('protectedRendererFixture.moveChild(true)');act(parent.get_by_role('button',name='Enter protected object'));expect(parent.get_by_role('status')).to_have_text('Access denied or no longer current');assert state()['depth']==1;checks.append('old parent route rejects changed canonical child')
   pg.evaluate('protectedRendererFixture.moveChild(false)');enter_child()
   original=server.authority.sealed
   server.invoke(lambda:setattr(server.authority,'sealed',replace(original,ciphertext=b'{}')))
   try:
    with pg.expect_response(lambda r:r.url.endswith('/resolve')) as rr:act(child.get_by_role('button',name='Artifact 1'))
    assert rr.value.status==403;expect(child.get_by_role('status')).to_have_text('Access denied or no longer current');expect(child.get_by_label('Private artifact detail')).to_have_text('')
   finally:server.invoke(lambda:setattr(server.authority,'sealed',original))
   checks.append('tampered encrypted record rejected through real gateway')
   read();server.pause_read()
   try:
    act(child.get_by_role('button',name='Artifact 1'));assert server.authority.read_started.wait(5)
    server.revoke(tok,s);pg.evaluate('protectedRendererFixture.invalidate()');expect(child.get_by_label('Private artifact detail')).to_have_text('')
   finally:server.release_read()
   expect(child.get_by_role('status')).to_have_text('Access denied or no longer current');expect(child.get_by_label('Private artifact detail')).to_have_text('');checks.append('revocation and host invalidation clear in-flight read')
   back();act(parent.get_by_role('button',name='Enter protected object'));expect(parent.get_by_role('status')).to_have_text('Access denied or no longer current');assert state()['depth']==1;checks.append('unauthorized session cannot re-enter protected child')
   events=state()['events'];assert any(e['type']=='click' for e in events)
   if mobile:assert any(e['pointerType']=='touch' for e in events)
   elif keyboard:assert any(e['key']=='Enter' for e in events)
   else:assert any(e['pointerType']=='mouse' for e in events)
   assert not errors and pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   pg.reload();expect(pg.locator('body')).to_have_attribute('data-fixture-ready','true');assert MARKER not in pg.locator('body').inner_text();assert state()['depth']==0;checks.append('reload and native input evidence; no page errors')
   receipt['renderer_runs'].append({'mode':mode,'status':'PASS','checks':checks,'scope':'real encrypted HTTPS plus existing Three.js interior/movement components; synthetic neighboring meshes and host invalidation'})
   print(mode,'3D component PASS',len(checks),flush=True)
  finally:
   server.release_read();server.revoke(tok,s);bc.close()

def reserve_output(path):
 out=path.resolve()
 if out.exists() and any(out.iterdir()):raise RuntimeError('Evidence directory must be empty; previous receipts are preserved')
 out.mkdir(parents=True,exist_ok=True)
 return out

def run():
 parser=argparse.ArgumentParser();parser.add_argument('--mode',choices=('http','browser','all'),default='all');parser.add_argument('--output',type=pathlib.Path,default=ROOT/'browser-evidence/protected-objectspace');args=parser.parse_args()
 if sys.flags.optimize:raise RuntimeError('Acceptance assertions must not be disabled')
 out=reserve_output(args.output)
 receipt={'schema':'matumbo.protected-inspection-ci/3','reviewed_source_commit':REVIEWED_COMMIT,'checkout_commit':None,'scope':'Native encrypted gateway, real hybrid HTTPS, exact client and protected inspection adapter. Synthetic identity/custody; additional native Three.js component placement gate, synthetic neighbor meshes; not full application/hosted placement, physical phone, production activation or a proof of Omega mathematics.','source_blob_sha1':{},'runs':[],'http':{'status':'NOT_RUN'},'node':{'status':'NOT_RUN'},'browser_status':'NOT_RUN','status':'FAIL','mode':args.mode,'tls_metadata_source':'fresh TLS1.3 handshake at single-group Node/OpenSSL terminator; private authenticated Unix channel; client-observed group in HTTP and Node checks'}
 try:
  if (ROOT/'.git').exists():receipt['checkout_commit']=subprocess.check_output(['git','-C',str(ROOT),'rev-parse','HEAD'],text=True).strip()
  for path,expected in {**SOURCES,**RENDERER_SOURCES}.items():
   actual=sha_blob(ROOT/path);assert actual==expected,(path,actual,'reviewed source changed');receipt['source_blob_sha1'][path]=actual
  with tempfile.TemporaryDirectory(prefix='matumbo-browser-') as td:
   tmp=pathlib.Path(td);certificates(tmp);server=FixtureServer(tmp)
   try:
    server.start();receipt['tls_server_policy']=server.tls_policy
    if args.mode in ('http','all'):
     receipt['http']=http_checks(server,tmp/'ca.pem');print('HTTP PASS',len(receipt['http']['checks']),flush=True)
     receipt['node']=node_checks(server,tmp/'ca.pem');print('Node transport PASS',len(receipt['node']['checks']),flush=True)
     focused=subprocess.run(['node','--test','tests/object-space-runtime.test.mjs'],cwd=ROOT,text=True,capture_output=True,timeout=90)
     summary=[line for line in focused.stdout.splitlines() if line.startswith(('# tests ','# pass ','# fail ','# skipped '))]
     receipt['protected_runtime_node']={'status':'PASS' if focused.returncode==0 else 'FAIL','summary':summary}
     print('Protected runtime Node',receipt['protected_runtime_node'],flush=True)
     if focused.returncode:raise RuntimeError('Protected runtime focused regression failed: '+str(focused.returncode))
    if args.mode in ('browser','all'):
     receipt['browser_status']='RUNNING';browser_checks(server,tmp/'ca.pem',out,receipt);receipt['browser_status']='PASS'
   finally:server.stop()
  receipt['status']='PASS' if args.mode!='http' else 'PREFLIGHT_PASS'
 except BaseException as e:
  # No credentials, HTML, or response values in failure receipts.
  message=str(e)
  if 'ERR_BLOCKED_BY_ADMINISTRATOR' in message or "Executable doesn't exist" in message or 'requires a non-root user' in message or 'requires an explicitly disposable' in message:
   receipt['browser_status']='BLOCKED';receipt['status']='BLOCKED';receipt['failure_class']=type(e).__name__;raise SystemExit(2) from e
  if receipt['browser_status']=='RUNNING':receipt['browser_status']='FAIL'
  receipt['failure_class']=type(e).__name__;raise
 finally:(out/'protected-browser-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
if __name__=='__main__':run()
