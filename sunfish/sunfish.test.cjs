'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {Chess}=require('chess.js');
const {config}=require('../bot.cjs');
const {sunfishConfig,createSunfishEngine}=require('./engine.cjs');
const {runSunfish}=require('./bot.cjs');
const {matchConfig,playMatch}=require('./match.cjs');

const fixture=()=>createSunfishEngine({dir:join(__dirname,'fixtures'),script:join(__dirname,'fixtures','fake-sunfish.py'),python:'python3'});
const state=(moves=[],id='test',clock=15000)=>{
  const c=new Chess();moves.forEach(m=>c.move(m));
  return {id,moves,revision:moves.length,fen:c.fen(),color:c.turn(),turn:c.turn(),clock:{moveRemainingMs:clock}};
};

test('external checkout required; offline runner has strictly bounded settings',()=>{
  assert.throws(()=>sunfishConfig({}),/Set ORBIT_SUNFISH_DIR/);
  assert.throws(()=>sunfishConfig({ORBIT_SUNFISH_DIR:__dirname}),/both sunfish.py and sunfish_ui/);
  assert.equal(matchConfig({}).games,2);
  for(const [k,v] of Object.entries({ORBIT_SUNFISH_TEST_GAMES:'5',ORBIT_SUNFISH_TEST_PLIES:'201',ORBIT_SUNFISH_TEST_MOVE_MS:'301',ORBIT_SUNFISH_TEST_STOCKFISH_SKILL:'21'})){
    assert.throws(()=>matchConfig({[k]:v}),new RegExp(k));
  }
});

test('UCI handshake, sanitized child environment, legal white and black moves; rejects inconsistent position',async()=>{
  const prior=process.env.ORBIT_ARENA_KEY;process.env.ORBIT_ARENA_KEY='not-a-real-credential';
  const engine=fixture();
  if(prior===undefined) delete process.env.ORBIT_ARENA_KEY;else process.env.ORBIT_ARENA_KEY=prior;
  try{
    await engine.init();
    assert.equal(await engine.move(state(),100),'e2e4');
    assert.equal(await engine.move(state(['e4']),100),'g8f6');
    await assert.rejects(engine.move({...state(['e4']),fen:new Chess().fen()},100),/disagree/);
    await assert.rejects(engine.move({...state(['e4']),color:'w'},100),/No engine move/);
    await assert.rejects(engine.move(state([], 'test', 100),100),/Insufficient/);
  }finally{engine.close();}
});

test('rejects illegal bestmove and closes engine',async()=>{
  const engine=fixture();
  try{
    await engine.init();
    await assert.rejects(engine.move(state(['d4']),100),/no legal UCI/);
    await assert.rejects(engine.move(state(),100),/unavailable/);
  }finally{engine.close();}
});

test('hung engine times out and is terminated',async()=>{
  const engine=fixture();
  try{
    await engine.init();
    await assert.rejects(engine.move(state(['c4'],'test',700),100),/timed out/);
    await assert.rejects(engine.move(state(),100),/unavailable/);
  }finally{engine.close();}
});

test('Sunfish Arena runner uses scoped API protocol and legal revisioned move',async()=>{
  const settings=config({ORBIT_ARENA_KEY:'oba1_'+'X'.repeat(43),ORBIT_ARENA_POLL_MS:'650'});
  const calls=[],logs=[];
  const game={...state(),white:'Sunfish',black:'Stockfish'};
  let joined=false;
  const api=async(action,body)=>{
    calls.push([action,body]);
    if(action==='status') return joined?{state:'game',game}:{state:'idle'};
    if(action==='join'){joined=true;return {state:'game',game};}
    if(action==='move') return {game:{...game,revision:1,result:{winner:'w',reason:'mock-finished'}}};
    throw Error('Unexpected API call');
  };
  const r=await runSunfish(settings,{api,engine:fixture(),log:line=>logs.push(line)});
  assert.deepEqual(calls.map(([action])=>action),['status','join','status','move']);
  assert.deepEqual(calls.at(-1)[1],{gameId:'test',revision:0,uci:'e2e4'});
  assert.equal(r.completed,1);
  assert.match(logs[0],/^Sunfish classic ready/);
});

test('offline arbiter labels capped games unfinished and closes both engines',async()=>{
  let closed=0;
  const white={init:async()=>{},move:async()=> 'e2e4',close:()=>closed++};
  const black={init:async()=>{},move:async()=> 'e7e5',close:()=>closed++};
  const r=await playMatch({white,black,whiteName:'A',blackName:'B',maxPlies:2,moveMs:100,id:'offline'});
  assert.equal(r.result,'*');assert.equal(r.reason,'ply limit (unfinished)');assert.equal(r.winner,null);
  assert.equal(r.plies,2);assert.equal(closed,2);assert.match(r.pgn,/1\. e4 e5/);
});

test('actual pinned Sunfish speaks UCI and plays legal moves as both colors',
  {skip:!process.env.ORBIT_SUNFISH_DIR&&'Set ORBIT_SUNFISH_DIR to run this integration check'},async()=>{
    const engine=createSunfishEngine(sunfishConfig());
    try{
      await engine.init();
      for(const g of [state([], 'white'),state(['e4'],'black'),state(['e4','e5','Nf3','Nc6','Bb5','a6'],'midgame')]){
        const c=new Chess();g.moves.forEach(m=>c.move(m));
        const uci=await engine.move(g,100);
        assert.ok(c.moves({verbose:true}).some(m=>m.lan===uci));
      }
    }finally{engine.close();}
  });
