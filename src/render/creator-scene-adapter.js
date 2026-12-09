import {normalizeDesignDescriptor} from '../domains/creator-design.js?v=20261204-reviewed-backlog1';
import {resolveRealityLensGroup} from '../domains/reality-lens-engine.js?v=20261204-reviewed-backlog1';
import {solveLivingLayout,surfaceLayout} from '../domains/living-surface-layout-engine.js?v=20261204-reviewed-backlog1';

const clone=value=>structuredClone(value);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fixed=object=>object.locked||object.pinned||object.anchor;

/** Apply declarative designs through the existing local spatial timeline.
 * This adapter owns no world, renderer, token, feature, provider or step runner.
 * The same controls, identities and open states stay attached to their owners.
 */
export function createCreatorSceneAdapter({getTimeline,shapeProfiles={}}={}){
  if(typeof getTimeline!=='function')throw new TypeError('Creator needs the current spatial owner');
  const records=new WeakMap();
  function recordFor(owner){
    let record=records.get(owner);
    if(!record){record={descriptor:null,base:new Map(),applied:new Map()};records.set(owner,record);}
    return record;
  }
  function apply(input){
    const descriptor=input===null?null:normalizeDesignDescriptor(input);
    const owner=getTimeline(),state=owner?.getSnapshot?.();
    if(!state||typeof owner.transformMany!=='function')throw new Error('The native spatial owner is unavailable');
    if(state.mode!=='present')throw new Error('Return to the present before applying a design');
    const record=recordFor(owner),base=new Map([...record.base].map(([id,fields])=>[id,clone(fields)]));
    const previous=new Map(record.applied),applied=new Map(),changes=new Map();
    const existing=new Map(state.objects.map(object=>[object.id,object]));
    const requested=new Map((descriptor?.objects??[]).filter(object=>existing.has(object.id)).map(object=>[object.id,object.shape]));
    if(descriptor?.surface){
      for(const id of descriptor.surface.scope==='all'?existing.keys():[state.selectedId])requested.set(id,descriptor.surface.shape);
    }
    const next=state.objects.map(object=>{
      const result=clone(object),saved=base.get(object.id)??{},last=previous.get(object.id)??{};
      if(fixed(object)){
        // A newly locked or pinned neighbor keeps both its position and form.
        if(Object.keys(last).length)applied.set(object.id,last);
        return result;
      }
      for(const key of ['shape','position']){
        // Later manual edits become the new reset point; never erase them.
        if(key in last&&!same(object[key],last[key]))saved[key]=clone(object[key]);
        if(key in last&&same(object[key],last[key])&&key in saved)result[key]=clone(saved[key]);
      }
      if(requested.has(object.id))result.shape=requested.get(object.id);
      base.set(object.id,saved);
      return result;
    });
    const rearrange=descriptor&&descriptor.layout!=='spaces';
    if(rearrange){
      const groups=new Map();
      for(const object of next){
        if(fixed(object))continue;
        const group=resolveRealityLensGroup(object.id),members=groups.get(group)??[];
        members.push(object);groups.set(group,members);
      }
      const gap=descriptor.density==='compact'?.8:descriptor.density==='spacious'?2.8:1.7;
      for(const members of groups.values()){
        const columns=descriptor.layout==='grid'?Math.min(4,members.length):1;
        const rows=Math.ceil(members.length/columns);
        const center=[0,1,2].map(axis=>members.reduce((sum,object)=>sum+object.position[axis],0)/members.length);
        const diameter=Math.max(...members.map(object=>2*surfaceLayout({
          ...object,profile:shapeProfiles[object.id]?.[object.shape],
        }).radius));
        const stride=diameter+gap;
        members.forEach((object,index)=>{
          const column=index%columns,row=Math.floor(index/columns);
          object.position=[center[0]+(column-(columns-1)/2)*stride,
            center[1]+((rows-1)/2-row)*stride,center[2]+(descriptor.layout==='flow'?row*stride*.3:0)];
        });
      }
      const packed=solveLivingLayout(next.map(object=>({...object,
        profile:shapeProfiles[object.id]?.[object.shape],
      })),{gap});
      const relevant=packed.diagnostics.collisions.filter(collision=>!collision.fixed);
      if(relevant.length)throw new Error('This design cannot fit around the pinned objects');
      const positions=new Map(packed.objects.map(object=>[object.id,object.position]));
      for(const object of next)if(!fixed(object))object.position=positions.get(object.id);
    }
    for(const object of next){
      const current=existing.get(object.id);if(fixed(current))continue;
      const desired={},saved=base.get(object.id)??{},patch={id:object.id};
      for(const key of ['shape','position']){
        if(!same(object[key],current[key]))patch[key]=clone(object[key]);
        const owned=key==='shape'?requested.has(object.id):rearrange;
        if(owned){
          if(!(key in saved))saved[key]=clone(current[key]);
          desired[key]=clone(object[key]);
        }else delete saved[key];
      }
      if(Object.keys(patch).length>1)changes.set(object.id,patch);
      if(Object.keys(desired).length)applied.set(object.id,desired);
      if(Object.keys(saved).length)base.set(object.id,saved);else base.delete(object.id);
    }
    // The native transaction validates every target/profile/coordinate before
    // one history frame. A rejected batch leaves the design and layout intact.
    const committed=owner.transformMany([...changes.values()]);
    const accepted=new Map(committed.objects.map(object=>[object.id,object]));
    // The timeline normalizes coordinates. Track its accepted values so
    // rounding cannot be mistaken for a later manual edit during reset.
    for(const [id,fields] of applied)for(const key of Object.keys(fields))fields[key]=clone(accepted.get(id)[key]);
    record.base=base;record.applied=applied;record.descriptor=descriptor;
    return Object.freeze({applied:true,descriptor,changedObjects:[...changes.keys()],
      uninstalledObjects:(descriptor?.objects??[]).filter(object=>!existing.has(object.id)).map(object=>object.id),
      preservedObjects:state.objects.filter(fixed).map(object=>object.id),
      stepsRequireExplicitInteraction:true,simulation:true,scope:'local spatial presentation'});
  }
  return Object.freeze({apply,getDesign:()=>recordFor(getTimeline()).descriptor});
}
