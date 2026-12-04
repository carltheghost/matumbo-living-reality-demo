"""Authoritative, capability-gated WebSocket rooms with SQLite checkpoints.

Single process by design. Run behind trusted HTTPS; never scale replicas against
independent SQLite files. Invite links are bearer capabilities, not verified human
identities. No camera frames or raw gaze observations are accepted by this API.
"""
from __future__ import annotations
import asyncio, base64, copy, hashlib, hmac, json, math, os, re, secrets, sqlite3, time
from pathlib import Path
from urllib.parse import urlsplit
from collections import defaultdict, deque
import numpy as np
from aiohttp import web, WSMsgType
from .geometry import Geometry, vec
from .adaptive import RoomRule, Guidance
from .reference import HyperBall
from .config import normalize_origin, public_origin
from .readiness import inspect_assets, report as readiness_report

ROOT=Path(__file__).resolve().parents[1]
ID=re.compile(r'^[A-Za-z0-9_-]{1,80}$')

def dumps(x):return json.dumps(x,separators=(',',':'),allow_nan=False)
def digest(s):return hashlib.sha256(s.encode()).hexdigest()
def token():return secrets.token_urlsafe(32)
def require(ok,message):
    if not ok:raise ValueError(message)
def finite(x,low=-100,high=100):
    require(type(x) in (int,float) and math.isfinite(x) and low<=x<=high,'Invalid numeric value');return float(x)

class Store:
    def __init__(self,path):
        self.db=sqlite3.connect(str(path));self.db.execute('PRAGMA journal_mode=WAL');self.db.execute('PRAGMA synchronous=FULL')
        self.db.executescript('''CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,state TEXT NOT NULL,updated REAL);
        CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,room TEXT,role TEXT,expires REAL);
        CREATE TABLE IF NOT EXISTS events(room TEXT,seq INTEGER,kind TEXT,actor TEXT,payload TEXT,state TEXT,created REAL,PRIMARY KEY(room,seq));
        CREATE TABLE IF NOT EXISTS receipts(room TEXT,credential TEXT,id TEXT,bodyhash TEXT,response TEXT,PRIMARY KEY(room,credential,id));
        CREATE TABLE IF NOT EXISTS home_anchors(
          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,
          owner_id TEXT NOT NULL, revision INTEGER NOT NULL, record TEXT NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(world_id,world_version,object_id));
        CREATE TABLE IF NOT EXISTS home_anchor_deeds(
          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,
          sequence INTEGER NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL, payload TEXT NOT NULL,
          created REAL NOT NULL, PRIMARY KEY(world_id,world_version,object_id,sequence));
        CREATE TABLE IF NOT EXISTS home_anchor_recovery_leases(
          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,
          lease_id TEXT NOT NULL, revision INTEGER NOT NULL, expires REAL NOT NULL,
          PRIMARY KEY(world_id,world_version,object_id));''')
        self.db.commit()
    def grant(self,room,role,lifetime=86400):
        value=token();self.db.execute('INSERT INTO tokens VALUES(?,?,?,?)',(digest(value),room,role,time.time()+lifetime));self.db.commit();return value
    def auth(self,room,value):
        require(isinstance(value,str) and len(value)<200,'Invalid invitation')
        row=self.db.execute('SELECT role,expires FROM tokens WHERE hash=? AND room=?',(digest(value),room)).fetchone()
        require(row is not None and row[1]>time.time(),'Invitation expired, revoked or invalid')
        return row[0]
    def persist(self,room,kind,actor,payload,receipt=None):
        state=dumps(room.snapshot());now=time.time()
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO rooms VALUES(?,?,?)',(room.id,state,now))
            self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?,?)',(room.id,room.sequence,kind,actor,dumps(payload),state,now))
            if receipt:self.db.execute('INSERT INTO receipts VALUES(?,?,?,?,?)',(room.id,*receipt))
            # Bounded retained history; sequence never rewinds. User can export earlier.
            self.db.execute('DELETE FROM events WHERE room=? AND seq < ?',(room.id,room.sequence-300))
            self.db.execute('DELETE FROM receipts WHERE room=? AND rowid NOT IN (SELECT rowid FROM receipts WHERE room=? ORDER BY rowid DESC LIMIT 1200)',(room.id,room.id))

class Room:
    def __init__(self,id,geometry,rule,name='Shared workshop',seed=None):
        self.id,self.name,self.geometry=id,name,geometry;self.rule=rule
        self.grid=geometry.sample_grid();self.guide=Guidance(geometry,self.grid,rule)
        d=geometry.d
        self.entities={}
        for i,label in enumerate(['Relic','Workpiece','Portal marker']):
            q=np.zeros(d);q[:3]=[-1.2+i*1.15,.25+(-1)**i*.4,.25]
            p,_=geometry.canonical(q)
            self.entities['relic-'+str(i)]={'id':'relic-'+str(i),'name':label,'q':p.q.tolist(),'chart':p.chart,'radius':.25,'revision':0,'source':None}
        if seed:
            require(geometry.kind=='flat','Publish existing objects only to a flat space; use explicit transport for curved spaces')
            require(isinstance(seed,list) and 0<len(seed)<=32,'Publish 1–32 named objects')
            ents={}
            for e in seed:
                name=e.get('id');require(isinstance(name,str) and ID.fullmatch(name),'Invalid source object identity')
                require(name not in ents,'Duplicate source identity')
                q=vec(e.get('q'),d);p,_=geometry.canonical(q)
                ents[name]={'id':name,'name':str(e.get('name','Object'))[:48],'q':p.q.tolist(),'chart':p.chart,'radius':finite(e.get('radius',.25),.02,2),'revision':0,'source':e.get('source') if isinstance(e.get('source'),str) else None}
            self.entities=ents
        self.sequence=0;self.leases={};self.sessions={};self.observer_history={};self.updated=False
    def snapshot(self):
        return {'schema':'viva-shared/1','room':self.id,'name':self.name,'geometry':self.geometry.describe(),'sequence':self.sequence,
                'entities':copy.deepcopy(self.entities),'guide':self.guide.state(),'observers':copy.deepcopy(self.observer_history)}
    @classmethod
    def restore(cls,s,rule):
        g=s['geometry'];r=cls(s['room'],Geometry(g['kind'],g['dimension'],g.get('metric')),rule,s['name'])
        r.entities=s['entities'];r.sequence=s['sequence'];r.guide.restore(s['guide']);r.observer_history=s.get('observers',{});return r
    def public(self,grid=False):
        s=self.snapshot();s['leases']={k:{'actor':v['actor'],'expires':v['expires']} for k,v in self.leases.items()}
        s['participants']=[{'id':sid,'name':x['name'],'role':x['role'],'observer':x.get('observer')} for sid,x in self.sessions.items()]
        if grid:s['grid']=self.grid
        return s

class Hub:
    def __init__(self,db,origin=None,create_key=None):
        self.store=Store(db);self.rule=RoomRule();self.rooms={};self.origin=normalize_origin(origin);self.create_key=create_key;self.rate=defaultdict(deque);self.task=None
    def room(self,id):
        if id not in self.rooms:
            row=self.store.db.execute('SELECT state FROM rooms WHERE id=?',(id,)).fetchone();require(row is not None,'No such room')
            self.rooms[id]=Room.restore(json.loads(row[0]),self.rule)
        return self.rooms[id]
    def check_rate(self,key,limit,seconds):
        now=time.monotonic();q=self.rate[key]
        while q and q[0]<now-seconds:q.popleft()
        require(len(q)<limit,'Too many requests; pause and retry');q.append(now)
        if len(self.rate)>5000:
            for k in list(self.rate):
                if not self.rate[k] or self.rate[k][-1]<now-120:del self.rate[k]
    def origin_ok(self,request):
        origin=request.headers.get('Origin')
        allowed=self.origin or (request.scheme+'://'+request.host)
        return not origin or origin==allowed
    async def send(self,ws,obj):
        try:await asyncio.wait_for(ws.send_str(dumps(obj)),timeout=2)
        except (ConnectionError,RuntimeError,asyncio.TimeoutError):await ws.close(code=1013,message=b'Slow client; reconnect for current state')
    async def broadcast(self,r,grid=False):
        message={'type':'state','state':r.public(grid)}
        await asyncio.gather(*(self.send(x['ws'],message) for x in list(r.sessions.values())),return_exceptions=True)
    def commit(self,r,kind,actor,payload,receipt=None):
        r.sequence+=1;self.store.persist(r,kind,actor,payload,receipt)
    async def loop(self):
        checkpoint=0
        while True:
            await asyncio.sleep(.12);checkpoint+=1
            for r in list(self.rooms.values()):
                if not r.sessions:continue
                now=time.time()
                for session in list(r.sessions.values()):
                    if session['expires']<=now:
                        await session['ws'].close(code=1008,message=b'Invitation expired')
                lost=[id for id,l in r.leases.items() if l['expires']<=now]
                for id in lost:del r.leases[id]
                if lost:self.commit(r,'lease-expired','server',{'entities':lost})
                changed=r.guide.step(3)
                if changed:r.updated=True
                if checkpoint%16==0 and r.updated:
                    self.commit(r,'field-checkpoint','server',{'tick':r.guide.tick,'model':r.rule.version})
                    r.updated=False
                # Slow presence heartbeat remains; no endless dense idle-field broadcasts.
                if changed or lost or checkpoint%16==0:await self.broadcast(r)

    def objectspace_origin(self,request):
        origin=request.headers.get('Origin')
        allowed={x.strip() for x in os.getenv('VIVA_OBJECTSPACE_ALLOWED_ORIGINS','').split(';') if x.strip()}
        return bool(origin and origin in allowed)
    def objectspace_cors(self,request,response):
        origin=request.headers.get('Origin')
        if origin and self.objectspace_origin(request):
            response.headers['Access-Control-Allow-Origin']=origin
            response.headers['Access-Control-Allow-Credentials']='true'
            response.headers['Access-Control-Allow-Methods']='GET, PUT, POST, OPTIONS'
            response.headers['Access-Control-Allow-Headers']='Authorization, Content-Type, If-Match'
            response.headers['Vary']='Origin'
        response.headers['Cache-Control']='no-store'
        return response
    def objectspace_auth(self,request,system=False,read_only=False):
        header=request.headers.get('Authorization','')
        if not header.startswith('Bearer '): raise web.HTTPUnauthorized(text='ObjectSpace capability required')
        token_value=header[7:]
        parts=token_value.split('.')
        secret=os.getenv('VIVA_OBJECTSPACE_JWT_SECRET','')
        if len(parts)!=3 or len(secret)<32: raise web.HTTPServiceUnavailable(text='ObjectSpace session capability is not configured')
        signing_input=(parts[0]+'.'+parts[1]).encode()
        expected=base64.urlsafe_b64encode(hmac.new(secret.encode(),signing_input,hashlib.sha256).digest()).rstrip(b'=').decode()
        if not hmac.compare_digest(parts[2],expected): raise web.HTTPUnauthorized(text='ObjectSpace capability signature invalid')
        try:
            decode=lambda value:base64.urlsafe_b64decode(value+'='*((-len(value))%4))
            header_data=json.loads(decode(parts[0]));claims=json.loads(decode(parts[1]))
        except Exception as exc:raise ValueError('ObjectSpace capability malformed') from exc
        if header_data.get('alg')!='HS256' or header_data.get('typ','JWT')!='JWT': raise web.HTTPUnauthorized(text='ObjectSpace capability algorithm invalid')
        now=time.time()
        if type(claims.get('exp')) not in (int,float) or claims['exp']<=now: raise web.HTTPUnauthorized(text='ObjectSpace capability expired')
        if claims['exp']-now>600: raise web.HTTPUnauthorized(text='ObjectSpace capability lifetime too long')
        if type(claims.get('iat')) not in (int,float) or claims['iat']>now+30 or now-claims['iat']>600:
            raise web.HTTPUnauthorized(text='ObjectSpace capability issued-at invalid')
        if claims.get('nbf',0)>now: raise web.HTTPUnauthorized(text='ObjectSpace capability not active')
        if claims.get('iss')!=os.getenv('VIVA_OBJECTSPACE_ISSUER','matumbo-auth'): raise web.HTTPUnauthorized(text='ObjectSpace capability issuer invalid')
        if claims.get('aud')!=os.getenv('VIVA_OBJECTSPACE_AUDIENCE','matumbo-living-reality'): raise web.HTTPUnauthorized(text='ObjectSpace capability audience invalid')
        scopes=claims.get('scope',[])
        if isinstance(scopes,str):scopes=scopes.split()
        required='objectspace:recovery' if system else 'objectspace:owner'
        if system and required not in scopes:
            raise web.HTTPForbidden(text='ObjectSpace capability scope denied')
        if read_only and not any(scope in scopes for scope in ('objectspace:read','objectspace:owner','objectspace:recovery')):
            raise web.HTTPForbidden(text='ObjectSpace read capability scope denied')
        if not system and not read_only and required not in scopes:
            raise web.HTTPForbidden(text='ObjectSpace owner capability scope denied')
        principal=claims.get('sub')
        if not isinstance(principal,str) or not principal: raise web.HTTPUnauthorized(text='ObjectSpace capability subject missing')
        world=request.match_info.get('world_id')
        allowed_worlds=claims.get('worlds')
        if not isinstance(allowed_worlds,list) or world not in allowed_worlds: raise web.HTTPForbidden(text='ObjectSpace world scope denied')
        object_id=request.match_info.get('object_id')
        allowed_objects=claims.get('objects')
        if allowed_objects is not None and (not isinstance(allowed_objects,list) or object_id not in allowed_objects):
            raise web.HTTPForbidden(text='ObjectSpace object scope denied')
        return principal
    def objectspace_path(self,request):
        world=request.match_info['world_id'];version=request.match_info['world_version'];object_id=request.match_info['object_id']
        require(all(isinstance(x,str) and 1<=len(x)<=256 for x in (world,version,object_id)),'Invalid ObjectSpace identity')
        return world,version,object_id
    async def objectspace_options(self,request):
        require(self.objectspace_origin(request),'Origin not allowed')
        return self.objectspace_cors(request,web.Response(status=204))
    async def objectspace_anchor_get(self,request):
        require(self.objectspace_origin(request),'Origin not allowed')
        self.check_rate('objectspace-read:'+(request.remote or '?'),120,60)
        self.objectspace_auth(request,False,read_only=True)
        world,version,object_id=self.objectspace_path(request)
        row=self.store.db.execute('SELECT record FROM home_anchors WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
        if row is None: return self.objectspace_cors(request,web.json_response({'error':'HOME_ANCHOR_NOT_FOUND'},status=404))
        return self.objectspace_cors(request,web.json_response({'anchor':json.loads(row[0])}))
    async def objectspace_anchor_put(self,request):
        require(self.objectspace_origin(request),'Origin not allowed')
        self.check_rate('objectspace-write:'+(request.remote or '?'),30,60)
        principal=self.objectspace_auth(request,False)
        world,version,object_id=self.objectspace_path(request)
        data=await request.json(loads=lambda raw:json.loads(raw,parse_constant=lambda x:(_ for _ in ()).throw(ValueError('Nonfinite JSON'))))
        require(isinstance(data,dict) and isinstance(data.get('anchor'),dict),'Anchor record required')
        anchor=data['anchor'];operation=data.get('operation')
        require(anchor.get('schema')=='matumbo.home-anchor/v1' and anchor.get('worldId')==world and
                anchor.get('worldVersion')==version and anchor.get('objectId')==object_id,'Anchor identity mismatch')
        anchor_id=anchor.get('anchorId')
        require(isinstance(anchor_id,str) and 1<=len(anchor_id)<=512,'Stable home-anchor ID required')
        owner=anchor.get('ownerId')
        if not owner or principal!=owner: raise web.HTTPForbidden(text='Only the canonical owner may change this anchor')
        require(anchor.get('coordinateFrame')=='parent-local','Parent-relative anchor required')
        require(anchor.get('provenance')=='owner-approved' and anchor.get('movePolicy')=='owner','Owner-approved anchor authority required')
        require(anchor.get('recoveryPolicy','manual') in ('manual','system-recovery'),'Invalid home-anchor recovery policy')
        transform=anchor.get('localTransform') or {}
        for field in ('position','rotation','scale'):
            value=transform.get(field)
            require(isinstance(value,dict) and all(type(value.get(axis)) in (int,float) and math.isfinite(value[axis]) for axis in ('x','y','z')),'Invalid anchor transform')
        require(all(transform['scale'][axis]>0 for axis in ('x','y','z')),'Anchor scale must be positive')
        tolerance=anchor.get('toleranceFraction')
        require(type(tolerance) in (int,float) and math.isfinite(tolerance) and abs(tolerance-0.05)<1e-12,'Canonical anchor tolerance must be 0.05')
        expected_dmax=0.05*max(transform['scale'].values())
        require(type(anchor.get('dmax')) in (int,float) and math.isfinite(anchor['dmax']) and abs(anchor['dmax']-expected_dmax)<1e-9,'Scale-aware Dmax mismatch')
        require(type(anchor.get('revision')) is int and anchor['revision']>=0 and anchor.get('placementRevision')==anchor['revision'],'Invalid anchor revision')
        expected=request.headers.get('If-Match')
        now=time.time()
        try:
            with self.store.db:
                self.store.db.execute('BEGIN IMMEDIATE')
                row=self.store.db.execute('SELECT owner_id,revision FROM home_anchors WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
                if operation=='owner-register':
                    if expected!='absent' or row is not None or anchor['revision']!=0: raise web.HTTPConflict(text='Anchor already exists or initial revision invalid')
                    self.store.db.execute('INSERT INTO home_anchors VALUES(?,?,?,?,?,?,?)',(world,version,object_id,owner,0,dumps(anchor),now))
                    deed={'kind':'home-anchor-registered','revision':0,'parentObjectId':anchor.get('parentObjectId')}
                    self.store.db.execute('INSERT INTO home_anchor_deeds VALUES(?,?,?,?,?,?,?,?)',(world,version,object_id,0,'home-anchor-registered',owner,dumps(deed),now))
                elif operation=='owner-relocate':
                    if row is None or expected is None or not expected.isdigit() or int(expected)!=row[1] or row[0]!=owner:
                        raise web.HTTPConflict(text='Home anchor revision conflict')
                    lease=self.store.db.execute('SELECT expires FROM home_anchor_recovery_leases WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
                    if lease and lease[0]>now: raise web.HTTPConflict(text='System recovery is in progress')
                    if lease: self.store.db.execute('DELETE FROM home_anchor_recovery_leases WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id))
                    if anchor['revision']!=row[1]+1: raise web.HTTPConflict(text='Next anchor revision required')
                    previous=json.loads(self.store.db.execute('SELECT record FROM home_anchors WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()[0])
                    if previous.get('anchorId')!=anchor_id: raise web.HTTPConflict(text='Canonical anchor identity cannot be replaced')
                    updated=self.store.db.execute('UPDATE home_anchors SET revision=?,record=?,updated=? WHERE world_id=? AND world_version=? AND object_id=? AND revision=?',
                      (anchor['revision'],dumps(anchor),now,world,version,object_id,row[1]))
                    if updated.rowcount!=1: raise web.HTTPConflict(text='Home anchor compare-and-swap lost')
                    sequence=self.store.db.execute('SELECT COALESCE(MAX(sequence),-1)+1 FROM home_anchor_deeds WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()[0]
                    deed={'kind':'home-anchor-relocated','previousRevision':row[1],'nextRevision':anchor['revision'],
                      'from':previous.get('localTransform'),'to':anchor.get('localTransform'),'parentObjectId':anchor.get('parentObjectId')}
                    self.store.db.execute('INSERT INTO home_anchor_deeds VALUES(?,?,?,?,?,?,?,?)',(world,version,object_id,sequence,'home-anchor-relocated',owner,dumps(deed),now))
                else: raise web.HTTPBadRequest(text='Unsupported home-anchor operation')
        except sqlite3.IntegrityError:
            raise web.HTTPConflict(text='Home anchor already registered')
        return self.objectspace_cors(request,web.json_response({'anchor':anchor},status=201 if operation=='owner-register' else 200))
    async def objectspace_anchor_recovery(self,request):
        require(self.objectspace_origin(request),'Origin not allowed')
        self.check_rate('objectspace-recovery:'+(request.remote or '?'),60,60)
        principal=self.objectspace_auth(request,True)
        world,version,object_id=self.objectspace_path(request)
        data=await request.json()
        if data.get('policy')!='system-recovery': raise web.HTTPForbidden(text='Explicit system-recovery policy required')
        expected=request.headers.get('If-Match','')
        if not expected.isdigit(): raise web.HTTPConflict(text='Expected anchor revision required')
        now=time.time()
        lease_id=secrets.token_urlsafe(24);expires=now+30
        with self.store.db:
            self.store.db.execute('BEGIN IMMEDIATE')
            row=self.store.db.execute('SELECT revision,record FROM home_anchors WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
            if row is None or row[0]!=int(expected): raise web.HTTPConflict(text='Stale home-anchor recovery report')
            anchor=json.loads(row[1])
            if data.get('parentObjectId')!=(anchor.get('parentObjectId')): raise web.HTTPConflict(text='Anchor parent changed')
            if anchor.get('recoveryPolicy')!='system-recovery': raise web.HTTPForbidden(text='Anchor does not authorize automatic system recovery')
            active=self.store.db.execute('SELECT expires FROM home_anchor_recovery_leases WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
            if active and active[0]>now: raise web.HTTPConflict(text='Another recovery is in progress')
            self.store.db.execute('INSERT OR REPLACE INTO home_anchor_recovery_leases VALUES(?,?,?,?,?,?)',(world,version,object_id,lease_id,row[0],expires))
            sequence=self.store.db.execute('SELECT COALESCE(MAX(sequence),-1)+1 FROM home_anchor_deeds WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()[0]
            deed={'kind':'home-anchor-system-recovery-authorized','expectedRevision':row[0],'policy':'system-recovery','leaseId':lease_id}
            self.store.db.execute('INSERT INTO home_anchor_deeds VALUES(?,?,?,?,?,?,?,?)',(world,version,object_id,sequence,'home-anchor-system-recovery-authorized',principal,dumps(deed),now))
        return self.objectspace_cors(request,web.json_response({'authorized':True,'expectedRevision':int(expected),
          'leaseId':lease_id,'expiresAt':expires,'canonicalAnchorChanged':False}))
    async def objectspace_anchor_recovery_complete(self,request):
        require(self.objectspace_origin(request),'Origin not allowed')
        principal=self.objectspace_auth(request,True)
        world,version,object_id=self.objectspace_path(request)
        data=await request.json()
        expected=request.headers.get('If-Match','')
        lease_id=data.get('leaseId')
        if not expected.isdigit() or not isinstance(lease_id,str): raise web.HTTPConflict(text='Recovery lease and revision required')
        now=time.time()
        with self.store.db:
            self.store.db.execute('BEGIN IMMEDIATE')
            lease=self.store.db.execute('SELECT lease_id,revision,expires FROM home_anchor_recovery_leases WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
            anchor=self.store.db.execute('SELECT revision FROM home_anchors WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()
            if not lease or lease[0]!=lease_id or lease[1]!=int(expected) or lease[2]<=now or not anchor or anchor[0]!=int(expected):
                raise web.HTTPConflict(text='Recovery lease expired or anchor revision changed')
            self.store.db.execute('DELETE FROM home_anchor_recovery_leases WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id))
            sequence=self.store.db.execute('SELECT COALESCE(MAX(sequence),-1)+1 FROM home_anchor_deeds WHERE world_id=? AND world_version=? AND object_id=?',(world,version,object_id)).fetchone()[0]
            deed={'kind':'home-anchor-system-recovery-applied','expectedRevision':int(expected),'leaseId':lease_id}
            self.store.db.execute('INSERT INTO home_anchor_deeds VALUES(?,?,?,?,?,?,?,?)',(world,version,object_id,sequence,'home-anchor-system-recovery-applied',principal,dumps(deed),now))
        return self.objectspace_cors(request,web.json_response({'completed':True,'expectedRevision':int(expected),'canonicalAnchorChanged':False}))

    async def create(self,request):
        self.check_rate('create:'+(request.remote or '?'),10,60)
        require(self.origin_ok(request),'Origin not allowed')
        data=await request.json(loads=lambda s:json.loads(s,parse_constant=lambda x:(_ for _ in ()).throw(ValueError('Nonfinite JSON'))))
        require(isinstance(data,dict),'Expected JSON object')
        if self.create_key:require(hmac.compare_digest(str(data.get('createKey','')),self.create_key),'Server creation key required')
        count=self.store.db.execute('SELECT COUNT(*) FROM rooms').fetchone()[0];require(count<64,'Server room capacity reached')
        d=data.get('dimension',4);g=Geometry(data.get('geometry','flat'),d,data.get('metric'))
        name=data.get('name','Shared workshop');require(isinstance(name,str) and 1<=len(name)<=60,'Room name must be 1–60 characters')
        r=Room(secrets.token_urlsafe(12),g,self.rule,name,data.get('entities'));self.rooms[r.id]=r
        self.commit(r,'created','owner',{'dimension':d,'geometry':g.kind})
        owner=self.store.grant(r.id,'owner',30*86400)
        return web.json_response({'room':r.id,'token':owner,'role':'owner','expires_days':30})
    def request_auth(self,request):
        value=request.headers.get('Authorization','');require(value.startswith('Bearer '),'Invitation required')
        id=request.match_info['room'];role=self.store.auth(id,value[7:]);return self.room(id),role
    async def history(self,request):
        r,role=self.request_auth(request)
        rows=self.store.db.execute('SELECT seq,kind,actor,payload,state,created FROM events WHERE room=? ORDER BY seq',(r.id,)).fetchall()
        return web.json_response({'schema':'viva-history/1','retention':'latest 301 checkpoints/accepted events','firstSequence':rows[0][0] if rows else None,
          'events':[{'sequence':a,'kind':b,'actor':c,'payload':json.loads(d),'state':json.loads(e),'created':f} for a,b,c,d,e,f in rows]})
    async def export(self,request):
        r,_=self.request_auth(request);return web.json_response(r.snapshot())
    async def invite(self,request):
        require(self.origin_ok(request),'Origin not allowed');r,role=self.request_auth(request);require(role=='owner','Only the owner can issue invitations')
        data=await request.json();target=data.get('role','editor');require(target in ('editor','viewer'),'Choose editor or viewer')
        value=self.store.grant(r.id,target,86400)
        return web.json_response({'room':r.id,'token':value,'role':target,'expires_hours':24})
    async def revoke(self,request):
        require(self.origin_ok(request),'Origin not allowed');r,role=self.request_auth(request);require(role=='owner','Only the owner can revoke invitations')
        with self.store.db:self.store.db.execute('DELETE FROM tokens WHERE room=? AND role != ?',(r.id,'owner'))
        for x in list(r.sessions.values()):
            if x['role']!='owner':await x['ws'].close(code=1008,message=b'Invitation revoked')
        return web.json_response({'revoked':True})
    async def socket(self,request):
        require(self.origin_ok(request),'Origin not allowed')
        ws=web.WebSocketResponse(max_msg_size=32768,heartbeat=20,compress=False)
        await ws.prepare(request);r=None;actor=None
        try:
            first=await asyncio.wait_for(ws.receive_json(),8)
            require(isinstance(first,dict) and first.get('type')=='join','Explicit join required')
            rid=first.get('room');require(isinstance(rid,str) and ID.fullmatch(rid),'Invalid room')
            credential=first.get('token','');role=self.store.auth(rid,credential);key=digest(credential)
            r=self.room(rid);require(len(r.sessions)<12,'This room is full')
            actor=secrets.token_urlsafe(9);name=first.get('name','Guest');require(isinstance(name,str) and 1<=len(name)<=32,'Name must be 1–32 characters')
            r.sessions[actor]={'ws':ws,'name':name,'role':role,'observer':None,'credential':key,'expires':self.store.db.execute('SELECT expires FROM tokens WHERE hash=?',(key,)).fetchone()[0]}
            await self.send(ws,{'type':'joined','actor':actor,'role':role,'state':r.public(True)})
            await self.broadcast(r)
            async for raw in ws:
                if raw.type!=WSMsgType.TEXT:
                    if raw.type==WSMsgType.ERROR:break
                    continue
                msg={}
                try:
                    self.check_rate('socket:'+actor,80,1)
                    msg=json.loads(raw.data,parse_constant=lambda x:(_ for _ in ()).throw(ValueError('Invalid nonfinite JSON')))
                    require(isinstance(msg,dict),'Expected an object')
                    # Revalidate revocation/expiry on every command, not just at join.
                    self.store.auth(r.id,credential)
                    if msg.get('type') in ('presence','observer_move'):
                        if msg['type']=='presence':
                            q=vec(msg.get('q'),r.geometry.d);p,_=r.geometry.canonical(q,chart=msg.get('chart','a'))
                        else:
                            axis=msg.get('axis');require(type(axis)is int and 0<=axis<r.geometry.d,'Choose an active spatial axis')
                            old=r.sessions[actor].get('observer') or {'q':[0.]*r.geometry.d,'chart':'a'}
                            direction=np.zeros(r.geometry.d);direction[axis]=1
                            p=r.geometry.move(old['q'],direction,finite(msg.get('distance'),-.5,.5),old['chart'])
                        observer={'q':p.q.tolist(),'chart':p.chart}
                        r.sessions[actor]['observer']=observer
                        r.observer_history[actor]={'name':r.sessions[actor]['name'],**observer}
                        while len(r.observer_history)>32:del r.observer_history[next(iter(r.observer_history))]
                        if msg['type']=='observer_move':await self.send(ws,{'type':'observer','id':msg.get('id'),'observer':observer})
                        continue
                    if msg.get('type')=='lease_renew':
                        require(role in ('owner','editor'),'Viewer has no edit capability')
                        eid=msg.get('entity');lease=r.leases.get(eid)
                        require(lease is not None and lease['actor']==actor and lease['expires']>time.time(),
                                'No active grab owned by this participant')
                        lease['expires']=time.time()+5
                        await self.send(ws,{'type':'lease','entity':eid,'expires':lease['expires']})
                        continue
                    if msg.get('type')=='ping':await self.send(ws,{'type':'pong','sent':msg.get('sent')});continue
                    require(msg.get('type')=='command','Unknown message')
                    response=self.command(r,actor,role,key,msg)
                    await self.send(ws,response);await self.broadcast(r)
                except (ValueError,TypeError,KeyError,ArithmeticError,np.linalg.LinAlgError) as e:
                    await self.send(ws,{'type':'error','id':msg.get('id') if isinstance(msg,dict) else None,'message':str(e)[:180]})
        except (ValueError,TypeError,KeyError,asyncio.TimeoutError) as e:
            await self.send(ws,{'type':'error','message':str(e)[:180]});await ws.close(code=1008)
        finally:
            if r is not None and actor in r.sessions:
                del r.sessions[actor];released=[id for id,l in r.leases.items() if l['actor']==actor]
                for id in released:del r.leases[id]
                if released:self.commit(r,'disconnected-release',actor,{'entities':released})
                await self.broadcast(r)
        return ws
    def command(self,r,actor,role,key,msg):
        require(role in ('owner','editor'),'Viewer has no edit capability')
        nonce=msg.get('id');require(isinstance(nonce,str) and ID.fullmatch(nonce),'Command ID required')
        bodyhash=digest(dumps(msg));old=self.store.db.execute('SELECT bodyhash,response FROM receipts WHERE room=? AND credential=? AND id=?',(r.id,key,nonce)).fetchone()
        if old:
            require(old[0]==bodyhash,'Command ID reused with a different payload');return json.loads(old[1])
        op=msg.get('op');before=r.snapshot();leases=copy.deepcopy(r.leases)
        try:
            if op in ('grab','move','release'):
                eid=msg.get('entity');require(eid in r.entities,'Unknown entity');e=r.entities[eid];lease=r.leases.get(eid)
                if lease and lease['expires']<=time.time():r.leases.pop(eid);lease=None
                if op=='grab':
                    require(not lease or lease['actor']==actor,'Object is held by another collaborator')
                    r.leases[eid]={'actor':actor,'expires':time.time()+5}
                elif op=='release':
                    require(not lease or lease['actor']==actor,'You do not hold this object');r.leases.pop(eid,None)
                else:
                    require(lease and lease['actor']==actor,'Grab this object before moving it')
                    require(type(msg.get('expected'))is int and msg['expected']==e['revision'],'Stale object revision; reconcile before retry')
                    axis=msg.get('axis');direction=np.zeros(r.geometry.d)
                    if axis is not None:
                        require(type(axis)is int and 0<=axis<r.geometry.d,'Choose an active spatial axis');direction[axis]=1
                    else:direction=vec(msg.get('direction'),r.geometry.d)
                    distance=finite(msg.get('distance'),-.5,.5)
                    p=r.geometry.move(e['q'],direction,distance,e['chart'])
                    # Exact full-D sphere overlap rejection in the flat test world.
                    if r.geometry.kind=='flat':
                        target=HyperBall(eid,p.q,e['radius'])
                        for oid,o in r.entities.items():
                            if oid!=eid:require(not target.overlaps(HyperBall(oid,np.array(o['q']),o['radius'])),'Contact with '+o['name']+' in full-dimensional space')
                    e['q']=p.q.tolist();e['chart']=p.chart;e['revision']+=1;lease['expires']=time.time()+5
            elif op=='goal':
                i=msg.get('cell');require(type(i)is int and 0<=i<r.guide.n and i not in r.guide.blocked,'Invalid guide destination');r.guide.goal=i;r.guide.rebuild()
            elif op=='block':
                i=msg.get('cell');require(type(i)is int and 0<=i<r.guide.n and i!=r.guide.goal,'Invalid blocked cell')
                if i in r.guide.blocked:r.guide.blocked.remove(i)
                else:r.guide.blocked.add(i)
                r.guide.rebuild()
            elif op=='crowd':
                i=msg.get('cell');require(type(i)is int and 0<=i<r.guide.n,'Invalid cell');r.guide.features[i,1]=finite(msg.get('value'),0,1);r.guide.rebuild()
            elif op=='model':
                require(role=='owner','Only the owner can change the running rule')
                mode=msg.get('mode');require(mode in ('learned','analytic','off'),'Unknown rule mode');r.guide.mode=mode;r.guide.rebuild()
            elif op=='checkpoint':pass
            else:raise ValueError('Unknown operation')
            response={'type':'ack','id':nonce,'op':op,'sequence':r.sequence+1}
            if msg.get('entity') in r.entities:response['entity']=copy.deepcopy(r.entities[msg['entity']])
            r.sequence+=1;self.store.persist(r,op,actor,{k:v for k,v in msg.items() if k not in ('token',)},(key,nonce,bodyhash,dumps(response)))
            return response
        except Exception:
            restored=Room.restore(before,self.rule);r.entities=restored.entities;r.sequence=before['sequence'];r.guide=restored.guide;r.leases=leases
            raise

@web.middleware
async def security(request,handler):
    try:response=await handler(request)
    except web.HTTPException as e:response=e
    except (ValueError,TypeError,KeyError,SyntaxError,ArithmeticError,np.linalg.LinAlgError,json.JSONDecodeError) as e:response=web.json_response({'error':str(e)[:180]},status=400)
    response.headers['X-Content-Type-Options']='nosniff';response.headers['Referrer-Policy']='no-referrer';response.headers['Cache-Control']='no-store'
    response.headers['Permissions-Policy']='camera=(self), microphone=(), geolocation=()'
    response.headers['X-Frame-Options']='SAMEORIGIN'
    # Existing 0.7 uses inline scripts/styles and same-origin blob workers. No external origins.
    response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; worker-src 'self' blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'"
    if request.path in ('/studio.html','/studio-original.html'):
        # Retained legacy head-pointer mode explicitly downloads its original assets.
        response.headers['Content-Security-Policy']=response.headers['Content-Security-Policy'].replace("'wasm-unsafe-eval' blob:","'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net").replace("connect-src 'self' ws: wss:","connect-src 'self' ws: wss: https://cdn.jsdelivr.net https://storage.googleapis.com")
    return response

def make_app(db=None,origin=None,create_key=None):
    db=db or os.getenv('VIVA_DB',str(ROOT/'data'/'viva.sqlite'));Path(db).parent.mkdir(parents=True,exist_ok=True)
    require(not Path(db).resolve().is_relative_to((ROOT/'web').resolve()),'Database must be outside the web directory')
    hub=Hub(db,origin or public_origin(),create_key or os.getenv('VIVA_CREATE_KEY'))
    app=web.Application(middlewares=[security],client_max_size=64*1024);app['hub']=hub
    async def health(req):return web.json_response({'ok':True,'release':'0.8.1','model':hub.rule.version,'creationKeyRequired':bool(hub.create_key),'persistence':'SQLite, single process','cameraFramesUploaded':False})
    assets=inspect_assets(ROOT)
    async def ready(req):
        data=readiness_report(hub,ROOT,assets)
        return web.json_response(data,status=200 if data['ok'] else 503)
    app.router.add_get('/readyz',ready)
    app.router.add_get('/health',health);app.router.add_post('/api/rooms',hub.create)
    app.router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',hub.objectspace_options)
    app.router.add_route('GET','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',hub.objectspace_anchor_get)
    app.router.add_route('PUT','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',hub.objectspace_anchor_put)
    app.router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery',hub.objectspace_options)
    app.router.add_route('POST','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery',hub.objectspace_anchor_recovery)
    app.router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery/complete',hub.objectspace_options)
    app.router.add_route('POST','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery/complete',hub.objectspace_anchor_recovery_complete)
    app.router.add_get('/api/rooms/{room}/history',hub.history);app.router.add_get('/api/rooms/{room}/export',hub.export)
    app.router.add_post('/api/rooms/{room}/invite',hub.invite);app.router.add_post('/api/rooms/{room}/revoke',hub.revoke)
    app.router.add_get('/ws',hub.socket)
    async def index(req):return web.FileResponse(ROOT/'web'/'index.html')
    app.router.add_get('/',index);app.router.add_static('/',ROOT/'web',show_index=False,follow_symlinks=False)
    async def start(app):hub.task=asyncio.create_task(hub.loop())
    async def stop(app):
        hub.task.cancel()
        try:await hub.task
        except asyncio.CancelledError:pass
        for r in hub.rooms.values():
            hub.commit(r,'server-checkpoint','server',{})
            for x in list(r.sessions.values()):await x['ws'].close(code=1001,message=b'Server shutting down')
        hub.store.db.close()
    app.on_startup.append(start);app.on_shutdown.append(stop)
    return app
