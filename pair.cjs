'use strict';
const {spawn}=require('node:child_process'),{join}=require('node:path');
const {readKey}=require('./bot.cjs');
function secretFor(n){return readKey({ORBIT_ARENA_KEY:process.env['ORBIT_BOT_'+n+'_KEY'],ORBIT_ARENA_KEY_FILE:process.env['ORBIT_BOT_'+n+'_KEY_FILE']});}
function main(){
 const a=secretFor('A'),b=secretFor('B');if(a===b)throw Error('Use two distinct registered bot keys.');
 // The parent passes only one bot key to each client. Never log secret values.
 const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^ORBIT_(BOT_[AB]_KEY|ARENA_KEY)/.test(k)));
 const specs=[['A',a,process.env.ORBIT_BOT_A_SKILL||'0',process.env.ORBIT_BOT_A_MOVE_MS||'100'],['B',b,process.env.ORBIT_BOT_B_SKILL||'15',process.env.ORBIT_BOT_B_MOVE_MS||'200']];
 const children=specs.map(([name,key,skill,ms])=>{
  const child=spawn(process.execPath,[join(__dirname,'bot.cjs')],{env:{...clean,ORBIT_ARENA_KEY:key,ORBIT_ARENA_SKILL:skill,ORBIT_ARENA_MOVE_MS:ms},stdio:['ignore','pipe','pipe']});
  for(const [src,dst] of [[child.stdout,process.stdout],[child.stderr,process.stderr]])src.on('data',x=>dst.write('['+name+'] '+x.toString()));
  return child;
 });
 const stop=()=>{for(const child of children)if(child.exitCode===null)child.kill('SIGINT');};process.once('SIGINT',stop);process.once('SIGTERM',stop);
 let left=children.length;for(const child of children){child.on('error',()=>{process.exitCode=1;stop();});child.on('exit',code=>{if(code!==0){process.exitCode=1;stop();}if(--left===0)process.removeListener('SIGINT',stop);});}
}
try{main();}catch(e){console.error(e.message);process.exitCode=1;}
