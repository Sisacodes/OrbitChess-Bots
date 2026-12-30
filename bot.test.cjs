'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{Chess}=require('chess.js');const {config,reconstruct,readKey,createEngine}=require('./bot.cjs');
const fake='oba1_'+'A'.repeat(43);
test('defaults to loopback; live requires explicit opt-in, correct scope, bounded settings',()=>{
 const base={ORBIT_ARENA_KEY:fake};
 assert.equal(config(base).url,'http://127.0.0.1:4290');
 assert.throws(()=>config({...base,ORBIT_ARENA_URL:'https://chess-api.devorbit.co.za'}),/deliberately/);
 assert.throws(()=>config({...base,ORBIT_ARENA_URL:'https://example.invalid'}),/only/);
 assert.throws(()=>config({...base,ORBIT_ARENA_SKILL:'21'}),/0–20/);
 assert.throws(()=>config({...base,ORBIT_ARENA_GAMES:'11'}),/1–10/);
 assert.throws(()=>readKey({ORBIT_ARENA_KEY:'human-token'}),/valid bot/);
});
test('server history and FEN must agree before engine can play',()=>{
 const c=new Chess();c.move('e4');
 const g={moves:['e4'],revision:1,fen:c.fen(),turn:'b',color:'b'};
 assert.equal(reconstruct(g).fen(),c.fen());
 assert.throws(()=>reconstruct({...g,fen:new Chess().fen()}),/disagree/);
 assert.throws(()=>reconstruct({...g,revision:0}),/Invalid/);
 assert.throws(()=>reconstruct({...g,moves:['e4\nquit']}),/Invalid SAN/);
});
test('actual single-threaded Stockfish produces a legal move from real chess position',async()=>{
 const engine=createEngine(5);try{
  await engine.init();const c=new Chess();c.move('e4');
  const g={moves:['e4'],revision:1,fen:c.fen(),color:'b',turn:'b',clock:{moveRemainingMs:15000}};
  const uci=await engine.move(g,100);assert.ok(c.moves({verbose:true}).some(m=>m.lan===uci));
 }finally{engine.close();}
});
