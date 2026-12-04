import {validateObjectSpacePresentationSnapshot} from "./object-space-presentation.js";
import {createPresentationApiReceiverAdapter} from "./platform-endpoint-adapters.js";

const title=document.querySelector("#title"),status=document.querySelector("#status"),world=document.querySelector("#world");
const objectIndexFor=snapshot=>({worldVersion:snapshot.worldVersion,objectIds:[snapshot.objectSpace.objectId]});
function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined&&text!==null)node.textContent=String(text);return node;}
function render(snapshot){
  title.textContent=snapshot.interior.content?.[0]?.label??snapshot.interior.regionId;
  status.textContent="Verified · "+snapshot.worldId+" · revision "+snapshot.viewRevision+" · "+snapshot.interior.regionId;
  const region=el("section","region");
  region.append(el("small","",snapshot.interior.regionId),el("h2","",snapshot.objectSpace.objectId));
  for(const item of snapshot.interior.content){
    const card=el("article","item");card.dataset.kind=String(item.kind??"record");
    card.append(el("strong","",item.label??item.contentId));
    card.append(el("div","meta","Source: "+(item.sourcePath??"unavailable")+" · Revision: "+(item.sourceRevision??"unspecified")));
    card.append(el("div","meta",item.present===false?"SOURCE VALUE MISSING":"SOURCE PRESENT"));
    if(item.present!==false&&item.value!==null&&item.value!==undefined)card.append(el("pre","value",typeof item.value==="string"?item.value:JSON.stringify(item.value,null,2)));
    region.append(card);
  }
  world.replaceChildren(region);
}
try{
  const receiver=await createPresentationApiReceiverAdapter({
    validateSnapshot:snapshot=>validateObjectSpacePresentationSnapshot(snapshot,{
      objectIndex:objectIndexFor(snapshot),expectedSessionId:snapshot.sessionId,expectedReceiverId:"presentation-projector",
    }),
    onSnapshot:render,
    onStatus:state=>{status.textContent=state.state==="rejected"?"Rejected · "+state.reason:"Presentation receiver · "+state.state;},
  });
  globalThis.__MATUMBO_PRESENTATION_RECEIVER__=receiver;
  status.textContent="Presentation API receiver ready";
}catch(error){status.textContent="Presentation receiver unavailable · "+String(error?.message??error);}
