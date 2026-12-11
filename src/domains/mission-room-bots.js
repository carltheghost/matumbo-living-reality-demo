import {createBotRegistry,createBotRuntime,createMessageBus} from './bot-plaza.js';

const roles=Object.freeze({scholar:'Builder',skeptic:'Challenger'});
const clean=value=>String(value??'').trim().replace(/\s+/g,' ').slice(0,240);
const nilStorage={getItem(){return null;},setItem(){}};
// Trust only shipped modules. A room is isolated from the global Plaza bus,
// local user records, provider tools, and every other room.
export function createMissionRoomBots({roomId,missionId,now}={}){
 if(!/^[\w-]{1,64}$/.test(roomId??'')||!/^[\w-]{1,64}$/.test(missionId??''))throw new TypeError('An exact demo room and mission are required.');
 const registry=createBotRegistry({storage:nilStorage,now});
 const bus=createMessageBus({now,maxLog:24});
 const runtime=createBotRuntime({registry,bus,now});
 let phase='idle',goal='',rounds=0,working=false;
 const botId=role=>'mission-'+role;
 const rows=()=>bus.getLog().filter(row=>row.kind==='chat'&&row.to==='user'&&Object.keys(roles).some(role=>botId(role)===row.from))
  .map(row=>Object.freeze({id:row.id,role:roles[row.from.slice(8)],text:row.text}));
 const snapshot=()=>Object.freeze({roomId,missionId,phase,goal,rounds,rows:Object.freeze(rows())});
 const scope=input=>input?.roomId===roomId&&input?.missionId===missionId;
 const failure=reason=>Object.freeze({ok:false,reason});
 function install(role,answer){
  registry.install({id:botId(role),name:roles[role],version:'1.0.0',capabilities:[],onMessage:(_ctx,msg)=>answer(msg.text)},
   {persisted:false,approvedCapabilities:[]});
 }
 function builder(text){
  const focus=/phone|mobile|screen/i.test(text)?'a narrow screen':/slow|speed|fast/i.test(text)?'a timed repeat run':'one repeatable user action';
  return 'Proposal: test “'+text+'” with '+focus+'. Keep the original result for comparison.';
 }
 function challenger(proposal){
  const criterion=proposal.includes('narrow screen')?'test the same action at desktop width':proposal.includes('timed repeat')?'run the baseline under the same conditions':'state exactly what would count as a failure';
  return 'I read the Builder’s proposal. Before accepting it, '+criterion+'. Compare the new result with the original.';
 }
 function advance(input,action){
  if(!scope(input))return failure('different-room-or-mission');
  if(working)return failure('busy');
  working=true;try{
   if(action==='start'){
    if(phase!=='idle'||!clean(input.goal))return failure('invalid-start');
    goal=clean(input.goal);phase='running';install('scholar',builder);
    runtime.tellBot(botId('scholar'),goal);
   }else if(action==='hatch'){
    if(phase!=='running')return failure('not-running');
    const last=rows().at(-1);if(!last)return failure('no-builder-output');
    install('skeptic',challenger);phase='debating';
    runtime.tellBot(botId('skeptic'),last.text);
   }else if(action==='revise'){
    if(phase!=='debating'||rounds>=3)return failure('round-unavailable');
    const revision=clean(input.goal);if(!revision)return failure('empty-revision');
    rounds++;goal=revision;runtime.tellBot(botId('scholar'),goal);
    runtime.tellBot(botId('skeptic'),rows().at(-1).text);
   }else if(action==='stop'){
    if(phase==='idle'||phase==='stopped')return failure('not-running');
    for(const id of Object.keys(roles).map(botId))if(registry.getBot(id))registry.setEnabled(id,false);
    phase='stopped';
   }else return failure('unknown-action');
   return Object.freeze({ok:true,state:snapshot()});
  }finally{working=false;}
 }
 return Object.freeze({snapshot,advance});
}
