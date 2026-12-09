/** Bounded observation history of one spatial layout. Domain values are references,
 * not copied mutable balances or a second transaction engine. Future branches are
 * explicitly user-authored proposals; replay can never write back to the present. */
const copy=value=>JSON.parse(JSON.stringify(value));
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
import {normalizeRealityTabShape,normalizeRealityTabSize} from './reality-tab-layout.js?v=20261204-reviewed-backlog1';
import {resolveLivingTabPosition,surfaceLayout} from './living-surface-layout-engine.js?v=20261204-reviewed-backlog1';
const MAX_FRAMES=100,MAX_BRANCHES=12;
function position(value){
  if(!Array.isArray(value)||value.length!==3||value.some(n=>!Number.isFinite(n)||Math.abs(n)>60))throw Error('Position must contain three finite coordinates within the workspace');
  return value.map(n=>Math.round(n*1000)/1000);
}
function rotation(value){
  if(!Array.isArray(value)||value.length!==3||value.some(n=>!Number.isFinite(n)||Math.abs(n)>Math.PI))throw Error('Rotation must contain three finite radians between -PI and PI');
  return value.map(n=>Math.max(-Math.PI,Math.min(Math.PI,Math.round(n*1e6)/1e6)));
}
export function createRealityTimeline({objects,selectedId,clock=()=>Date.now(),shapeProfiles={}}={}){
  if(!Array.isArray(objects)||!objects.length||objects.length>80)throw Error('A bounded object registry is required');
  if(!shapeProfiles||typeof shapeProfiles!=='object'||Array.isArray(shapeProfiles))
    throw Error('Shape profiles must be a per-feature registry');
  // Profiles are configuration, not observations. Frames and exports only hold
  // each object's shape ID; the reusable dimensions stay outside local history.
  const registry=new Map(Object.entries(shapeProfiles).map(([featureId,profiles])=>{
    if(!profiles||typeof profiles!=='object'||Array.isArray(profiles))
      throw Error('Shape profiles must be keyed by shape ID for each feature');
    const forms=new Map(Object.entries(profiles).map(([shape,profile])=>{
      if(!/^[a-z][a-z0-9-]{0,79}$/.test(shape))throw Error('Custom shape IDs must be lowercase feature-safe names');
      const stable=freeze(copy(profile));
      surfaceLayout({id:featureId,shape,profile:stable});
      return [shape,stable];
    }));
    return [featureId,forms];
  }));
  const customProfile=(id,shape)=>registry.get(id)?.get(shape);
  const moveProfiles=Object.fromEntries([...registry].map(([id,forms])=>[id,Object.fromEntries(forms)]));
  const normalizeShape=(id,shape)=>customProfile(id,shape)?shape:normalizeRealityTabShape(shape);
  const ids=new Set();
  const initial=objects.map(object=>{
    if(typeof object.id!=='string'||!/^[a-z][a-z0-9-]{0,79}$/.test(object.id)||ids.has(object.id))throw Error('Object IDs must be unique existing feature references');
    ids.add(object.id);
    const anchor=object.anchor===true;
    if(object.locked!==undefined&&typeof object.locked!=='boolean')throw Error('Tab lock state must be boolean');
    if(object.open!==undefined&&typeof object.open!=='boolean')throw Error('Tab open state must be boolean');
    if(object.pinned!==undefined&&typeof object.pinned!=='boolean')throw Error('Tab pinned state must be boolean');
    return {id:object.id,position:position(object.position),shape:normalizeShape(object.id,object.shape??(anchor?'cube':'rectangle')),
      size:normalizeRealityTabSize(object.size??(anchor?1.6:1)),rotation:rotation(object.rotation??[0,0,0]),locked:anchor||Boolean(object.locked),anchor,open:Boolean(object.open),...(object.pinned?{pinned:true}:{})};
  });
  for(const featureId of registry.keys())if(!ids.has(featureId))throw Error('Shape profile references an unknown feature object');
  const initialSelection=selectedId??initial[0].id;
  if(!ids.has(initialSelection))throw Error('Unknown selected object');
  let present=initial,revision=0,mutationRevision=0,lastTime=0,selected=initialSelection,frameCursor=null,branchId=null;
  const frames=[],branches=[];
  const timestamp=()=>{const now=clock();if(!Number.isFinite(now)||now<0||now>8.64e15)throw Error('Observation clock is invalid');const next=Math.max(lastTime,now),value=new Date(next).toISOString();lastTime=next;return value;};
  const append=(action,objects=present)=>{const observedAt=timestamp();frames.push(freeze({revision:revision++,observedAt,kind:'observed-local-view',action,objects:copy(objects)}));if(frames.length>MAX_FRAMES)frames.shift();};
  append('Opened assembly');
  const activeBranch=()=>branches.find(b=>b.id===branchId)??null;
  const viewed=()=>activeBranch()?.objects??(frameCursor!==null?frames.find(f=>f.revision===frameCursor)?.objects:present)??present;
  const getSnapshot=()=>freeze({source:'reality-view-timeline',schemaVersion:1,selectedId:selected,mode:branchId?'proposed':frameCursor!==null?'past':'present',frameCursor,branchId,revision:revision-1,mutationRevision,
    objects:copy(viewed()),present:copy(present),frames:frames.map(f=>({revision:f.revision,observedAt:f.observedAt,action:f.action,kind:f.kind})),branches:branches.map(b=>({id:b.id,label:b.label,baseRevision:b.baseRevision,createdAt:b.createdAt,kind:b.kind})),
    historyScope:'Observed local layout and open-state only; not market history or global events',persistent:false,shared:false,prediction:false,executable:false});
  function select(id){if(!ids.has(id))throw Error('Unknown object');selected=id;return getSnapshot();}
  function mutate(id,patch,action){
    if(!ids.has(id))throw Error('Unknown object');
    return mutateMany(new Map([[id,patch]]),action);
  }
  function mutateMany(patches,action){
    if(frameCursor!==null&&!branchId)throw Error('Recorded history is read-only. Return to present or create a proposed branch.');
    const branch=activeBranch(),source=branch?.objects??present;
    const next=source.map(o=>patches.has(o.id)?{...o,...patches.get(o.id)}:o);
    if(JSON.stringify(source)===JSON.stringify(next))return getSnapshot();
    if(branch)branch.objects=next;else{append(action,next);present=next;}
    mutationRevision++;
    return getSnapshot();
  }
  function editable(id){
    const object=(activeBranch()?.objects??present).find(item=>item.id===id);
    if(!object)throw Error('Unknown object');
    if(object.anchor)throw Error('This object is a fixed anchor');
    if(object.pinned)throw Error(`${id} is pinned. Unpin it before changing its position or form.`);
    if(object.locked)throw Error(`${id} is immutable. Unlock this tab before changing its position or form.`);
    return object;
  }
  function move(id,next){
    const object=editable(id),source=activeBranch()?.objects??present;
    const requested=position(next);
    const safe=position(resolveLivingTabPosition(id,requested,source,{shapeProfiles:moveProfiles}));
    return mutate(id,{position:safe},`Moved ${id}`);
  }
  function configurationPatch(id,{shape,size,rotation:nextRotation}={}){
    const patch={};
    if(shape!==undefined)patch.shape=normalizeShape(id,shape);
    if(size!==undefined)patch.size=normalizeRealityTabSize(size);
    if(nextRotation!==undefined)patch.rotation=rotation(nextRotation);
    return patch;
  }
  function configure(id,options={}){
    const object=editable(id);
    const patch=configurationPatch(id,options);
    if(!Object.keys(patch).length)return getSnapshot();
    // Form, size and orientation belong to the object: no operation changes its
    // coordinate. Only an explicit drag/move resolves spatial collisions.
    return mutate(id,patch,`Changed ${id} tab form`);
  }
  function configureMany(changes){
    if(!Array.isArray(changes)||changes.length>ids.size)throw Error('Configuration batch must be a bounded array of existing objects');
    const patches=new Map();
    for(const change of changes){
      if(!change||typeof change!=='object'||Array.isArray(change)||typeof change.id!=='string'||patches.has(change.id))throw Error('Configuration batch needs unique object IDs');
      if(Object.keys(change).some(key=>!['id','shape','size','rotation'].includes(key)))throw Error('Configuration batch only changes shape, size and rotation');
      editable(change.id);
      patches.set(change.id,configurationPatch(change.id,change));
    }
    return mutateMany(patches,'Changed tab forms');
  }
  function transform(id,{position:nextPosition,size,rotation:nextRotation}={}){
    const object=editable(id),patch={};
    if(size!==undefined)patch.size=normalizeRealityTabSize(size);
    if(nextRotation!==undefined)patch.rotation=rotation(nextRotation);
    const source=activeBranch()?.objects??present;
    const candidate=source.map(item=>item.id===id?{...item,...patch}:item);
    patch.position=position(resolveLivingTabPosition(id,position(nextPosition??object.position),candidate,{shapeProfiles:moveProfiles}));
    return mutate(id,patch,`Transformed ${id} tab`);
  }
  function transformMany(changes){
    if(!Array.isArray(changes)||changes.length>ids.size)throw Error('Transform batch must be a bounded array of existing objects');
    const patches=new Map();
    for(const change of changes){
      if(!change||typeof change!=='object'||Array.isArray(change)||typeof change.id!=='string'||patches.has(change.id))throw Error('Transform batch needs unique object IDs');
      if(Object.keys(change).some(key=>!['id','position','shape','size','rotation'].includes(key)))throw Error('Transform batch only changes spatial presentation');
      editable(change.id);
      const patch=configurationPatch(change.id,change);
      if(change.position!==undefined)patch.position=position(change.position);
      patches.set(change.id,patch);
    }
    return mutateMany(patches,'Applied local presentation layout');
  }
  function setLocked(id,locked){
    if(typeof locked!=='boolean')throw Error('Tab lock state must be boolean');
    const object=(activeBranch()?.objects??present).find(item=>item.id===id);
    if(!object)throw Error('Unknown object');
    if(object.anchor)throw Error('This fixed anchor cannot be unlocked');
    return mutate(id,{locked},`${locked?'Locked':'Unlocked'} ${id} tab`);
  }
  function setOpen(id,open){if(typeof open!=='boolean')throw Error('Open state must be boolean');return mutate(id,{open},`${open?'Opened':'Closed'} ${id}`);}
  function goTo(rev){
    if(rev===null||rev==='present'){frameCursor=null;branchId=null;return getSnapshot();}
    if(!Number.isInteger(rev)||!frames.some(f=>f.revision===rev))throw Error('Recorded frame is unavailable');
    frameCursor=rev;branchId=null;return getSnapshot();
  }
  function propose(label){
    if(typeof label!=='string'||!label.trim()||label.trim().length>60)throw Error('Enter a proposed branch name of 1–60 characters');
    if(branches.length>=MAX_BRANCHES)throw Error('Branch limit reached; export this workspace before continuing');
    const objects=copy(viewed()),baseRevision=frameCursor??revision-1;
    const branch={id:`proposal-${branches.length+1}`,label:label.trim(),baseRevision,createdAt:timestamp(),kind:'user-proposed-view',objects};
    branches.push(branch);branchId=branch.id;frameCursor=null;return getSnapshot();
  }
  function viewBranch(id){if(!branches.some(b=>b.id===id))throw Error('Unknown branch');branchId=id;frameCursor=null;return getSnapshot();}
  function exportHistory(){return JSON.stringify({schemaVersion:1,scope:'Local layout history, not authoritative domain state',frames,branches},null,2);}
  return Object.freeze({getSnapshot,select,move,configure,configureMany,transform,transformMany,setLocked,setOpen,goTo,propose,viewBranch,exportHistory});
}
