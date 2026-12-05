import test from 'node:test';
import assert from 'node:assert/strict';
import {openStaticFeatureRouteOnWebglFailure} from '../src/render/static-feature-fallback.js';

function documentFixture(){
  const styles=[];
  return {styles,body:{dataset:{}},head:{append:style=>styles.push(style)},createElement:tag=>({tagName:tag,textContent:''})};
}

test('failed WebGL opens the requested Web + AI console without persistent or authority handles',()=>{
  const doc=documentFixture(),opened=[];let captured;
  const owner={location:{search:'?feature=web-ai'},innerWidth:390,innerHeight:844,navigator:{},
    get localStorage(){throw Error('owner storage must not be read');},
    get sessionStorage(){throw Error('owner session must not be read');},
    open:(...args)=>opened.push(args),addEventListener(){},removeEventListener(){}};
  const result=openStaticFeatureRouteOnWebglFailure({documentRoot:doc,windowRoot:owner,
    createWebAi:options=>{captured=options;return {open:reason=>assert.equal(reason,'webgl-fallback')};},
    createYoutube:()=>assert.fail('another destination must not open')});
  assert.equal(result,true);assert.equal(captured.documentRoot,doc);
  assert.equal(captured.windowRoot.localStorage,undefined);assert.equal(captured.windowRoot.sessionStorage,undefined);
  captured.storage.setItem('draft','secret');assert.equal(captured.storage.getItem('draft'),null);
  assert.equal(opened.length,0);assert.equal(captured.onEvent,undefined);
  captured.windowRoot.open('https://example.test/','_blank');
  assert.deepEqual(opened,[['https://example.test/','_blank']]);
  assert.equal(doc.body.dataset.staticFeatureRoute,'web-ai');assert.equal(doc.styles.length,1);
});

test('YouTube fallback uses its existing console and leaves every other route to the failure directory',()=>{
  for(const feature of ['youtube','contracts','agent','']){
    const doc=documentFixture();let youtube=0;
    const result=openStaticFeatureRouteOnWebglFailure({documentRoot:doc,windowRoot:{location:{search:`?feature=${feature}`}},
      createYoutube:({documentRoot})=>{assert.equal(documentRoot,doc);return {open:()=>youtube++};},
      createWebAi:()=>assert.fail('Web + AI must only open on its own route')});
    assert.equal(result,feature==='youtube');assert.equal(youtube,Number(feature==='youtube'));
    assert.equal(doc.styles.length,Number(feature==='youtube'));
  }
});

test('an unavailable fallback preserves the visible failure directory',()=>{
  const doc=documentFixture();
  assert.throws(()=>openStaticFeatureRouteOnWebglFailure({documentRoot:doc,windowRoot:{location:{search:'?feature=youtube'}},
    createYoutube:()=>{throw Error('panel unavailable');}}),/panel unavailable/);
  assert.equal(doc.body.dataset.staticFeatureRoute,undefined);assert.equal(doc.styles.length,0);
});
