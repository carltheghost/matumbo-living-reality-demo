import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const root=process.env.MATUMBO_TEST_REPO_ROOT
  ?pathToFileURL(resolve(process.env.MATUMBO_TEST_REPO_ROOT)+sep):new URL('../',import.meta.url);
const source=await readFile(new URL('src/main.js',root),'utf8');
const onFocusStart=source.indexOf('  onFocus: (feature, method) => {',source.indexOf('featureNavigator = createFeatureNavigator({'));
const onFocusEnd=source.indexOf("    if (feature.id !== 'world-events'",onFocusStart);
assert.ok(onFocusStart>0&&onFocusEnd>onFocusStart,'production navigation prefix exists');
const prefix=source.slice(onFocusStart+'  onFocus: '.length,onFocusEnd);
const helperStart=source.indexOf('function closeUnretainedFeaturePanel(');
const helperEnd=helperStart<0?-1:source.indexOf('\n}',helperStart)+2;
const helper=helperStart<0?'':source.slice(helperStart,helperEnd);

// Execute the existing host's actual close helper and navigation callback
// prefix. Only the DOM/console/assembly ports are adapted. The assembly port
// declares which actual panel IDs are live; it does not replace host cleanup.
function fixture({livePanelIds=['chess-console','youtube-player-console'],active=true}={}){
  const calls=[],prepared=[],removed=[],live=new Set(livePanelIds);
  const panels=['chess-console','youtube-player-console','unattached-console'].map(id=>({id,classList:{remove(name){removed.push([id,name]);}}}));
  const assembly={
    active,
    hasLiveFeaturePanel(id){return this.active&&live.has(id);},
    prepareFeatureNavigation(id){prepared.push(id);},
    clearFeatureSurface(){calls.push('assembly.clearFeatureSurface');},
    focusFeature(id){calls.push('assembly.focus:'+id);},
    close(){calls.push('assembly.close');},
    open(){calls.push('assembly.open');},
    getSnapshot(){return {selectedId:'chess',mode:'present',objects:[{id:'chess',locked:true,open:true},{id:'youtube',locked:false,open:true}]};},
  };
  const scope={
    personStudio:{close(){calls.push('personStudio.close');}},realityAssembly:assembly,
    document:{querySelectorAll(){return panels;}},
    botPlazaRuntime:{publishWorldEvent(){}},featureSelectionMayRefreshProvider(){return false;},
    tokenActivityTools:{close(){calls.push('tokenActivityTools.close');}},
    closeFeatureConsolesExcept(){throw Error('Unexpected route in this bounded prefix test');},
    setBlockWorldPresentation(){},
  };
  for(const name of ['youtubeSurface','botPlazaConsole','socialMirrorConsole','webAiConsole','liveGatewayConsole','deviceProjectionConsole','portalReturn','migrationSnapshot','blockWorldSnapshot','blockWorldRuntimeSync','launchReceipt','launchKitConsole','cameraInput','gestureInput','sportsEventsConsole','multiSportEventsConsole','assetMarketConsole','chessConsole','academyConsole']){
    scope[name]={close(...args){calls.push(name+'.close'+(args.length?':'+args.join(','):''));}};
  }
  runInNewContext(helper+'\nglobalThis.onFocus='+prefix+'};',scope);
  return {scope,calls,prepared,removed,live,assembly};
}

test('opening Music retains the exact existing Chess panel while unrelated cleanup continues',()=>{
  const f=fixture();f.scope.onFocus({id:'youtube'},'reality-assembly');
  assert.equal(f.calls.includes('chessConsole.close'),false,'navigation closed the retained Chess owner');
  assert.equal(f.calls.includes('assembly.clearFeatureSurface'),false,'navigation discarded all attached surfaces');
  assert.deepEqual(f.prepared,['youtube']);
  assert.deepEqual(f.removed,[['unattached-console','reality-lens-feature-panel']]);
  assert.ok(f.calls.includes('academyConsole.close:feature-select'),'unrelated console cleanup and arguments survive');
  assert.ok(f.calls.includes('cameraInput.close'),'navigation does not retain consent-bearing sensor controls');
});

test('opening Chess retains Music and preserves unrelated transient cleanup order',()=>{
  const f=fixture();f.scope.onFocus({id:'chess'},'reality-assembly');
  assert.equal(f.calls.includes('youtubeSurface.close'),false,'navigation closed the retained Music owner');
  assert.equal(f.calls.includes('chessConsole.close'),false,'navigation closed its existing target before reentry');
  assert.deepEqual(f.prepared,['chess']);
  assert.deepEqual(f.removed,[['unattached-console','reality-lens-feature-panel']]);
  const transient=['portalReturn.close:feature-select','migrationSnapshot.close','blockWorldSnapshot.close','launchReceipt.close','launchKitConsole.close','cameraInput.close','gestureInput.close'];
  assert.deepEqual(f.calls.filter(call=>transient.includes(call)),transient);
});

test('unretained owners still receive original navigation cleanup and arguments',()=>{
  const f=fixture({livePanelIds:[]});f.scope.onFocus({id:'chess'},'reality-assembly');
  assert.ok(f.calls.includes('youtubeSurface.close'));
  assert.ok(f.calls.includes('chessConsole.close'));
  assert.ok(f.calls.includes('academyConsole.close:feature-select'));
  assert.deepEqual(f.removed.map(([id])=>id),['chess-console','youtube-player-console','unattached-console']);
});

test('physical panel ownership governs shared aliases and releasing the panel restores cleanup',()=>{
  const f=fixture({livePanelIds:['bot-plaza-console']});
  assert.equal(typeof f.scope.closeUnretainedFeaturePanel,'function','production helper must be executed');
  const closed=[];
  for(const alias of ['agent','bot-plaza'])f.scope.closeUnretainedFeaturePanel('bot-plaza-console',()=>closed.push(alias));
  assert.deepEqual(closed,[],'aliases must not close one shared live panel');
  f.live.delete('bot-plaza-console');
  f.scope.closeUnretainedFeaturePanel('bot-plaza-console',()=>closed.push('released'));
  assert.deepEqual(closed,['released']);
});

test('an inactive assembly cannot retain a panel and owner cleanup errors are not hidden',()=>{
  const f=fixture({active:false,livePanelIds:['chess-console']});
  assert.equal(typeof f.scope.closeUnretainedFeaturePanel,'function');
  let closed=0;f.scope.closeUnretainedFeaturePanel('chess-console',()=>closed++);
  assert.equal(closed,1);
  const error=Error('owner cleanup failed');
  assert.throws(()=>f.scope.closeUnretainedFeaturePanel('chess-console',()=>{throw error;}),failure=>failure===error);
});
