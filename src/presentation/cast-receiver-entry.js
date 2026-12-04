import {validateObjectSpacePresentationSnapshot} from "./object-space-presentation.js";

const namespace="urn:x-cast:com.matumbo.objectspace.v1";
const title=document.querySelector("#title");
const status=document.querySelector("#status");
const world=document.querySelector("#world");
const fullscreen=document.querySelector("#fullscreen");
let latest=null;

function element(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined&&text!==null)node.textContent=String(text);
  return node;
}
function render(snapshot){
  latest=snapshot;
  title.textContent=snapshot.interior.content?.[0]?.label??snapshot.interior.regionId;
  status.textContent="Connected · "+snapshot.worldId+" · revision "+snapshot.viewRevision+" · "+snapshot.interior.regionId;
  const fragment=document.createDocumentFragment();
  const region=element("section","region");
  region.append(element("small","",snapshot.interior.regionId));
  region.append(element("h2","",snapshot.objectSpace.objectId));
  for(const item of snapshot.interior.content){
    const card=element("article","item");
    card.dataset.kind=String(item.kind??"record");
    card.append(element("strong","",item.label??item.contentId));
    card.append(element("div","meta","Source: "+(item.sourcePath??"unavailable")+" · Revision: "+(item.sourceRevision??"unspecified")));
    card.append(element("div","meta",item.present===false?"SOURCE VALUE MISSING":"SOURCE PRESENT"));
    if(item.present!==false&&item.value!==null&&item.value!==undefined){
      const value=typeof item.value==="string"?item.value:JSON.stringify(item.value,null,2);
      card.append(element("pre","value",value));
    }
    region.append(card);
  }
  fragment.append(region);
  world.replaceChildren(fragment);
}
async function receive(message,senderId){
  const snapshot=message?.snapshot;
  if(!snapshot||!["snapshot","update"].includes(message.type))return;
  try{
    const verified=await validateObjectSpacePresentationSnapshot(snapshot,{
      objectIndex:{worldVersion:snapshot.worldVersion,objectIds:[snapshot.objectSpace.objectId]},
      expectedSessionId:snapshot.sessionId,expectedReceiverId:"cast-receiver",
    });
    render(verified);
    status.textContent="Verified Cast session · sender "+String(senderId??"unknown")+" · revision "+verified.viewRevision;
  }catch(error){
    status.textContent="Rejected presentation · "+String(error?.message??error);
  }
}
fullscreen.addEventListener("click",()=>document.documentElement.requestFullscreen?.());
const receiver=globalThis.cast?.framework?.CastReceiverContext?.getInstance?.();
if(!receiver){
  status.textContent="Cast receiver framework unavailable in this browser context";
}else{
  receiver.addCustomMessageListener(namespace,event=>receive(event.data,event.senderId));
  receiver.start();
  status.textContent="Cast receiver ready · awaiting selected sender";
}
