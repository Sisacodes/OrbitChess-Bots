'use strict';
// Offline only: no fetch, key, server, matchmaking, or paid service.
const { performance } = require('node:perf_hooks');
const { Chess } = require('chess.js');
const { createMaiaEngine, maiaConfig } = require('./adapter.cjs');
const { createEngine } = require('../bot.cjs');
const positions = [[],['e4'],['d4','d5','c4','e6','Nc3','Nf6'],['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O']];
function state(board,clock=15000){const moves=board.history();return {moves,revision:moves.length,fen:board.fen(),color:board.turn(),turn:board.turn(),clock:{moveRemainingMs:clock}};}
const repeat = 5;
async function main(){
  const settings = {...maiaConfig(),seed:42}, engine = createMaiaEngine(settings);
  const rival=createEngine(0), samples=[];
  try {
    const start=performance.now(); await engine.init(); const startupMs=performance.now()-start;
    for(let round=0;round<repeat;round++)for(const seq of positions){
      const board=new Chess();for(const san of seq)board.move(san);
      const t=performance.now(),uci=await engine.move(state(board));
      samples.push(performance.now()-t); if(!board.moves({verbose:true}).some(m=>m.lan===uci))throw Error('Illegal benchmark move.');
    }
    const sorted=samples.slice().sort((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*.95)-1];
    console.log(JSON.stringify({engine:'Maia-2',kind:settings.kind,threads:settings.threads,elo:settings.skill,opponentElo:settings.opponent,positions:samples.length,selection:settings.selection,seed:settings.seed,startupMs:Math.round(startupMs),medianMs:Math.round((sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2),p95Ms:Math.round(p95),maxMs:Math.round(sorted.at(-1))}));
    await rival.init();const board=new Chess();
    // Local finite 80-ply trial; exercise both sides and the actual adapter with Stockfish as rival.
    while(!board.isGameOver()&&board.history().length<80){
      const uci=board.turn()==='w'?await engine.move(state(board)):await rival.move(state(board),100);
      board.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});
    }
    console.log(JSON.stringify({trial:'Maia white vs Stockfish skill 0 black',plies:board.history().length,result:board.isCheckmate()?(board.turn()==='w'?'black checkmate':'white checkmate'):board.isDraw()?'draw':'ply cap (unfinished)',pgn:board.pgn()}));
  }finally{engine.close();rival.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
