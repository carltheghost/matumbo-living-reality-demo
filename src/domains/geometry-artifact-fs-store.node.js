import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Durable filesystem CAS backend. The final path is derived only from a
 * verified sha256 URI. Existing objects are read and compared; bytes are
 * never overwritten on a digest collision.
 */
export class FileSystemGeometryArtifactBackend {
  constructor({rootDirectory}={}) {
    if(typeof rootDirectory!=="string"||!rootDirectory.trim())throw new TypeError("rootDirectory required");
    this.root=resolve(rootDirectory);
  }
  pathFor(uri) {
    const match=/^cas:\/\/sha256\/([a-f0-9]{64})$/.exec(uri);
    if(!match)throw new TypeError("invalid SHA-256 CAS URI");
    return join(this.root,match[1].slice(0,2),match[1]+".glb");
  }
  async put(uri,bytes) {
    if(!(bytes instanceof Uint8Array)||!bytes.length)throw new TypeError("non-empty GLB bytes required");
    const path=this.pathFor(uri);
    await mkdir(resolve(path,".."),{recursive:true});
    try {
      await writeFile(path,bytes,{flag:"wx"});
      return Object.freeze({uri,byteLength:bytes.byteLength,created:true});
    } catch(error) {
      if(error.code!=="EEXIST")throw error;
      const prior=await readFile(path);
      if(prior.byteLength!==bytes.byteLength||!prior.equals(Buffer.from(bytes)))throw new Error("CAS_COLLISION: "+uri);
      return Object.freeze({uri,byteLength:prior.byteLength,created:false});
    }
  }
  async get(uri) {
    try { const bytes=await readFile(this.pathFor(uri));return new Uint8Array(bytes); }
    catch(error) { if(error.code==="ENOENT")return null;throw error; }
  }
}
