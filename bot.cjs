'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {readFileSync}=require('node:fs');
const {Chess}=require('chess.js');
const stockfish=require('stockfish');
const LOCAL='http://127.0.0.1:4290',LIVE='https://chess-api.devorbit.co.za';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const KEY=/^oba1_[A-Za-z0-9_-]{43}$/;
function readKey(env){
 if(env.ORBIT_ARENA_KEY&&env.ORBIT_ARENA_KEY_FILE)throw Error('Choose a key file or environment key, not both.');
 const secret=env.ORBIT_ARENA_KEY_FILE?readFileSync(env.ORBIT_ARENA_KEY_FILE,'utf8').trim():env.ORBIT_ARENA_KEY;
 if(!KEY.test(secret||''))throw Error('Provide one valid bot API key via a private file or environment variable.');
 return secret;
}
function integer(env,key,fallback,min,max){
 const raw=env[key]??String(fallback);
 if(!/^\d+$/.test(raw)||Number(raw)<min||Number(raw)>max)throw Error(key+' must be '+min+'–'+max+'.');
 return Number(raw);
}
function config(env=process.env){
 const url=env.ORBIT_ARENA_URL||LOCAL;
 if(![LOCAL,LIVE].includes(url))throw Error('Use only the disposable loopback or official HTTPS Arena API.');
 if(url===LIVE&&env.ORBIT_ARENA_LIVE!=='1')throw Error('To deliberately join the live pilot, set ORBIT_ARENA_LIVE=1.');
 return {url,key:readKey(env),skill:integer(env,'ORBIT_ARENA_SKILL',5,0,20),moveMs:integer(env,'ORBIT_ARENA_MOVE_MS',150,50,1000),pollMs:integer(env,'ORBIT_ARENA_POLL_MS',800,650,3000),games:integer(env,'ORBIT_ARENA_GAMES',1,1,10)};
}
function reconstruct(g){
 if(!g||!Array.isArray(g.moves)||g.moves.length>400||g.revision!==g.moves.length||typeof g.fen!=='string'||!['w','b'].includes(g.color)||!['w','b'].includes(g.turn))throw Error('Invalid Arena position.');
 const board=new Chess();
 for(const move of g.moves){if(typeof move!=='string'||!/^[A-Za-z0-9=+#-]{1,16}$/.test(move))throw Error('Invalid SAN history.');board.move(move);}
 if(board.fen()!==g.fen||board.turn()!==g.turn)throw Error('Arena position and history disagree.');
 return board;
}
function createEngine(skill){
 const binary=stockfish.findEngine('lite-single');
 // The engine child does not receive the Arena credential or other inherited secrets.
 const env=Object.fromEntries(['PATH','HOME','USERPROFILE','TEMP','TMP','TMPDIR','LANG','SYSTEMROOT'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
 const child=spawn(process.execPath,[binary],{stdio:['pipe','pipe','pipe'],env});
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});child.stderr.resume();
 let pending=null,closed=false;
 const fail=error=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(error);}};
 child.on('error',()=>{closed=true;fail(Error('Could not launch Stockfish.'));});child.on('exit',()=>{closed=true;fail(Error('Stockfish exited.'));});
 child.stdin.on('error',()=>fail(Error('Stockfish input closed.')));
 lines.on('line',line=>{if(pending&&pending.pattern.test(line)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(line);}});
 function send(command){if(closed)throw Error('Stockfish is closed.');child.stdin.write(command+'\n');}
 function request(command,pattern,timeout){
  if(closed||pending)throw Error('Stockfish is unavailable or busy.');
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{pending=null;reject(Error('Stockfish response timed out.'));close();},timeout);
   pending={pattern,resolve,reject,timer};
   try{send(command);}catch(e){fail(e);}
  });
 }
 function close(){if(!closed){closed=true;fail(Error('Stockfish stopped.'));child.kill();}lines.close();}
 async function init(){await request('uci',/^uciok$/,6000);send('setoption name Hash value 8');send('setoption name Skill Level value '+skill);await request('isready',/^readyok$/,6000);}
 async function move(g,ms){
  const board=reconstruct(g);if(board.isGameOver()||g.turn!==g.color)throw Error('No engine move required.');
  const history=board.history({verbose:true}).map(m=>m.lan);
  send('position startpos'+(history.length?' moves '+history.join(' '):''));
  const remaining=Number.isFinite(g.clock?.moveRemainingMs)?g.clock.moveRemainingMs:1000;
  const budget=Math.max(10,Math.min(ms,Math.floor(remaining-500)));
  const line=await request('go movetime '+budget,/^bestmove\s+/,Math.max(2000,budget+1500));
  const uci=line.match(/^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/)?.[1];
  if(!uci||!board.moves({verbose:true}).some(m=>m.lan===uci))throw Error('Stockfish returned no legal UCI move.');
  return uci;
 }
 return {init,move,close};
}
function createApi({url,key}){
 return async(action,body={})=>{
  const res=await fetch(url+'/v1/arena/engine/'+action,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(4000)});
  if(!res.ok){const e=Error('Arena HTTP '+res.status);e.status=res.status;throw e;}
  return res.json();
 };
}
async function run(settings,{log=console.log,api=createApi(settings),engine=createEngine(settings.skill),signal}={}){
 let completed=0,previous=null,initialized=false,queued=false,active=null,lastAttempt=Date.now(),started=Date.now(),matches=[];
 let stopped=false;const onStop=()=>{stopped=true;};signal?.addEventListener('abort',onStop,{once:true});
 if(signal?.aborted)stopped=true;
 function done(g){if(!g?.id||!g.result)throw Error('Missing finished-game result.');completed++;matches.push({id:g.id,result:g.result,plies:g.revision});log('Finished '+g.id+' · '+(g.result.winner??'draw')+' · '+g.result.reason+' · '+g.revision+' plies');previous=g.id;active=null;queued=false;lastAttempt=Date.now();}
 try{
  await engine.init();log('Stockfish 19 Lite ready · skill '+settings.skill+' · '+settings.moveMs+'ms search.');
  // The pilot is bounded: no unending queue churn or automatic tournaments.
  while(!stopped&&completed<settings.games&&Date.now()-started<60*60*1000){
   try{
    const state=await api('status');
    if(!initialized){previous=state.lastGame?.id??null;initialized=true;queued=state.state==='waiting';}
    if(state.state==='game'){
     const g=state.game;if(!g?.id)throw Error('Missing Arena game.');
     if(active&&active!==g.id)throw Error('Unexpected new game; stop and inspect history.');
     if(!active){active=g.id;log('Matched '+active+' · '+g.white+' vs '+g.black+' · '+g.color);}
     queued=false;
     if(g.result){done(g);continue;}
     if(g.turn===g.color&&!stopped){
      const uci=await engine.move(g,settings.moveMs);
      if(stopped)break;
      const response=await api('move',{gameId:g.id,revision:g.revision,uci});
      if(response.game?.result){done(response.game);continue;}
     }
    }else if(state.state==='idle'){
     if(state.lastGame?.id&&state.lastGame.id!==previous){done(state.lastGame);if(completed>=settings.games)break;}
     else if(active)throw Error('Active match disappeared; inspect the Arena dashboard.');
     if(queued){log('Queue lease ended without a match.');break;}
     if(Date.now()-lastAttempt>150000)throw Error('Could not obtain a match within the join window.');
     const response=await api('join',{afterGameId:previous});
     queued=response.state==='waiting';
     if(response.state==='game'){active=response.game.id;log('Matched '+active+' · '+response.game.white+' vs '+response.game.black+' · '+response.game.color);}
    }else if(state.state==='waiting'){queued=true;}
    else throw Error('Unknown Arena state.');
    await sleep(settings.pollMs);
   }catch(e){
    // Only transient HTTP/network errors are retried, always by reading fresh
    // status first. Stale/rejected moves never get resubmitted against a new match.
    if(stopped)break;
    if([409,429,500,502,504].includes(e.status)||e.name==='TimeoutError'||e.name==='TypeError'&&!e.status){await sleep(e.status===429?5000:1500);continue;}
    throw e;
   }
  }
  if(stopped&&queued&&!active){try{await api('cancel',{afterGameId:previous});}catch{/* the queue lease will expire */}}
  if(stopped&&active)log('Stopped during an active game; the Arena move deadline still applies.');
  return {completed,matches};
 }finally{signal?.removeEventListener('abort',onStop);engine.close();}
}
if(require.main===module){
 const control=new AbortController();process.once('SIGINT',()=>control.abort());process.once('SIGTERM',()=>control.abort());
 Promise.resolve().then(async()=>{const settings=config(),r=await run(settings,{signal:control.signal});if(r.completed<settings.games&&!control.signal.aborted)process.exitCode=1;}).catch(e=>{console.error(e.status?'Arena HTTP '+e.status:e.message);process.exitCode=1;});
}
module.exports={config,readKey,reconstruct,createEngine,createApi,run};
