'use strict';

const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {existsSync,statSync}=require('node:fs');
const {resolve,join}=require('node:path');
const {performance}=require('node:perf_hooks');
const {reconstruct}=require('../bot.cjs');

const PIN='e396948acbd80cdcbad3dccfb07e878fba9df8f4';
const SAFE_ENV=['PATH','HOME','USERPROFILE','TEMP','TMP','TMPDIR','LANG','SYSTEMROOT'];
const UCI=/^[a-h][1-8][a-h][1-8][qrbn]?$/;

function sunfishConfig(env=process.env){
  if(!env.ORBIT_SUNFISH_DIR) throw Error('Set ORBIT_SUNFISH_DIR to the pinned external Sunfish checkout (see sunfish/README.md).');
  const dir=resolve(env.ORBIT_SUNFISH_DIR);
  const script=join(dir,'sunfish.py');
  const driver=join(dir,'sunfish_ui','uci.py');
  if(![script,driver].every(file=>existsSync(file)&&statSync(file).isFile())){
    throw Error('Sunfish requires both sunfish.py and sunfish_ui/uci.py from the external checkout.');
  }
  return {dir,script,python:env.ORBIT_SUNFISH_PYTHON||'python3'};
}

// The engine is a separately installed, unmodified GPLv3 UCI process; no
// Sunfish code is imported into the Arena client or distributed here.
function createSunfishEngine(options=sunfishConfig()){
  const env=Object.fromEntries(SAFE_ENV.filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
  const child=spawn(options.python,['-E','-s','-B','-u',options.script],{
    cwd:options.dir,stdio:['pipe','pipe','pipe'],env,windowsHide:true
  });
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  child.stderr.resume(); // Never leak raw engine stderr or private paths.
  let pending=null,closed=false,ready=false,nameSeen=false,hashSeen=false,lastGame=null,lastRevision=-1;
  function fail(error){
    if(pending){
      const p=pending;pending=null;clearTimeout(p.timer);p.reject(error);
    }
  }
  function close(){
    if(!closed){
      closed=true;fail(Error('Sunfish stopped.'));
      if(child.exitCode===null&&child.signalCode===null){
        child.kill('SIGTERM');
        const timer=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null) child.kill('SIGKILL');},500);
        timer.unref();
        child.once('exit',()=>clearTimeout(timer));
      }
    }
    lines.close();
  }
  child.on('error',()=>{fail(Error('Could not launch Sunfish. Check Python and the pinned checkout.'));close();});
  child.on('exit',()=>{fail(Error('Sunfish exited.'));close();});
  child.stdin.on('error',()=>{fail(Error('Sunfish input closed.'));close();});
  lines.on('line',line=>{
    if(/^id name sunfish(?:\s|$)/i.test(line)) nameSeen=true;
    if(/^option name Hash type spin(?:\s|$)/.test(line)) hashSeen=true;
    if(pending&&pending.pattern.test(line)){
      const p=pending;pending=null;clearTimeout(p.timer);p.resolve(line);
    }
  });
  function send(command){
    if(closed) throw Error('Sunfish is closed.');
    child.stdin.write(command+'\n');
  }
  function request(command,pattern,timeout){
    if(closed||pending) throw Error('Sunfish is unavailable or busy.');
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{fail(Error('Sunfish response timed out.'));close();},timeout);
      pending={pattern,resolve,reject,timer};
      try{send(command);}catch(e){fail(e);close();}
    });
  }
  async function init(){
    if(ready) throw Error('Sunfish is already initialized.');
    try{
      await request('uci',/^uciok$/,6000);
      if(!nameSeen||!hashSeen) throw Error('Expected classic Sunfish with its full UCI driver.');
      // The actual engine exposes this option; avoid its large default tables.
      send('setoption name Hash value 8');
      send('setoption name Ponder value false');
      await request('isready',/^readyok$/,6000);
      ready=true;
    }catch(e){close();throw e;}
  }
  async function move(g,ms){
    if(!ready||closed||pending) throw Error('Sunfish is unavailable or busy.');
    const board=reconstruct(g);
    if(board.isGameOver()||g.turn!==g.color) throw Error('No engine move required.');
    if(!Number.isInteger(ms)||ms<50||ms>1000) throw Error('Sunfish search time must be 50–1000 ms.');
    const start=performance.now();
    const remaining=Number.isFinite(g.clock?.moveRemainingMs)?Math.floor(g.clock.moveRemainingMs):1000;
    const left=()=>Math.floor(remaining-(performance.now()-start));
    if(remaining<350) throw Error('Insufficient Arena move time for a safe search.');
    try{
      if(lastGame!==g.id||lastRevision>g.revision){
        send('ucinewgame');
        await request('isready',/^readyok$/,Math.min(1500,remaining-200));
      }
      lastGame=g.id;lastRevision=g.revision;
      const history=board.history({verbose:true}).map(m=>m.lan);
      send('position startpos'+(history.length?' moves '+history.join(' '):''));
      if(left()<350) throw Error('Insufficient Arena move time after engine initialization.');
      const budget=Math.max(10,Math.min(ms,left()-300));
      const line=await request('go movetime '+budget,/^bestmove\s+/,Math.min(left()-200,budget+1000));
      const uci=line.split(/\s+/)[1];
      if(!UCI.test(uci||'')||!board.moves({verbose:true}).some(m=>m.lan===uci)){
        throw Error('Sunfish returned no legal UCI move.');
      }
      return uci;
    }catch(e){close();throw e;}
  }
  return {init,move,close};
}

module.exports={PIN,sunfishConfig,createSunfishEngine};
