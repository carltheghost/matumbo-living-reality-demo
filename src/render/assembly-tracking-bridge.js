import {createRealityTrackingInput,createTrackingNavigationTargets,createHomeTransformStore,trackingPointIsObstructed} from './reality-tracking-input.js';
import {createNativeTrackingSurface} from './native-tracking-surface.js';

/** Bind camera observations to the existing Assembly owner, native DOM and
 * current scene. No renderer, feature owner or canvas pointer is created. */
export function createAssemblyTrackingBridge({THREE,canvas,camera,controls,spatial,documentRoot,
  isActive,getOwner,getArrange,setArrange,getPanel,getFeatureId,navigationEntries=[],
  select,previewFeature,commitFeature,restore,activateSpace,activateFeature,resolvePosition,onBusy=()=>{},onHover=()=>{},storage=null}={}){
  const ray=new THREE.Raycaster(),ndc=new THREE.Vector2();
  const native=createNativeTrackingSurface({documentRoot,getPanel,getFeatureId});
  const navigation=createTrackingNavigationTargets({documentRoot,entries:navigationEntries});
  const home=createHomeTransformStore({ids:[...spatial.groupParents.keys()],storage});
  let controlsBeforeDrag=null;
  const applyHome=id=>spatial.setGroupTransform?.(id,home.get(id));
  for(const id of spatial.groupParents.keys())applyHome(id);
  function getRay(point){
    const rect=canvas.getBoundingClientRect();
    ndc.set((point.clientX-rect.left)/rect.width*2-1,1-(point.clientY-rect.top)/rect.height*2);
    camera.updateMatrixWorld();spatial.layer.updateMatrixWorld(true);ray.setFromCamera(ndc,camera);return ray.ray;
  }
  function pick(point){
    const live=native.pick(point);if(live)return live;
    const nav=navigation.pick(point);if(nav)return nav;
    if(trackingPointIsObstructed(documentRoot,canvas,point))return null;
    getRay(point);
    const targets=[];
    for(const [id,node] of spatial.nodes){
      if(node.root.visible&&node.tabMesh?.visible!==false&&node.tabMesh)targets.push({id,kind:'feature',mesh:node.tabMesh,label:node.feature?.label??id});
    }
    for(const [id,group] of spatial.groupParents){
      if(group.root.visible)for(const mesh of [group.core,group.ring,group.innerRing])if(mesh?.visible!==false&&mesh)targets.push({id,kind:'space',mesh,label:id});
    }
    const byMesh=new Map(targets.map(target=>[target.mesh,target]));
    const hit=ray.intersectObjects(targets.map(target=>target.mesh),false)[0],target=byMesh.get(hit?.object);
    return target?{kind:target.kind,id:target.id,label:target.label,dwellAllowed:true,controlActionability:false}:null;
  }
  function basePosition(id){const group=spatial.groupParents.get(id);return (group?.basePosition??group?.root.position)?.toArray()??[0,0,0];}
  function homePatch(id,patch){const base=basePosition(id);return {...patch,offset:patch.position.map((value,axis)=>value-base[axis])};}
  const adapter=createRealityTrackingInput({THREE,canvas,camera,isActive,getOwner,getArrange,pick,getRay,select,
    getDisplayedPosition:(id,kind)=>(kind==='space'?spatial.groupParents.get(id)?.root.position:spatial.nodes.get(id)?.root.position)?.toArray(),
    previewFeature,commitFeature,resolvePosition,
    restore(){restore();for(const id of spatial.groupParents.keys())applyHome(id);},
    activateSpace,activateFeature,activateNavigation:navigation.activate,getSurface:()=>native,
    getHome(id){const current=home.get(id),base=basePosition(id);return {...current,position:base.map((value,axis)=>value+current.offset[axis])};},
    previewHome(id,patch){home.preview(id,homePatch(id,patch));applyHome(id);return patch;},
    commitHome(id,patch){home.commit(id,homePatch(id,patch));applyHome(id);},
    cancelHome(id){home.cancel(id);if(id&&spatial.groupParents.has(id))applyHome(id);else for(const key of spatial.groupParents.keys())applyHome(key);},
    setBusy(busy){if(busy){if(controlsBeforeDrag===null)controlsBeforeDrag=controls.enabled;controls.enabled=false;}
      else if(controlsBeforeDrag!==null){controls.enabled=controlsBeforeDrag;controlsBeforeDrag=null;}onBusy(busy);},
    onHover,
  });
  return Object.freeze({
    handle(input){if(typeof input?.arrange==='boolean'&&input.arrange!==getArrange())setArrange(input.arrange);return adapter.handle(input);},
    cancel:adapter.cancel,
    setArrange(value){adapter.cancel('arrange-mode-changed');setArrange(Boolean(value));},
    resetHome(){adapter.cancel('home-layout-reset');home.reset();for(const id of spatial.groupParents.keys())applyHome(id);return home.snapshot();},
    snapshot:()=>({...adapter.snapshot(),home:home.snapshot()}),
    destroy(){adapter.cancel('assembly-destroyed');native.cancel();},
  });
}
