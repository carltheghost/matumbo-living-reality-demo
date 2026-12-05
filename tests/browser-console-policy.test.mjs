import test from 'node:test';
import assert from 'node:assert/strict';
import {isOptionalProviderRequest,reviewBrowserConsoleErrors} from './browser-console-policy.mjs';

const pageUrl='http://127.0.0.1:4184/?feature=reality-lens&proof=local';
const providerUrl='https://api.elections.kalshi.com/trade-api/v2/markets?limit=12';
const error=(text,url)=>({text,location:{url,lineNumber:0,columnNumber:0}});
const options={pageUrl,providerFailures:[{url:providerUrl,error:'net::ERR_FAILED'}]};

test('optional data exceptions require the exact external HTTPS endpoint, not a provider word or image host',()=>{
  assert.equal(isOptionalProviderRequest(providerUrl,pageUrl),true);
  for(const url of [
    'http://api.elections.kalshi.com/trade-api/v2/markets',
    'https://api.elections.kalshi.com:444/trade-api/v2/markets',
    'https://credential@api.elections.kalshi.com/trade-api/v2/markets',
    'https://api.elections.kalshi.com.evil.test/trade-api/v2/markets',
    'https://api.elections.kalshi.com/trade-api/v2/markets.png',
    'https://upload.wikimedia.org/missing-texture.png',
    'https://api.unknown-provider.test/markets',
    'http://127.0.0.1:4184/src/provider-api.google.js',
    'http://127.0.0.1:4184/api/public/kalshi/markets',
    '',
  ])assert.equal(isOptionalProviderRequest(url,pageUrl),false,url);
  assert.equal(isOptionalProviderRequest(providerUrl,providerUrl),false,'same-origin failures are never external exceptions');
});

test('network errors at attributed public data resources remain recorded but do not fail the renderer',()=>{
  const errors=[error('Failed to load resource: net::ERR_FAILED',providerUrl),error('Failed to load resource: the server responded with a status of 429 ()',providerUrl)];
  const review=reviewBrowserConsoleErrors(errors,options);
  assert.deepEqual(review.expectedProviderErrors,errors);
  assert.deepEqual(review.unexpectedErrors,[]);
});

test('Chromium document CORS exception requires the exact document, origin, provider endpoint and a matching failed request',()=>{
  const text=`Access to fetch at '${providerUrl}' from origin 'http://127.0.0.1:4184' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.`;
  const cors=error(text,pageUrl);
  assert.deepEqual(reviewBrowserConsoleErrors([cors],options).unexpectedErrors,[]);
  assert.deepEqual(reviewBrowserConsoleErrors([cors],{pageUrl,providerFailures:[]}).unexpectedErrors,[cors]);
  for(const candidate of [error(text,'http://127.0.0.1:4184/src/main.js'),error(text,''),error(text,pageUrl+'&unrelated=true'),error(text.replace('from origin \'http://127.0.0.1:4184\'','from origin \'https://elsewhere.test\''),pageUrl)]){
    assert.deepEqual(reviewBrowserConsoleErrors([candidate],options).unexpectedErrors,[candidate]);
  }
});

test('WebGL, shader, texture, geometry, Original Seal and other application errors always fail',()=>{
  const messages=[
    'THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false',
    'WebGL: INVALID_OPERATION: drawElements: no valid shader program in use',
    'THREE.WebGLTextures: Texture marked for update but image is undefined',
    'THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN.',
    '[original-seal] world registration failed: invalid canonical value',
    'Provider texture failed to load from api.google.example',
    'Unknown application failure',
  ];
  const errors=messages.flatMap(text=>[error(text,providerUrl),error(text,'http://127.0.0.1:4184/src/main.js'),error(text,'')]);
  assert.deepEqual(reviewBrowserConsoleErrors(errors,options).unexpectedErrors,errors);
});

test('missing local files and unknown external resource failures fail even when their names contain provider',()=>{
  const errors=[
    error('Failed to load resource: net::ERR_FAILED','http://127.0.0.1:4184/src/provider-adapters.js'),
    error('Failed to load resource: the server responded with a status of 404 (Not Found)','https://upload.wikimedia.org/missing-texture.png'),
    error('Failed to load resource: net::ERR_FAILED','https://unknown-api.example/markets'),
    error('Failed to load resource: net::ERR_FAILED',''),
  ];
  assert.deepEqual(reviewBrowserConsoleErrors(errors,options).unexpectedErrors,errors);
});
