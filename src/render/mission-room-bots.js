import {createMissionRoomBots} from '../domains/mission-room-bots.js';

export function mountMissionRoomBots(host){
 if(!host)return null;
 const doc=host.ownerDocument,scope={roomId:'bot-plaza-demo-room',missionId:'specialist-debate'};
 const demo=createMissionRoomBots(scope);
 const goal=host.querySelector('[data-mission-goal]'),status=host.querySelector('[data-mission-status]'),log=host.querySelector('[data-mission-log]');
 const buttons=[...host.querySelectorAll('[data-mission-action]')];
 function render(state){
  log.replaceChildren(...state.rows.map(({role,text})=>{const li=doc.createElement('li');li.textContent=role+': '+text;return li;}));
  for(const button of buttons){
   const action=button.dataset.missionAction,phase=state.phase;
   button.disabled=action==='start'?phase!=='idle':action==='hatch'?phase!=='running':
    action==='revise'?phase!=='debating'||state.rounds>=3:phase==='idle'||phase==='stopped';
  }
 }
 for(const button of buttons)button.addEventListener('click',()=>{
  const result=demo.advance({...scope,goal:goal.value},button.dataset.missionAction);
  status.textContent=result.ok?'Mission '+result.state.phase+'.':result.reason==='empty-revision'||result.reason==='invalid-start'?'Enter a mission brief first.':'That action is not available.';
  if(result.ok)render(result.state);
 });
 render(demo.snapshot());return demo;
}
