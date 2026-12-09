import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../src/render/reality-assembly.js',import.meta.url),'utf8');
const start=source.indexOf('  catalogSearch.oninput=event=>applySearch(event.target.value);');
const end=source.indexOf("  all('[data-home]')",start);
assert.ok(start>=0&&end>start,'use the existing Assembly connection code');

function fixture(){
  const events=[],quickSearch={},catalogSearch={},form={};
  let open=false;
  runInNewContext(source.slice(start,end),{quickSearch,catalogSearch,
    root:{classList:{contains:()=>open}},
    applySearch:value=>events.push(['search',value]),
    setDirectory:(value,options)=>{open=value;events.push(['directory',value,options.focusSearch]);},
    selectSearchResult:()=>events.push(['select']),
    find:selector=>{assert.equal(selector,'[data-quick-find]');return form;}});
  return {events,quickSearch,form};
}
test('Tab and discovery-only focus do not open the Assembly object directory',()=>{
  const {quickSearch,events}=fixture();
  quickSearch.onfocus?.();
  quickSearch.onkeydown?.({key:'Tab',preventDefault(){throw Error('Tab was consumed');}});
  assert.deepEqual(events,[]);
});
test('explicit click and typing still show object search without stealing focus',()=>{
  const {quickSearch,events}=fixture();
  quickSearch.onclick();
  quickSearch.oninput({target:{value:'Chess'}});
  assert.deepEqual(events,[['directory',true,false],['directory',true,false],['search','Chess']]);
});
test('keyboard can open search deliberately or submit with Enter',()=>{
  const {quickSearch,form,events}=fixture();
  let prevented=0;
  const evt={key:'ArrowDown',preventDefault(){prevented++;}};
  quickSearch.onkeydown(evt);quickSearch.onkeydown(evt);
  form.onsubmit({preventDefault(){prevented++;}});
  assert.equal(prevented,2);
  assert.deepEqual(events,[['directory',true,false],['select']]);
});
