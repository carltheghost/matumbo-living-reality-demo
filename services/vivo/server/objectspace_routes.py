"""Optional local home-anchor API, composed around the frozen Vivo 0.8.1 app.

The base application remains byte-identical. No listener, credential provisioning,
or remote deployment is performed here. The host supplies its approved local
JWT verification configuration; an unconfigured verifier fails closed.
"""
from __future__ import annotations
import base64, hashlib, hmac, json, math, os, secrets, sqlite3, time
from aiohttp import web
from .app import make_app as make_base_app, require, dumps

class ObjectSpaceRoutes:
    def __init__(self, hub):
        self.store = hub.store
        self.check_rate = hub.check_rate
        self.store.db.executescript('CREATE TABLE IF NOT EXISTS home_anchors(\n          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,\n          owner_id TEXT NOT NULL, revision INTEGER NOT NULL, record TEXT NOT NULL, updated REAL NOT NULL,\n          PRIMARY KEY(world_id,world_version,object_id));\n        CREATE TABLE IF NOT EXISTS home_anchor_deeds(\n          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,\n          sequence INTEGER NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL, payload TEXT NOT NULL,\n          created REAL NOT NULL, PRIMARY KEY(world_id,world_version,object_id,sequence));\n        CREATE TABLE IF NOT EXISTS home_anchor_recovery_leases(\n          world_id TEXT NOT NULL, world_version TEXT NOT NULL, object_id TEXT NOT NULL,\n          lease_id TEXT NOT NULL, revision INTEGER NOT NULL, expires REAL NOT NULL,\n          PRIMARY KEY(world_id,world_version,object_id));')
        self.store.db.commit()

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


class _RoutedRequest:
    """Supply the extension's route parameters without mutating the live request."""
    def __init__(self, request, match_info):
        self._request = request
        self.match_info = match_info
    def __getattr__(self, name):
        return getattr(self._request, name)

def install_objectspace_routes(app):
    if 'objectspace_routes' in app:
        return app['objectspace_routes']
    endpoints = ObjectSpaceRoutes(app['hub'])
    mounted = web.Application()
    router = mounted.router
    router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',endpoints.objectspace_options)
    router.add_route('GET','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',endpoints.objectspace_anchor_get)
    router.add_route('PUT','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}',endpoints.objectspace_anchor_put)
    router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery',endpoints.objectspace_options)
    router.add_route('POST','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery',endpoints.objectspace_anchor_recovery)
    router.add_route('OPTIONS','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery/complete',endpoints.objectspace_options)
    router.add_route('POST','/api/v1/object-space/worlds/{world_id}/{world_version}/home-anchors/{object_id}/recovery/complete',endpoints.objectspace_anchor_recovery_complete)
    router.freeze()
    @web.middleware
    async def dispatch(request, handler):
        if not request.path.startswith('/api/v1/object-space/'):
            return await handler(request)
        match = await router.resolve(request)
        if match.http_exception:
            raise match.http_exception
        return await match.handler(_RoutedRequest(request, match))
    app.middlewares.append(dispatch)
    app['objectspace_routes'] = endpoints
    return endpoints

def make_app(db=None, origin=None, create_key=None):
    app = make_base_app(db=db, origin=origin, create_key=create_key)
    install_objectspace_routes(app)
    return app
