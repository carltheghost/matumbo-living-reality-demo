import {validateObjectSpacePresentationSnapshot} from "./object-space-presentation.js";
import {createPresentationApiReceiverAdapter} from "./platform-endpoint-adapters.js";
import {createObjectSpaceReceiverFrame} from "./object-space-receiver-frame.js";

const status=document.querySelector("#status");
const title=document.querySelector("#title");
const fallback=document.querySelector("#fallback");
const frame=document.querySelector("#full-world");
const frameBridge=createObjectSpaceReceiverFrame({
  globalRoot:window,frame,fallback,receiverId:"presentation-projector",
  onStatus:state=>{
    if(!status)return;
    if(state.state==="world-loading")status.textContent="Authenticated Presentation session · booting the production 3D world";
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
    transport:"presentation",receiverId:"presentation-projector",
    sessionId:transport.connectionId,presenterId:snapshot.presenterId,
    connectionId:transport.connectionId,authenticated:true,readOnly:true,
  };
  render(snapshot);
  return frameBridge.presentAndWait(snapshot,session);
}

try{
  const receiver=await createPresentationApiReceiverAdapter({
    navigatorRoot:navigator,
    validateSnapshot:(snapshot,transport)=>validateObjectSpacePresentationSnapshot(snapshot,{
      objectIndex:objectIndexForEnvelope(snapshot),
      expectedSessionId:transport.connectionId,
      expectedReceiverId:"presentation-projector",
    }),
    onSnapshot:acceptSnapshot,
    onStatus:state=>{
      if(state.state==="rejected")status.textContent="Rejected Presentation message · "+state.reason;
      else if(state.state==="world-applied")status.textContent="Full Reality Lens world active · canonical snapshot applied and acknowledged";
    },
  });
  window.addEventListener("beforeunload",()=>{receiver.destroy();frameBridge.destroy();},{once:true});
}catch(error){
  status.textContent="Presentation receiver unavailable · "+String(error?.message??error);
}
