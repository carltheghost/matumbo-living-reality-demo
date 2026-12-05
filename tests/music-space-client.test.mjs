import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusicSpaceClient, musicSpaceDiagnostics} from '../src/domains/music-space-client.js';

// Synthetic identity only; real MusicSpaceClient, no cryptography mock.
const fixtureIdentity = () => ({objectId:'obj_'+'1'.repeat(32),lineageId:'lin_'+'2'.repeat(32)});

test('diagnostics exclude every protected value across roles, payload sizes and unknown fields', () => {
  for (const role of ['owner', 'listener']) for (const length of [0, 1, 8000]) {
    const secret = 'private-fixture-' + 'x'.repeat(length);
    const state = {status:'ready', pending:false, error:secret, session:{role, ticket:secret},
      crypto:{privateKey:secret}, lastReceipt:{result:{invitation:secret}},
      space:{...fixtureIdentity(), role, revision:7, policyEpoch:3,
        studio:{text:secret}, relic:{payload:secret, signature:secret},
        sharedPlaylist:{name:secret, entries:[{title:secret}]}, grants:[{token:secret}], futurePrivateField:secret}};
    const result = musicSpaceDiagnostics(state);
    assert.deepEqual(result, {status:'ready', pending:false, hasError:true, session:{role},
      space:{...fixtureIdentity(), role, revision:7, policyEpoch:3, hasSharedPlaylist:true, hasRelic:true}});
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.space));
  }
  assert.equal(musicSpaceDiagnostics({status:'locked', session:null, space:null}).space, null);
});

function clientFixture({loseCommand=false,listener=false}={}){
  const identity=fixtureIdentity(),requests=[];let revision=0,denied=false,lost=false;const commands=new Map();
  const info=()=>({session:denied?null:{role:listener?'listener':'owner',objectId:identity.objectId},cryptography:{relicSignatures:'ML-DSA-65',hybridKeyExchange:false}});
  const fetchFn=async(path,options)=>{
    const body=options.body?JSON.parse(options.body):null;requests.push({path,options,body});let status=200,data;
    if(path.endsWith('/session'))data=info();else if(path.endsWith('/register'))data={};
    else if(path.endsWith('/command')){if(!commands.has(body.commandId))commands.set(body.commandId,{status:'accepted',objectId:identity.objectId,commandId:body.commandId,revision:++revision,policyEpoch:0,result:{invitation:'disposable-example-token'},scope:'local-service'});data=commands.get(body.commandId);if(loseCommand&&!lost){lost=true;throw Error('Connection lost after server commit');}}
    else if(denied){status=403;data={error:'Revoked'};}else data={...identity,role:listener?'listener':'owner',revision,studio:listener?undefined:{text:'private example'},sharedPlaylist:null};
    return {ok:status===200,status,json:async()=>data};
  };
  const client=createMusicSpaceClient({identity,fetchFn,location:{hash:'',pathname:'/',search:''}});return {client,requests,commands,revoke:()=>{denied=true;}};
}

test('an ambiguous mutation retries the same command and never publishes its invitation in snapshots',async()=>{
  const fixture=clientFixture({loseCommand:true}),{client}=fixture;await client.connect();assert.equal(client.getSnapshot().crypto.relicSignatures,'ML-DSA-65');
  await assert.rejects(client.command('studio.write',{text:'a draft'}),/lost/);assert.equal(client.getSnapshot().pending,true);await assert.rejects(client.command('studio.write',{text:'another'}),/previous/);
  const result=await client.retry();assert.equal(result.revision,1);assert.equal(fixture.commands.size,1);assert.equal(client.getSnapshot().pending,false);assert.equal(JSON.stringify(client.getSnapshot()).includes('disposable-example-token'),false);
  const requests=fixture.requests.filter(item=>item.path.endsWith('/command'));assert.deepEqual(requests[0].body,requests[1].body);assert.equal(requests[0].options.credentials,'same-origin');assert.equal(requests[0].options.redirect,'error');client.destroy();
});

test('listener client never registers an owner or sends edits; revoked reads clear prior private projections',async()=>{
  const f=clientFixture({listener:true});await f.client.connect();assert.equal(f.requests.some(item=>item.path.endsWith('/register')),false);await assert.rejects(f.client.command('studio.write',{text:'forged'}),/owner/);assert.equal(f.commands.size,0);
  f.revoke();await f.client.refresh();assert.equal(f.client.getSnapshot().space,null);assert.equal(f.client.getSnapshot().session,null);f.client.destroy();
});

test('launcher ticket leaves history before its claim and never enters the observable client state',async()=>{
  const order=[],identity=fixtureIdentity(),location={hash:'#music-ticket=example-one-use-ticket',pathname:'/',search:'?feature=music'};
  const client=createMusicSpaceClient({identity,location,history:{replaceState(_a,_b,url){order.push(['history',url]);}},fetchFn:async(path,options)=>{order.push(['request',path]);return {ok:true,status:200,json:async()=>({session:null})};}});
  await client.connect();assert.deepEqual(order[0],['history','/?feature=music']);assert.equal(JSON.stringify(client.getSnapshot()).includes('example-one-use-ticket'),false);client.destroy();
});

test('a fresh ticket during connection is consumed once after the stale read settles',async()=>{
  for(const nextRole of ['owner','listener']){
    const identity=fixtureIdentity(),claims=[],observations=[],order=[];
    const location={hash:'',pathname:'/',search:'?feature=music'};
    let release,first=true,role=null;
    const client=createMusicSpaceClient({identity,location,history:{replaceState(){order.push('clear');location.hash='';}},fetchFn:async(path,options)=>{
      if(first){first=false;await new Promise(resolve=>{release=resolve;});}
      if(options.body&&path.endsWith('/session')){claims.push(JSON.parse(options.body).ticket);order.push('claim');role=nextRole;}
      const data=path.endsWith('/session')?{session:role?{role,objectId:identity.objectId}:null}:
        path.endsWith('/register')?{}:{...identity,role,revision:0,sharedPlaylist:null};
      return {ok:true,status:200,json:async()=>data};
    }});
    client.subscribe(value=>observations.push(JSON.stringify(value)));
    const old=client.connect();
    location.hash='#music-ticket=fresh-fixture-ticket';
    const fresh=client.connect();
    assert.equal(location.hash,'');
    assert.equal(client.getSnapshot().space,null);
    release();await Promise.all([old,fresh]);
    assert.deepEqual(order,['clear','claim']);
    assert.deepEqual(claims,['fresh-fixture-ticket']);
    assert.equal(client.getSnapshot().session.role,nextRole);
    assert.equal(client.getSnapshot().status,'ready');
    assert.equal(observations.some(value=>value.includes('fresh-fixture-ticket')),false);
    client.destroy();
  }
});

test('a late owner read cannot republish private data after a listener transition',async()=>{
  const identity=fixtureIdentity();let role='owner',delay=false,release;
  const client=createMusicSpaceClient({identity,location:{hash:''},fetchFn:async(path)=>{
    if(path.endsWith('/session'))return {ok:true,status:200,json:async()=>({session:{role,objectId:identity.objectId}})};
    if(path.endsWith('/register'))return {ok:true,status:200,json:async()=>({})};
    const value={...identity,role,revision:0,...(role==='owner'?{studio:{text:'private before role change'}}:{sharedPlaylist:null})};
    if(delay){delay=false;await new Promise(resolve=>{release=resolve;});}
    return {ok:true,status:200,json:async()=>value};
  }});
  await client.connect();const observations=[];client.subscribe(value=>observations.push(value));delay=true;const oldRead=client.refresh();while(!release)await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(client.getSnapshot().space,null);role='listener';await client.refresh();release();await oldRead;
  assert.equal(client.getSnapshot().session.role,'listener');assert.equal(client.getSnapshot().space.studio,undefined);assert.equal(observations.some(value=>value.session?.role==='listener'&&value.space?.studio),false);client.destroy();
});

test('retry is single-flight and caller mutation cannot change an unresolved command',async()=>{
  const identity=fixtureIdentity(),commands=[];let release,revision=0;
  const client=createMusicSpaceClient({identity,location:{hash:''},fetchFn:async(path,options)=>{
    let data;if(path.endsWith('/session'))data={session:{role:'owner'}};else if(path.endsWith('/register'))data={};else if(path.endsWith('/command')){
      const body=JSON.parse(options.body);commands.push(body);if(commands.length===1){revision=1;throw Error('Lost acknowledgement');}await new Promise(resolve=>{release=resolve;});data={status:'accepted',scope:'local-service',objectId:identity.objectId,commandId:body.commandId,revision:1,policyEpoch:0,result:{}};
    }else data={...identity,role:'owner',revision,studio:{text:''}};
    return {ok:true,status:200,json:async()=>data};
  }});
  await client.connect();const payload={text:'original'};await assert.rejects(client.command('studio.write',payload),/Lost/);payload.text='changed by caller';
  const first=client.retry(),second=client.retry();while(!release)await new Promise(resolve=>setTimeout(resolve,0));assert.equal(commands.length,2);assert.deepEqual(commands[0],commands[1]);release();await Promise.all([first,second]);assert.equal(client.getSnapshot().pending,false);client.destroy();
});

test('unbound receipts stay unresolved and an expired session can reconnect to recover the exact command',async()=>{
  const identity=fixtureIdentity();let mode='wrong-receipt',seen=null;
  const client=createMusicSpaceClient({identity,location:{hash:''},fetchFn:async(path,options)=>{
    let data,status=200;if(path.endsWith('/session'))data={session:{role:'owner'}};else if(path.endsWith('/register'))data={};else if(path.endsWith('/command')){
      const body=JSON.parse(options.body);if(seen)assert.deepEqual(body,seen);seen=body;
      if(mode==='expired'){status=401;data={error:'Session expired'};}else data={status:mode==='wrong-receipt'?'not-accepted':'accepted',scope:'local-service',objectId:identity.objectId,commandId:body.commandId,revision:body.expectedRevision+1,policyEpoch:0,result:{}};
    }else data={...identity,role:'owner',revision:0,studio:{text:''}};
    return {ok:status===200,status,json:async()=>data};
  }});
  await client.connect();await assert.rejects(client.command('studio.write',{text:'recoverable'}),/receipt/);assert.equal(client.getSnapshot().pending,true);
  mode='expired';await assert.rejects(client.retry(),/expired/);assert.equal(client.getSnapshot().pending,true);assert.equal(client.getSnapshot().session,null);
  mode='accepted';await client.connect();assert.equal(client.getSnapshot().pending,true);await client.retry();assert.equal(client.getSnapshot().pending,false);client.destroy();
});
