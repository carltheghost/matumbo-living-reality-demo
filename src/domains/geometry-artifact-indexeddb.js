import { sha256 } from "./living-object-integrity.js";

const URI_PATTERN=/^cas:\/\/sha256\/([a-f0-9]{64})$/;
const DEFAULT_STORE="geometry-artifacts";

/** Browser-only IndexedDB CAS. No Node imports and no volatile fallback. */
export class IndexedDBGeometryArtifactBackend {
  constructor({indexedDB=globalThis.indexedDB,databaseName="matumbo-geometry-artifacts",storeName=DEFAULT_STORE}={}) {
    if(!indexedDB?.open)throw new Error("IndexedDB is unavailable; refusing volatile geometry fallback");
    if(typeof databaseName!=="string"||!databaseName.trim())throw new TypeError("databaseName required");
    if(typeof storeName!=="string"||!storeName.trim())throw new TypeError("storeName required");
    this.indexedDB=indexedDB;this.databaseName=databaseName;this.storeName=storeName;this.databasePromise=null;
  }
  open(){
    if(this.databasePromise)return this.databasePromise;
    this.databasePromise=new Promise((resolve,reject)=>{
      const request=this.indexedDB.open(this.databaseName,1);
      request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(this.storeName))db.createObjectStore(this.storeName,{keyPath:"uri"});};
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error??new Error("IndexedDB open failed"));
      request.onblocked=()=>reject(new Error("IndexedDB open blocked"));
    }).catch(error=>{this.databasePromise=null;throw error;});
    return this.databasePromise;
  }
  async put(uri,bytes){
    const match=URI_PATTERN.exec(uri);
    if(!match)throw new TypeError("invalid SHA-256 CAS URI");
    if(!(bytes instanceof Uint8Array)||!bytes.byteLength)throw new TypeError("non-empty GLB bytes required");
    if(await sha256(bytes)!=="sha256:"+match[1])throw new Error("CAS_URI_DIGEST_MISMATCH");
    const db=await this.open(),copy=new Uint8Array(bytes);
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(this.storeName,"readwrite"),store=tx.objectStore(this.storeName);
      let result=null,collision=null;
      const request=store.get(uri);
      request.onsuccess=()=>{
        const prior=request.result;
        if(prior){
          const old=new Uint8Array(prior.bytes);
          if(prior.byteLength!==copy.byteLength||old.byteLength!==copy.byteLength||old.some((v,i)=>v!==copy[i])){
            collision=new Error("CAS_COLLISION: "+uri);tx.abort();return;
          }
          result={uri,byteLength:old.byteLength,created:false};return;
        }
        store.add({uri,byteLength:copy.byteLength,bytes:copy.buffer});
        result={uri,byteLength:copy.byteLength,created:true};
      };
      request.onerror=()=>{collision=request.error??new Error("IndexedDB CAS lookup failed");tx.abort();};
      tx.oncomplete=()=>resolve(Object.freeze(result));
      tx.onabort=()=>reject(collision??tx.error??new Error("IndexedDB CAS write aborted"));
      tx.onerror=()=>reject(collision??tx.error??new Error("IndexedDB CAS write failed"));
    });
  }
  async get(uri){
    if(!URI_PATTERN.test(uri))throw new TypeError("invalid SHA-256 CAS URI");
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(this.storeName,"readonly"),request=tx.objectStore(this.storeName).get(uri);
      let bytes=null,error=null;
      request.onsuccess=()=>{
        if(!request.result)return;
        const stored=new Uint8Array(request.result.bytes);
        if(stored.byteLength!==request.result.byteLength){error=new Error("CAS_STORED_LENGTH_MISMATCH");tx.abort();return;}
        bytes=new Uint8Array(stored);
      };
      request.onerror=()=>{error=request.error??new Error("IndexedDB CAS read failed");tx.abort();};
      tx.oncomplete=()=>resolve(bytes);
      tx.onabort=()=>reject(error??tx.error??new Error("IndexedDB CAS read aborted"));
      tx.onerror=()=>reject(error??tx.error??new Error("IndexedDB CAS read failed"));
    });
  }
  async close(){if(!this.databasePromise)return;const db=await this.databasePromise;db.close();this.databasePromise=null;}
}
