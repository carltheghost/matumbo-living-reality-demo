const encoder=new TextEncoder();
function canonical(value) {
  if(value===null)return "null";
  if(typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
  if(typeof value==="number"){
    if(!Number.isFinite(value))throw new TypeError("RFC 8785 JSON cannot encode non-finite numbers");
    return JSON.stringify(Object.is(value,-0)?0:value);
  }
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)){
    const keys=Object.keys(value).sort();
    return "{"+keys.map(key=>JSON.stringify(key)+":"+canonical(value[key])).join(",")+"}";
  }
  throw new TypeError("RFC 8785 accepts only JSON-compatible plain values");
}
export const canonicalJson=canonical;
export async function sha256(value) {
  const bytes=value instanceof Uint8Array?value:encoder.encode(typeof value==="string"?value:canonical(value));
  const subtle=globalThis.crypto?.subtle;
  if(!subtle)throw new Error("Web Crypto SHA-256 is required; refusing non-cryptographic fallback");
  const digest=await subtle.digest("SHA-256",bytes);
  return "sha256:"+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
