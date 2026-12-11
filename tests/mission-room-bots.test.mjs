import test from 'node:test';
import assert from 'node:assert/strict';
import {createMissionRoomBots} from '../src/domains/mission-room-bots.js';

const scope={roomId:'demo-room',missionId:'local-test'};
test('a running mission installs a different live bot which reviews the actual first reply',()=>{
  const demo=createMissionRoomBots(scope),go=(action,goal)=>demo.advance({...scope,goal},action);
  assert.equal(go('hatch').ok,false);
  assert.match(go('start','Fix mobile clipping').state.rows[0].text,/narrow screen/);
  const a=go('hatch').state;
  assert.deepEqual(a.rows.map(x=>x.role),['Builder','Challenger']);
  assert.match(a.rows[1].text,/desktop width/);
  assert.equal(go('hatch').ok,false);
  const b=go('revise','The object feels slow').state;
  assert.match(b.rows[2].text,/timed repeat run/);
  assert.match(b.rows[3].text,/same conditions/);
  assert.equal(go('stop').state.phase,'stopped');
  assert.equal(go('revise','Should not run').ok,false);
  assert.equal(demo.snapshot().rows.length,4);
});
test('a parallel room never borrows messages, authorization, or the round budget',()=>{
  const a=createMissionRoomBots(scope),other={...scope,roomId:'second-room'},b=createMissionRoomBots(other);
  assert.equal(a.advance({...other,goal:'unowned'},'start').reason,'different-room-or-mission');
  assert.equal(a.advance({...scope,goal:'Check one action'},'start').ok,true);
  assert.equal(a.advance(scope,'hatch').ok,true);
  for(let i=0;i<3;i++)assert.equal(a.advance({...scope,goal:'Revision '+i},'revise').ok,true);
  assert.equal(a.advance({...scope,goal:'fourth'},'revise').reason,'round-unavailable');
  assert.equal(a.advance(scope,'unknown').reason,'unknown-action');
  assert.deepEqual(b.snapshot().rows,[]);
});
