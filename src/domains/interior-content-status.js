/**
 * Explicit evidence/content availability states shared by ObjectSpace projections.
 * "unavailable" is diagnostic only and never counts as evidence.
 */
const freeze=v=>{if(Array.isArray(v))return Object.freeze(v.map(freeze));if(v&&typeof v==="object")return Object.freeze(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,freeze(x)])));return v;};
export const INTERIOR_CONTENT_STATES=Object.freeze(["present","missing-binding","empty","unavailable","verified"]);
export function classifyInteriorContent({value,sourceId,sourcePath,verificationStatus="unverified",loadError=null}={}){
 if(loadError)return freeze({status:"unavailable",present:false,acceptanceEligible:false,sourceId:sourceId??null,sourcePath:sourcePath??null,reason:String(loadError.message??loadError)});
 if(!sourceId||!sourcePath)return freeze({status:"missing-binding",present:false,acceptanceEligible:false,sourceId:sourceId??null,sourcePath:sourcePath??null});
 if(value===null||value===undefined)return freeze({status:"empty",present:false,acceptanceEligible:false,sourceId,sourcePath});
 if((typeof value==="string"&&!value.trim())||(Array.isArray(value)&&value.length===0))return freeze({status:"empty",present:false,acceptanceEligible:false,sourceId,sourcePath});
 if(verificationStatus==="verified")return freeze({status:"verified",present:true,acceptanceEligible:true,sourceId,sourcePath,value});
 return freeze({status:"present",present:true,acceptanceEligible:false,sourceId,sourcePath,value});
}
export function assertEvidenceAcceptance(items,{minimum=1}={}){
 if(!Array.isArray(items)||!Number.isSafeInteger(minimum)||minimum<1)throw new TypeError("evidence items and positive minimum required");
 const verified=items.filter(item=>item?.status==="verified"&&item.present===true&&item.acceptanceEligible===true);
 if(verified.length<minimum)throw new Error("INSUFFICIENT_VERIFIED_EVIDENCE");
 return freeze({verifiedCount:verified.length,accepted:true});
}
