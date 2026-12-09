import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';

test('same-origin vision runtime and model bytes match the checked-in provenance',async()=>{
  const root=new URL('../',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('assets/models/vision/provenance.json',root),'utf8'));
  const required=['vision_bundle.mjs','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm',
    'wasm/vision_wasm_nosimd_internal.js','wasm/vision_wasm_nosimd_internal.wasm','LICENSE']
    .map(path=>`vendor/mediapipe-tasks-vision-1.0.1/${path}`)
    .concat(['assets/models/vision/hand_landmarker.task','assets/models/vision/face_landmarker.task']);
  const paths=new Set(manifest.files.map(file=>file.path));
  assert.equal(paths.size,manifest.files.length,'every recorded asset has a unique path');
  for(const path of required)assert.ok(paths.has(path),`missing deployment asset: ${path}`);
  for(const file of manifest.files){
    assert.match(file.path,/^(vendor\/mediapipe-tasks-vision-1\.0\.1\/|assets\/models\/vision\/)/);
    assert.ok(!file.path.split('/').includes('..'));
    const bytes=await readFile(new URL(file.path,root));
    assert.equal(bytes.length,file.bytes,file.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256,file.path);
  }
});

test('the actual vendored metrics transport cannot create a timer, queue an event or send usage data',async()=>{
  const source=await readFile(new URL('../vendor/mediapipe-tasks-vision-1.0.1/vision_bundle.mjs',import.meta.url),'utf8');
  const manifest=JSON.parse(await readFile(new URL('../assets/models/vision/provenance.json',import.meta.url),'utf8'));
  assert.equal(manifest.runtime.automaticUsageTelemetry,false);
  assert.equal(manifest.modifications[0].upstreamSha256,'d885630c297c0b20b1fe86096cb06291c4c8080876f27852e724f24ac603713f');
  const start=source.indexOf('Fh=class{'),end=source.indexOf(';class Ch',start);
  assert.ok(start>=0&&end>start,'find the transport in the exact checked-in production module');
  const forbidden=()=>{throw new Error('Local vision must not construct a telemetry transport or timer');};
  const Transport=runInNewContext(`(${source.slice(start+3,end)})`,{Eh:forbidden,setInterval:forbidden,clearInterval:forbidden,fetch:forbidden});
  const transport=new Transport('synthetic-test-key');
  assert.match(transport.error?.message??'',/Telemetry disabled/);
  // Production event insertion uses this same existing guard. No queue grows
  // while detections continue, and close/flush cannot make a network request.
  transport.error||transport.h.push({syntheticUsage:true});
  assert.equal(transport.h.length,0);transport.flush();transport.close();
  assert.equal(transport.h.length,0);assert.equal(transport.g,undefined);assert.equal(transport.m,undefined);
});
