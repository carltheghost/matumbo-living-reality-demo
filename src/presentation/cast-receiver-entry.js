import {validateObjectSpacePresentationSnapshot} from "./object-space-presentation.js";
import {createGoogleCastReceiverAdapter} from "./platform-endpoint-adapters.js";
import {createObjectSpaceReceiverFrame} from "./object-space-receiver-frame.js";

const status=document.querySelector("#status");
const title=document.querySelector("#title");
const fallback=document.querySelector("#fallback");
const frame=document.querySelector("#full-world");
const frameBridge=createObjectSpaceReceiverFrame({
  globalRoot:window,frame,fallback,receiverId:"cast-receiver",
  onStatus:state=>{
    if(!status)return;
    if(state.state==="world-loading")status.textContent="Authenticated Cast session · booting the production 3D world";
    else if(state.state==="world-ready")status.textContent="Three.js renderer and canonical ObjectSpace runtime ready · applying snapshot";
    else if(state.state==="world-waiting")status.textContent="3D scene loaded · waiting for the canonical ObjectSpace runtime from PR #219";
    else if(state.state==="world-applied")status.textContent="Full Reality Lens world active · canonical snapshot applied";
    else if(state.state==="fallback")status.textContent="Information fallback active · "+state.reason;
  },
});

function render(snapshot){
  if(snapshot.clearInterior===true){title.textContent="Reality Lens world";fallback.replaceChildren();return;}
  title.textContent=snapshot.objectSpace.label??snapshot.objectSpace.objectId;
  fallback.replaceChildren();
  const region=document.createElement("section");
  region.className="region";
  const heading=document.createElement("h2");
  heading.textContent=snapshot.interior.regionId;
  region.append(heading);
  for(const item of snapshot.interior.content){
    const article=document.createElement("article");
    article.className="item";
    article.dataset.kind=item.kind;
    const label=document.createElement("strong");
    label.textContent=item.label??item.contentId;
    const meta=document.createElement("div");
    meta.className="meta";
    meta.textContent=[item.kind,item.present?"present":"source value unavailable",item.sourcePath??"source path unavailable"].join(" · ");
    const value=document.createElement("p");
    value.className="value";
    value.textContent=item.present?JSON.stringify(item.value??null,null,2):"Source explicitly unavailable; no value inferred.";
    article.append(label,meta,value);
    region.append(article);
  }
  fallback.append(region);
}

function objectIndexForEnvelope(snapshot){
  return {worldVersion:snapshot.worldVersion,objectIds:[snapshot.objectSpace?.objectId,snapshot.viewContext?.selectedObjectId].filter(Boolean)};
}
function acceptSnapshot(snapshot,transport){
  const session={
    transport:"cast",receiverId:"cast-receiver",sessionId:transport.sessionId,
    presenterId:snapshot.presenterId,senderId:transport.senderId,
    authenticated:true,readOnly:true,
  };
  render(snapshot);
  return frameBridge.presentAndWait(snapshot,session);
}

const receiverContext=window.cast?.framework?.CastReceiverContext?.getInstance?.();
if(!receiverContext||typeof receiverContext.sendCustomMessage!=="function"){
  status.textContent="Google Cast receiver framework or acknowledgement channel unavailable · information fallback remains available";
}else{
  const receiver=createGoogleCastReceiverAdapter({
    receiverContext,
    validateSnapshot:(snapshot,transport)=>validateObjectSpacePresentationSnapshot(snapshot,{
      objectIndex:objectIndexForEnvelope(snapshot),
      expectedSessionId:transport.sessionId,
      expectedReceiverId:"cast-receiver",
    }),
    onSnapshot:acceptSnapshot,
    onStatus:state=>{
      if(state.state==="rejected")status.textContent="Rejected Cast message · "+state.reason;
      else if(state.state==="receiver-ready")status.textContent="Waiting for an authenticated Cast sender";
    },
  });
  receiver.start();
  window.addEventListener("beforeunload",()=>{receiver.destroy();frameBridge.destroy();},{once:true});
}

document.querySelector("#fullscreen")?.addEventListener("click",()=>{
  document.documentElement.requestFullscreen?.().catch(()=>{});
});
