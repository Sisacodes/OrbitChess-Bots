'use strict';

const {Chess}=require('chess.js');
const {performance}=require('node:perf_hooks');
const {createEngine}=require('../bot.cjs');
const {sunfishConfig,createSunfishEngine}=require('./engine.cjs');

function limit(env,key,defaultValue,min,max){
  const raw=env[key]??String(defaultValue);
  if(!/^\d+$/.test(raw)||Number(raw)<min||Number(raw)>max) throw Error(key+' must be '+min+'–'+max+'.');
  return Number(raw);
}
function matchConfig(env=process.env){
  return {
    games:limit(env,'ORBIT_SUNFISH_TEST_GAMES',2,1,4),
    maxPlies:limit(env,'ORBIT_SUNFISH_TEST_PLIES',160,2,200),
    moveMs:limit(env,'ORBIT_SUNFISH_TEST_MOVE_MS',100,50,300),
    skill:limit(env,'ORBIT_SUNFISH_TEST_STOCKFISH_SKILL',0,0,20)
  };
}
function result(board){
  if(board.isCheckmate()) return {reason:'checkmate',winner:board.turn()==='w'?'b':'w'};
  if(board.isStalemate()) return {reason:'stalemate',winner:null};
  if(board.isThreefoldRepetition()) return {reason:'threefold repetition',winner:null};
  if(board.isInsufficientMaterial()) return {reason:'insufficient material',winner:null};
  if(board.isDraw()) return {reason:'draw rule',winner:null};
  return {reason:'ply limit (unfinished)',winner:null};
}

// Offline legal arbiter; deliberately has no keys, API, queue or live endpoint.
async function playMatch({white,black,whiteName,blackName,maxPlies,moveMs,signal,id}){
  const board=new Chess(),engines={w:white,b:black},times={w:[],b:[]};
  const abort=()=>{white.close();black.close();};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    if(signal?.aborted) throw Error('Offline match stopped.');
    await white.init();
    await black.init();
    board.header('Event','OrbitChess offline engine test','White',whiteName,'Black',blackName);
    while(!board.isGameOver()&&board.history().length<maxPlies){
      if(signal?.aborted) throw Error('Offline match stopped.');
      const turn=board.turn(),moves=board.history(),start=performance.now();
      const uci=await engines[turn].move({id,moves,revision:moves.length,fen:board.fen(),
        turn,color:turn,clock:{moveRemainingMs:15000}},moveMs);
      times[turn].push(performance.now()-start);
      const legal=board.moves({verbose:true}).find(m=>m.lan===uci);
      if(!legal) throw Error('Offline engine returned an illegal UCI move.');
      board.move({from:legal.from,to:legal.to,promotion:legal.promotion});
    }
    const r=result(board);
    const winner=r.winner?(r.winner==='w'?whiteName:blackName):null;
    const outcome=r.winner==='w'?'1-0':r.winner==='b'?'0-1':board.isGameOver()?'1/2-1/2':'*';
    board.header('Result',outcome);
    const timing=Object.fromEntries(Object.entries(times).map(([color,t])=>[color,{
      moves:t.length,averageMs:t.length?Math.round(t.reduce((a,b)=>a+b,0)/t.length):null,
      maxMs:t.length?Math.round(Math.max(...t)):null
    }]));
    return {white:whiteName,black:blackName,result:outcome,winner,reason:r.reason,plies:board.history().length,timing,pgn:board.pgn()};
  }finally{
    signal?.removeEventListener('abort',abort);
    white.close();black.close();
  }
}

async function main(signal){
  const cfg=matchConfig();
  const sunfish=sunfishConfig();
  const sfName='Stockfish Lite skill '+cfg.skill;
  for(let i=0;i<cfg.games;i++){
    if(signal.aborted) throw Error('Offline match stopped.');
    const isSunfishWhite=i%2===0;
    const classic=createSunfishEngine(sunfish);
    let stock;
    try{stock=createEngine(cfg.skill);}catch(e){classic.close();throw e;}
    const record=await playMatch({
      white:isSunfishWhite?classic:stock,black:isSunfishWhite?stock:classic,
      whiteName:isSunfishWhite?'Sunfish':sfName,blackName:isSunfishWhite?sfName:'Sunfish',
      maxPlies:cfg.maxPlies,moveMs:cfg.moveMs,signal,id:'offline-'+(i+1)
    });
    const {pgn,...summary}=record;
    console.log(JSON.stringify(summary));
    console.log(pgn+'\n');
  }
}
if(require.main===module){
  const control=new AbortController();
  process.once('SIGINT',()=>control.abort());process.once('SIGTERM',()=>control.abort());
  main(control.signal).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={playMatch,matchConfig};
