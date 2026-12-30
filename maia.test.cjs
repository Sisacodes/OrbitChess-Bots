'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { config, run } = require('./bot.cjs');
const { maiaConfig, createMaiaEngine } = require('./maia/adapter.cjs');
const fake = 'oba1_'+'A'.repeat(43);
function state(moves=[],clock=15000){const board=new Chess();for(const m of moves)board.move(m);return {id:'local-test',white:'Mock Maia',black:'Mock rival',moves,revision:moves.length,fen:board.fen(),color:board.turn(),turn:board.turn(),clock:{moveRemainingMs:clock}};}
function fixture(mode='legal',settings={}){
  const code=`const rl=require('node:readline').createInterface({input:process.stdin});
  const secret=process.env.ORBIT_ARENA_KEY||process.env.GITHUB_TOKEN;
  if(secret)process.exit(10);
  console.log(JSON.stringify({ready:true}));
  rl.on('line',line=>{const req=JSON.parse(line);
    if(${JSON.stringify(mode)}==='timeout')return;
    if(${JSON.stringify(mode)}==='bad-json'){console.log('broken');return;}
    if(req.skill!==1400||req.opponent!==1500){process.exit(11);return;}
    console.log(JSON.stringify({id:req.id,uci:${JSON.stringify(mode)}==='illegal'?'a1a8':req.fen.split(' ')[1]==='w'?'e2e4':'e7e5'}));
  });`;
  return createMaiaEngine({...maiaConfig({ORBIT_MAIA_OPPONENT_ELO:'1500'}),...settings},{executable:process.execPath,args:['-e',code]});
}

test('Maia defaults to bounded CPU Blitz settings; rejects invalid configuration',()=>{
  assert.equal(maiaConfig({}).kind,'blitz');
  assert.equal(maiaConfig({}).threads,2);
  assert.equal(maiaConfig({}).timeout,3000);
  for(const extra of [{ORBIT_MAIA_ELO:'x'},{ORBIT_MAIA_OPPONENT_ELO:'9999'},{ORBIT_MAIA_THREADS:'8'},{ORBIT_MAIA_TIMEOUT_MS:'0'},{ORBIT_MAIA_MODEL:'other'},{ORBIT_MAIA_SELECTION:'other'}]) assert.throws(()=>maiaConfig(extra));
  assert.throws(()=>config({ORBIT_ARENA_URL:'https://chess-api.devorbit.co.za',ORBIT_ARENA_KEY:fake}),/deliberately/);
});

test('JSONL worker sees no inherited secrets and can return a legal move for either color',async()=>{
  const oldArena=process.env.ORBIT_ARENA_KEY,oldGithub=process.env.GITHUB_TOKEN;
  process.env.ORBIT_ARENA_KEY=fake;process.env.GITHUB_TOKEN='synthetic-not-a-real-token';
  const engine=fixture();
  if(oldArena===undefined)delete process.env.ORBIT_ARENA_KEY;else process.env.ORBIT_ARENA_KEY=oldArena;
  if(oldGithub===undefined)delete process.env.GITHUB_TOKEN;else process.env.GITHUB_TOKEN=oldGithub;
  try{await engine.init();assert.equal(await engine.move(state()),'e2e4');assert.equal(await engine.move(state(['e4'])),'e7e5');
    await assert.rejects(engine.move({...state(),revision:1}),/Invalid/);
    await assert.rejects(engine.move({...state(),color:'b'}),/No engine move/);
    await assert.rejects(engine.move(state([],1000)),/Insufficient/);
  }finally{engine.close();}
});

test('malformed/illegal replies fail closed rather than playing a substitute move',async()=>{
  for(const [mode,expected] of [['illegal',/legal UCI/],['bad-json',/Malformed/]]){
    const engine=fixture(mode);try{await engine.init();await assert.rejects(engine.move(state()),expected);await assert.rejects(engine.move(state()),/unavailable/);}finally{engine.close();}
  }
});

test('bounded timeout terminates failed worker and disallows another request',async()=>{
  const engine=fixture('timeout',{timeout:100});try{await engine.init();await assert.rejects(engine.move(state()),/timed out/);await assert.rejects(engine.move(state()),/unavailable/);}finally{engine.close();}
});

test('external Arena run injects Maia transport and submits only one revision-checked legal move',async()=>{
  const settings={...config({ORBIT_ARENA_KEY:fake}),pollMs:1}, engine=fixture(), calls=[];let joined=false;
  const api=async(action,body)=>{calls.push({action,body});if(action==='status')return joined?{state:'game',game:state()}:{state:'idle'};
    if(action==='join'){joined=true;return {state:'game',game:state()};}
    if(action==='move')return {game:{...state(['e4']),result:{winner:'w',reason:'opponent-resigned'}}};throw Error('Unexpected API call');};
  const result=await run(settings,{engine,api,log:()=>{}});
  assert.equal(result.completed,1);assert.deepEqual(calls.map(c=>c.action),['status','join','status','move']);
  assert.deepEqual(calls.at(-1).body,{gameId:'local-test',revision:0,uci:'e2e4'});
});
