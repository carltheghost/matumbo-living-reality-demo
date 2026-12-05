import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerDocument} from './ui-owner-dom.mjs';
import {mountEconomicOwnerLinks} from '../src/render/economic-owner-links.js';
import {mountCreatorEconomyTools} from '../src/render/creator-economy-tools.js';
import {createEconomicRuntime} from '../src/domains/economic-runtime.js';
import {createTokenEngine} from '../src/domains/token.js';
import {serializeTokenEngine} from '../src/domains/token-store.js';
import {createSimulatedEconomy} from '../src/domains/simulated-economy.js';
import {getTumboSupplyPolicy} from '../src/domains/token-supply-policy.js';

const store=()=>{const rows=new Map();return {getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,value)};};
function hosts(doc){
  const nodes={};
  for(const id of ['paycore-console','t402-console','ledger-proof-console','nft-atelier-console']){
    const node=doc.createElement('aside');node.id=id;const native=doc.createElement('p');native.textContent='Existing '+id;node.append(native);doc.body.append(node);nodes[id]={node,native};
  }
  return nodes;
}

test('native economic links open existing service/proof panes without replacing accounts or house reserves',async t=>{
  const doc=createOwnerDocument(),panels=hosts(doc),engine=createTokenEngine(),storage=store();
  engine.faucet('u:you','TUMBO',20000,{idempotencyKey:'owner-links-fund'});
  const economy=createSimulatedEconomy({engine,storage,seedLiquidity:false});
  const pool=economy.createHousePool({name:'Existing bounded pool',capacityFluff:1000,idempotencyKey:'owner-links-pool'}).pool;
  economy.reserveHousePoolContribution({poolId:pool.id,contributor:'you',amountFluff:500,idempotencyKey:'owner-links-hold'});
  let links=null;
  const runtime=createEconomicRuntime({engine,storage:store(),onChange:snapshot=>links?.refresh(snapshot)});
  const creator=mountCreatorEconomyTools({host:panels['nft-atelier-console'].node,runtime,
    documentRoot:doc,windowRoot:doc.defaultView,applyDesign:()=>({applied:true}),onNavigate:()=>assert.fail('opening a tab cannot execute design steps')});
  const navigation=[];
  links=mountEconomicOwnerLinks({documentRoot:doc,runtime,onOpen:tab=>{navigation.push(tab);return creator.open(tab);}});
  t.after(()=>{links.dispose();creator.dispose();runtime.dispose();});
  const originalLedger=engine.ledger,before=serializeTokenEngine(engine),policy=getTumboSupplyPolicy();
  assert.equal(policy.intendedMaximum.wholeTumbo,'40000000000000');
  assert.equal(doc.querySelector('#ourplace-economy'),null,'shared tools remain lazy');
  assert.equal(doc.querySelectorAll('[data-shared-economic-summary]').length,3);
  for(const host of Object.values(panels))assert.equal(host.native.parentNode,host.node);
  assert.ok(doc.querySelectorAll('[data-shared-economic-summary]').every(node=>node.textContent.includes('0.000 TUMBO-SIM')));
  await panels['paycore-console'].node.querySelector('[data-open-shared-economy]').click();
  const mounted=doc.querySelector('#ourplace-economy');assert.ok(mounted);
  assert.equal(doc.querySelector('#ourplace-services').hidden,false);assert.equal(doc.querySelector('#ourplace-proof').hidden,true);
  await panels['t402-console'].node.querySelector('[data-open-shared-economy]').click();
  await panels['ledger-proof-console'].node.querySelector('[data-open-shared-economy]').click();
  assert.equal(doc.querySelector('#ourplace-economy'),mounted,'all links reuse one current owner');
  assert.equal(doc.querySelector('#ourplace-proof').hidden,false);assert.equal(doc.querySelector('#ourplace-services').hidden,true);
  assert.deepEqual(navigation,['services','services','proof']);
  assert.equal(engine.ledger,originalLedger);assert.equal(serializeTokenEngine(engine),before);
  assert.equal(engine.balance('sys:escrow','TUMBO'),500);assert.equal(economy.verify().ok,true);
  runtime.kernel.fundPool({from:'u:you',purpose:'rewards',amountFluff:1001,idempotencyKey:'owner-links-reward-fund'});
  await Promise.resolve(); // The current runtime coalesces projection updates.
  assert.ok(doc.querySelectorAll('[data-shared-economic-summary]').every(node=>node.textContent.includes('1.001 TUMBO-SIM')));
  assert.equal(engine.balance('sys:escrow','TUMBO'),500);assert.deepEqual(getTumboSupplyPolicy(),policy);
  const afterFunding=serializeTokenEngine(engine);links.refresh();creator.close();creator.open('services');
  assert.equal(serializeTokenEngine(engine),afterFunding);
  links.dispose();for(const host of Object.values(panels))assert.equal(host.native.parentNode,host.node);
  assert.equal(doc.querySelectorAll('[data-shared-economic-summary]').length,0);
});

test('unavailable or malformed shared history cannot present invented balances or navigate',async()=>{
  const doc=createOwnerDocument();hosts(doc);let calls=0;
  const links=mountEconomicOwnerLinks({documentRoot:doc,runtime:{snapshot(){throw Error('Saved history is held');}},onOpen(){calls++;}});
  for(const button of doc.querySelectorAll('[data-open-shared-economy]')){assert.equal(button.disabled,true);await button.click();}
  assert.equal(calls,0);assert.match(doc.querySelector('[data-shared-economic-summary]').textContent,/unavailable/);
  links.refresh({canonicalReceiptCount:0,commandCount:0,canonicalChainValid:true,pools:{rewards:{amountFluff:-1}}});
  assert.ok(doc.querySelectorAll('[data-open-shared-economy]').every(button=>button.disabled));
  links.dispose();
});

test('Creator section selection validates before opening and preserves unrelated local controls',()=>{
  const doc=createOwnerDocument(),panels=hosts(doc),creator=mountCreatorEconomyTools({host:panels['nft-atelier-console'].node,
    runtime:null,error:Error('History unavailable'),documentRoot:doc,windowRoot:doc.defaultView});
  assert.throws(()=>creator.open('execute'),/Unknown/);assert.equal(creator.root.open,undefined);
  assert.equal(creator.open('proof'),false);assert.equal(panels['nft-atelier-console'].native.parentNode,panels['nft-atelier-console'].node);
  creator.dispose();
});
