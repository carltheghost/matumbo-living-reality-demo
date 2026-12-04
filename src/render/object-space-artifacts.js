/**
 * Spatial presentation for source-addressed ObjectSpace information.
 * Every artifact preserves the original typed reference and source metadata.
 * Geometry is a disposable view; canonical records remain read-only.
 */
const VISUAL_KIND = Object.freeze({
  evidence:"evidence",history:"history",object:"object",
  document:"document",media:"media",deed:"deed",provenance:"provenance",
  "settlement-commitment":"commitment","integrity-commitment":"commitment",
  link:"link",record:"record",
});
export function createInformationArtifacts({
  THREE,contentItems,origin={x:0,y:0,z:0},radius=2.4,onInspect=null,objectId,regionId,
}={}) {
  if(!THREE?.Group||!THREE?.Mesh||!THREE?.SphereGeometry||!THREE?.MeshStandardMaterial) throw new TypeError("Existing Three.js namespace required");
  if(!Array.isArray(contentItems)||contentItems.length===0) throw new Error("EMPTY_OBJECT_INTERIOR");
  const root=new THREE.Group();root.name="object-information:"+objectId+":"+regionId;root.userData={objectId,regionId,presentationOnly:true};
  const size=Math.max(.12,Math.min(.34,1.4/Math.sqrt(contentItems.length)));
  const geometries=new Map(),materials=new Map(),meshes=[];let disposed=false;
  const geometryFor=kind=>{
    if(geometries.has(kind))return geometries.get(kind);
    const constructors={
      evidence:()=>THREE.IcosahedronGeometry?new THREE.IcosahedronGeometry(size,0):null,
      history:()=>THREE.TorusGeometry?new THREE.TorusGeometry(size*.72,size*.22,8,18):null,
      object:()=>THREE.DodecahedronGeometry?new THREE.DodecahedronGeometry(size,0):null,
      document:()=>THREE.BoxGeometry?new THREE.BoxGeometry(size*1.2,size*1.5,size*.22):null,
      media:()=>THREE.OctahedronGeometry?new THREE.OctahedronGeometry(size,0):null,
      deed:()=>THREE.TorusKnotGeometry?new THREE.TorusKnotGeometry(size*.65,size*.18,32,6):null,
      provenance:()=>THREE.TetrahedronGeometry?new THREE.TetrahedronGeometry(size,0):null,
      commitment:()=>THREE.OctahedronGeometry?new THREE.OctahedronGeometry(size*.9,1):null,
      link:()=>THREE.TorusGeometry?new THREE.TorusGeometry(size*.7,size*.2,8,16):null,
      record:()=>THREE.BoxGeometry?new THREE.BoxGeometry(size,size,size):null,
    };
    let geometry=constructors[kind]?.();
    if(!geometry)geometry=new THREE.SphereGeometry(size,12,8);
    geometries.set(kind,geometry);return geometry;
  };
  const colors={evidence:0x65d6c7,history:0xd9b46b,object:0x9d9cff,document:0x83b6ed,media:0xb88ce8,deed:0xe5a45b,provenance:0x78c7a4,commitment:0xe5d27a,link:0x72c5df,record:0xb5c0ce};
  const materialFor=kind=>{const color=colors[kind]??colors.record;if(!materials.has(color))materials.set(color,new THREE.MeshStandardMaterial({color,roughness:.38,metalness:.35}));return materials.get(color);};
  contentItems.forEach((item,index)=>{
    if(!item||typeof item.id!=="string"||typeof item.kind!=="string")throw new TypeError("Typed canonical resource reference required");
    const visualKind=VISUAL_KIND[item.kind];if(!visualKind)throw new TypeError("UNSUPPORTED_SPATIAL_RESOURCE_KIND:"+item.kind);
    const angle=Math.PI*2*index/contentItems.length;
    const mesh=new THREE.Mesh(geometryFor(visualKind),materialFor(visualKind));
    mesh.position.set(origin.x+Math.cos(angle)*radius,origin.y+Math.sin(index*1.618)*.24,origin.z+Math.sin(angle)*radius);
    mesh.name="information-artifact:"+item.id;
    mesh.userData={canonicalObjectId:objectId,regionId,contentId:item.id,contentKind:item.kind,visualKind,
      sourceId:item.sourceId??item.eventId??item.objectRef??item.contentId,sourcePath:item.sourcePath??null,
      sourceRevision:item.sourceRevision??null,present:item.present??true,mediaType:item.mediaType??null,
      uri:item.uri??null,objectRef:item.objectRef??null,metadata:item.metadata??null,
      value:item.value??item.summary??null,inspectable:true,presentationOnly:true,
      interiorContentItem:true,objectSpaceArtifact:true};
    mesh.userData.onInspect=()=>onInspect?.(Object.freeze({...item}),Object.freeze({...mesh.userData}));
    root.add(mesh);meshes.push(mesh);
  });
  return Object.freeze({
    group:root,meshes:Object.freeze(meshes),
    inspect(mesh){if(disposed||!mesh?.userData?.inspectable||!root.children.includes(mesh))return false;mesh.userData.onInspect?.();return true;},
    dispose(){if(disposed)return;disposed=true;root.clear();for(const geometry of geometries.values())geometry.dispose();geometries.clear();for(const material of materials.values())material.dispose();materials.clear();},
    getSnapshot(){return Object.freeze({objectId,regionId,artifactCount:meshes.length,disposed,sourceIds:Object.freeze(meshes.map(x=>x.userData.sourceId))});},
  });
}
