import { canonicalJson, sha256 } from "./living-object-integrity.js";

const encoder = new TextEncoder();

export const SIX_REGION_ORDER = Object.freeze([
  "lens:writers", "lens:h2h", "lens:form",
  "lens:transitive", "lens:own-read", "lens:possession"
]);
const SIX_REGION_CONTENT_KEYS = Object.freeze({
  "lens:writers":"writers","lens:h2h":"h2h","lens:form":"form",
  "lens:transitive":"transitive","lens:own-read":"ownRead","lens:possession":"possession"
});

const GENERATOR_ID = /^[a-z][a-z0-9.-]*$/;
const FAMILY_ID = /^[a-z][a-z0-9-]*$/;
const UNIT_SET = new Set(["meter","world-unit","dimensionless","count","radian","degree"]);
const freeze = value => {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
const finite = value => typeof value === "number" && Number.isFinite(value);
const vector3 = (value, name) => {
  if (!value || !["x","y","z"].every(axis => finite(value[axis]))) throw new TypeError(name + " must contain finite x/y/z");
  return [value.x,value.y,value.z];
};
const normalizeParams = parameters => {
  if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) throw new TypeError("generator parameters must be a record");
  const output = {};
  for (const [key, entry] of Object.entries(parameters)) {
    if (!entry || !finite(entry.value) || !UNIT_SET.has(entry.unit)) throw new TypeError("parameter " + key + " requires finite value and supported unit");
    output[key] = Object.freeze({value:entry.value,unit:entry.unit});
  }
  return freeze(output);
};

function normalizeMesh(mesh) {
  const positions = mesh?.positions instanceof Float32Array ? mesh.positions : new Float32Array(mesh?.positions ?? []);
  const indices = mesh?.indices instanceof Uint32Array ? mesh.indices : new Uint32Array(mesh?.indices ?? []);
  if (positions.length < 9 || positions.length % 3) throw new TypeError("geometry needs at least three XYZ vertices");
  if (indices.length < 3 || indices.length % 3) throw new TypeError("geometry indices must contain triangles");
  for (const index of indices) if (index >= positions.length/3) throw new RangeError("geometry index outside vertex array");
  for (const value of positions) if (!Number.isFinite(value)) throw new TypeError("geometry positions must be finite");
  const normals = mesh.normals instanceof Float32Array ? mesh.normals : computeNormals(positions,indices);
  if (normals.length !== positions.length) throw new TypeError("normal count must match vertex count");
  return {positions,normals,indices};
}

function computeNormals(p, idx) {
  const n = new Float32Array(p.length);
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const ab=[p[b]-p[a],p[b+1]-p[a+1],p[b+2]-p[a+2]];
    const ac=[p[c]-p[a],p[c+1]-p[a+1],p[c+2]-p[a+2]];
    const cross=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
    for(const o of [a,b,c]){n[o]+=cross[0];n[o+1]+=cross[1];n[o+2]+=cross[2];}
  }
  for(let i=0;i<n.length;i+=3){const l=Math.hypot(n[i],n[i+1],n[i+2])||1;n[i]/=l;n[i+1]/=l;n[i+2]/=l;}
  return n;
}

function boxGeometry({width=1,height=1,depth=1}={}) {
  const x=width/2,y=height/2,z=depth/2;
  const faces=[
    [[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]],
    [[x,-y,-z],[-x,-y,-z],[-x,y,-z],[x,y,-z]],
    [[x,-y,z],[x,-y,-z],[x,y,-z],[x,y,z]],
    [[-x,-y,-z],[-x,-y,z],[-x,y,z],[-x,y,-z]],
    [[-x,y,z],[x,y,z],[x,y,-z],[-x,y,-z]],
    [[-x,-y,-z],[x,-y,-z],[x,-y,z],[-x,-y,z]]
  ];
  const positions=[],indices=[];
  for(const face of faces){const start=positions.length/3;for(const v of face)positions.push(...v);indices.push(start,start+1,start+2,start,start+2,start+3);}
  return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

function uvSphere({radius=1,segments=24,rings=16}={}) {
  const positions=[],indices=[];
  for(let y=0;y<=rings;y++){const v=y/rings,phi=v*Math.PI;for(let x=0;x<=segments;x++){const u=x/segments,theta=u*Math.PI*2;positions.push(-radius*Math.cos(theta)*Math.sin(phi),radius*Math.cos(phi),radius*Math.sin(theta)*Math.sin(phi));}}
  for(let y=0;y<rings;y++)for(let x=0;x<segments;x++){const a=y*(segments+1)+x,b=a+segments+1;indices.push(a,b,a+1,b,b+1,a+1);}
  return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

function torus({majorRadius=1,minorRadius=.2,radialSegments=48,tubularSegments=12}={}) {
  const positions=[],indices=[];
  for(let j=0;j<=radialSegments;j++){const u=j/radialSegments*Math.PI*2;for(let i=0;i<=tubularSegments;i++){const v=i/tubularSegments*Math.PI*2;const r=majorRadius+minorRadius*Math.cos(v);positions.push(r*Math.cos(u),minorRadius*Math.sin(v),r*Math.sin(u));}}
  for(let j=1;j<=radialSegments;j++)for(let i=1;i<=tubularSegments;i++){const a=(tubularSegments+1)*j+i-1,b=(tubularSegments+1)*(j-1)+i-1,c=(tubularSegments+1)*(j-1)+i,d=(tubularSegments+1)*j+i;indices.push(a,b,d,b,c,d);}
  return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

export function encodeGlb(mesh, metadata={}) {
  const {positions,normals,indices}=normalizeMesh(mesh);
  const vertexCount=positions.length/3,triangleCount=indices.length/3;
  let indexMin=Infinity,indexMax=-Infinity;for(const index of indices){indexMin=Math.min(indexMin,index);indexMax=Math.max(indexMax,index);}
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<positions.length;i+=3)for(let a=0;a<3;a++){min[a]=Math.min(min[a],positions[i+a]);max[a]=Math.max(max[a],positions[i+a]);}
  const posBytes=new Uint8Array(positions.buffer,positions.byteOffset,positions.byteLength);
  const normBytes=new Uint8Array(normals.buffer,normals.byteOffset,normals.byteLength);
  const indexBytes=new Uint8Array(indices.buffer,indices.byteOffset,indices.byteLength);
  const align4=n=>(n+3)&~3;
  const posOffset=0,normOffset=align4(posBytes.length),indexOffset=align4(normOffset+normBytes.length);
  const binary=new Uint8Array(align4(indexOffset+indexBytes.length));
  binary.set(posBytes,posOffset);binary.set(normBytes,normOffset);binary.set(indexBytes,indexOffset);
  const gltf={
    asset:{version:"2.0",generator:"maTumbo Object-One Geometry Registry"},
    scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:metadata.geometryId??"living-object-geometry"}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1},indices:2,mode:4}]}],
    buffers:[{byteLength:binary.length}],
    bufferViews:[
      {buffer:0,byteOffset:posOffset,byteLength:posBytes.length,target:34962},
      {buffer:0,byteOffset:normOffset,byteLength:normBytes.length,target:34962},
      {buffer:0,byteOffset:indexOffset,byteLength:indexBytes.length,target:34963}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:vertexCount,type:"VEC3",min,max},
      {bufferView:1,componentType:5126,count:vertexCount,type:"VEC3"},
      {bufferView:2,componentType:5125,count:indices.length,type:"SCALAR",min:[indexMin],max:[indexMax]}
    ],
    extras:{coordinateUnit:"meter",generator:metadata.generator??null,parameters:metadata.parameters??{}}
  };
  let json=encoder.encode(JSON.stringify(gltf));
  const paddedJson=new Uint8Array(align4(json.length));paddedJson.fill(0x20);paddedJson.set(json);
  const jsonHeader=new Uint8Array(8),binHeader=new Uint8Array(8),header=new Uint8Array(12);
  const jv=new DataView(jsonHeader.buffer),bv=new DataView(binHeader.buffer),hv=new DataView(header.buffer);
  jv.setUint32(0,paddedJson.length,true);jv.setUint32(4,0x4e4f534a,true);
  bv.setUint32(0,binary.length,true);bv.setUint32(4,0x004e4942,true);
  const total=12+8+paddedJson.length+8+binary.length;
  hv.setUint32(0,0x46546c67,true);hv.setUint32(4,2,true);hv.setUint32(8,total,true);
  const bytes=new Uint8Array(total);let cursor=0;
  for(const part of [header,jsonHeader,paddedJson,binHeader,binary]){bytes.set(part,cursor);cursor+=part.length;}
  return Object.freeze({bytes:new Uint8Array(bytes),vertexCount,triangleCount});
}

export class GeometryGeneratorRegistry {
  #generators=new Map();
  register(definition) {
    if(!definition||!GENERATOR_ID.test(definition.id)||!Number.isInteger(definition.version)||definition.version<1)throw new TypeError("generator requires immutable ID and positive version");
    if(!FAMILY_ID.test(definition.family)||typeof definition.generate!=="function")throw new TypeError("generator family and implementation required");
    const key=definition.id+"@"+definition.version;
    if(this.#generators.has(key))throw new Error("GENERATOR_ID_IMMUTABLE: "+key);
    const descriptor=Object.freeze({id:definition.id,version:definition.version,family:definition.family,shape:definition.shape,parameterUnits:Object.freeze([...(definition.parameterUnits??[])])});
    this.#generators.set(key,Object.freeze({descriptor,generate:definition.generate}));
    return descriptor;
  }
  get(id,version) { return this.#generators.get(id+"@"+version)??null; }
  list() { return Object.freeze([...this.#generators.values()].map(x=>x.descriptor)); }
  generate(id,version,parameters) {
    const entry=this.get(id,version);if(!entry)throw new RangeError("unknown immutable geometry generator "+id+"@"+version);
    const normalized=normalizeParams(parameters);
    const allowed=new Map(entry.descriptor.parameterUnits.map(spec=>spec.split(":")));
    for(const [key,value] of Object.entries(normalized)){
      if(allowed.get(key)!==value.unit)throw new TypeError("parameter unit mismatch: "+key);
      if(value.unit==="count"&&!Number.isInteger(value.value))throw new TypeError("count parameter must be an integer: "+key);
    }
    if(Object.keys(normalized).length!==allowed.size)throw new TypeError("all declared generator parameters must be supplied");
    const mesh=entry.generate(Object.fromEntries(Object.entries(normalized).map(([k,v])=>[k,v.value])));
    return Object.freeze({generator:entry.descriptor,parameters:normalized,mesh:normalizeMesh(mesh)});
  }
}

export const geometryGeneratorRegistry = new GeometryGeneratorRegistry();
geometryGeneratorRegistry.register({id:"matumbo.geometry.box",version:1,family:"box",shape:"cube",parameterUnits:["width:meter","height:meter","depth:meter"],generate:boxGeometry});
geometryGeneratorRegistry.register({id:"matumbo.geometry.uv-sphere",version:1,family:"sphere",shape:"sphere",parameterUnits:["radius:meter","segments:count","rings:count"],generate:uvSphere});
geometryGeneratorRegistry.register({id:"matumbo.geometry.torus",version:1,family:"torus",shape:"torus",parameterUnits:["majorRadius:meter","minorRadius:meter","radialSegments:count","tubularSegments:count"],generate:torus});

export function createSixRegionSurfaceLayout({ownerObjectId,geometryFamily,revision=0}={}) {
  if(typeof ownerObjectId!=="string"||!ownerObjectId)throw new TypeError("ownerObjectId required");
  if(typeof geometryFamily!=="string"||!geometryFamily)throw new TypeError("geometryFamily required");
  return freeze({
    policy:"topology-ranked-six-section",version:1,geometryFamily,status:"unresolved",
    ownerObjectId,revision,evidenceSectionOrder:SIX_REGION_ORDER,
    regions:SIX_REGION_ORDER.map(sectionId=>({
      regionId:sectionId,ownerObjectId,sectionId,contentKey:"information.evidence.sixLenses."+SIX_REGION_CONTENT_KEYS[sectionId],
      anchorStatus:"pending",status:"active",topologyAnchor:null,placementPolicy:"awaiting-Elia-topology-correspondence"
    }))
  });
}

export class MemoryGeometryArtifactBackend {
  #items=new Map();
  async put(uri,bytes) {
    const copy=new Uint8Array(bytes);
    const prior=this.#items.get(uri);
    if(prior && (prior.length!==copy.length || prior.some((v,i)=>v!==copy[i])))throw new Error("CAS_COLLISION: "+uri);
    if(!prior)this.#items.set(uri,copy);
    return Object.freeze({uri,byteLength:copy.length,created:!prior});
  }
  async get(uri) { const bytes=this.#items.get(uri);return bytes?new Uint8Array(bytes):null; }
}

export class GeometryArtifactStore {
  constructor({backend}={}) { if(!backend||typeof backend.put!=="function"||typeof backend.get!=="function")throw new TypeError("A real artifact backend with put/get is required");this.backend=backend; }
  async createGeometryArtifact({generatorId,generatorVersion,parameters,worldUnitsPerMeter=1}={}) {
    if(!Number.isFinite(worldUnitsPerMeter)||worldUnitsPerMeter<=0)throw new RangeError("worldUnitsPerMeter must be positive");
    const generated=geometryGeneratorRegistry.generate(generatorId,generatorVersion,parameters);
    const geometryId="geometry:"+await sha256({generatorId,generatorVersion,parameters:generated.parameters});
    const glb=encodeGlb(generated.mesh,{geometryId,generator:generated.generator,parameters:generated.parameters});
    const digest=await sha256(glb.bytes);
    const topologyHash=await sha256({positions:Array.from(generated.mesh.positions),indices:Array.from(generated.mesh.indices)});
    const uri="cas://"+digest.replace(":","/");
    const stored=await this.backend.put(uri,glb.bytes);
    if(stored.byteLength!==glb.bytes.byteLength)throw new Error("ARTIFACT_STORE_LENGTH_MISMATCH");
    const readback=await this.backend.get(uri);
    if(!(readback instanceof Uint8Array)||readback.byteLength!==glb.bytes.byteLength)throw new Error("ARTIFACT_STORE_READBACK_FAILED");
    const readbackHash=await sha256(readback);
    if(readbackHash!==digest)throw new Error("ARTIFACT_STORE_HASH_MISMATCH");
    return freeze({
      schema:"matumbo.geometry-artifact/1",geometryId,topologyHash,
      family:generated.generator.family,shape:generated.generator.shape,
      generator:{id:generatorId,version:generatorVersion},parameters:generated.parameters,
      artifact:{format:"glb",mediaType:"model/gltf-binary",contentHash:digest,uri,byteLength:glb.bytes.byteLength,coordinateUnit:"meter",worldUnitsPerMeter,storage:"content-addressed",vertexCount:glb.vertexCount,triangleCount:glb.triangleCount},
      bytes:new Uint8Array(readback)
    });
  }
  async get(uri) {
    const bytes=await this.backend.get(uri);
    if(!(bytes instanceof Uint8Array))return null;
    const digest=await sha256(bytes);
    if(uri!=="cas://"+digest.replace(":","/"))throw new Error("ARTIFACT_READ_HASH_MISMATCH");
    return bytes;
  }
}

export function attachGeometryArtifact(record,artifactRecord) {
  if(!record?.identity?.objectId||!artifactRecord?.artifact?.contentHash||!artifactRecord.bytes)throw new TypeError("object identity and verified GLB artifact required");
  const artifact=artifactRecord.artifact;
  if(artifact.uri!=="cas://"+artifact.contentHash.replace(":","/")||artifact.byteLength!==artifactRecord.bytes.byteLength)throw new Error("GEOMETRY_ARTIFACT_DESCRIPTOR_MISMATCH");
  return freeze({...record,geometry:{
    schema:"matumbo.geometry",version:1,geometryId:artifactRecord.geometryId,family:artifactRecord.family,shape:artifactRecord.shape,
    generator:artifactRecord.generator,parameters:artifactRecord.parameters,artifact,revision:(record.geometry?.revision??0)+1,
    topologyRevision:(record.geometry?.topologyRevision??0)+1,topologyHash:artifactRecord.topologyHash,shapeChangePolicy:"transform"
  }});
}
