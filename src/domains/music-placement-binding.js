import {createRealityTimeline} from './reality-timeline.js';

/** Resolve a preview, durably accept it, then project exactly that placement. */
export function commitBoundPlacement({timeline,id,operation,value,store=null,rootReality=true}) {
  if(!['move','configure','setLocked'].includes(operation))throw Error('Unsupported placement operation');
  const before=timeline.getSnapshot();
  if(!store||!rootReality||before.mode!=='present')return timeline[operation](id,value);
  const preview=createRealityTimeline({objects:before.present,selectedId:before.selectedId});
  preview[operation](id,value);
  const candidate=preview.getSnapshot().objects.find(object=>object.id===id);
  store.savePlacement(candidate); // A stale/full browser store throws here.
  return timeline.projectPlacement(id,store.getSnapshot().placement);
}
