'use strict';

const {config,run}=require('../bot.cjs');
const {sunfishConfig,createSunfishEngine,PIN}=require('./engine.cjs');

async function runSunfish(settings,{signal,log=console.log,api,engine}={}){
  return run(settings,{
    signal,api,engine:engine||createSunfishEngine(sunfishConfig()),
    // The original shared runner names Stockfish in its first log line.
    // Keep its existing API/validation/reconnection behavior unchanged.
    log:line=>log(line.startsWith('Stockfish 19 Lite ready')
      ? 'Sunfish classic ready · '+PIN.slice(0,8)+' · '+settings.moveMs+'ms search.'
      : line)
  });
}

if(require.main===module){
  const controller=new AbortController();
  process.once('SIGINT',()=>controller.abort());
  process.once('SIGTERM',()=>controller.abort());
  Promise.resolve().then(async()=>{
    const settings=config();
    const result=await runSunfish(settings,{signal:controller.signal});
    if(result.completed<settings.games&&!controller.signal.aborted) process.exitCode=1;
  }).catch(e=>{console.error(e.status?'Arena HTTP '+e.status:e.message);process.exitCode=1;});
}
module.exports={runSunfish};
