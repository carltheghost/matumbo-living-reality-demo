import test from 'node:test';
import assert from 'node:assert/strict';
import {musicSpaceDiagnosticSnapshot} from '../src/domains/music-space-client.js';
import {readFileSync} from 'node:fs';

test('world diagnostics whitelist status without copying protected Music state',()=>{
  for(const role of ['owner','listener']){
    const source={status:'ready',session:{role,ticket:'private-ticket'},error:'private-error',pending:false,
      crypto:{privateKey:'private-key'},space:{revision:7,policyEpoch:4,
        studio:{text:'private-note'},grants:[{token:'private-capability'}],
        relic:{payload:'private-payload',signature:'private-signature'},futurePrivateField:'private-future'}};
    const snapshot=musicSpaceDiagnosticSnapshot(source);
    assert.deepEqual(snapshot,{status:'ready',role,revision:7,policyEpoch:4,pending:false,hasError:true,hasRelic:true});
    assert.equal(JSON.stringify(snapshot).includes('private-'),false);
    assert.equal(Object.isFrozen(snapshot),true);
    assert.equal(source.space.studio.text,'private-note','authorized state stays available to its own view');
  }
});

test('untrusted status strings and invalid revisions cannot enter Music diagnostics',()=>{
  for(const invalid of [-1,NaN,Infinity,1.5,'private-revision',Number.MAX_SAFE_INTEGER+1]){
    assert.deepEqual(musicSpaceDiagnosticSnapshot({status:'private-status',session:{role:'private-role'},
      space:{revision:invalid,policyEpoch:invalid},pending:'private-pending'}),
    {status:'unavailable',role:null,revision:null,policyEpoch:null,pending:false,hasError:false,hasRelic:false});
  }
});

test('the actual surface snapshot uses the private-state exclusion boundary',()=>{
  const source=readFileSync(new URL('../src/render/music-object-surface.js',import.meta.url),'utf8');
  assert.match(source,/interior:musicSpaceDiagnosticSnapshot\(spaceClient\.getSnapshot\(\)\)/);
  assert.doesNotMatch(source,/interior:spaceClient\.getSnapshot\(\)/);
});
