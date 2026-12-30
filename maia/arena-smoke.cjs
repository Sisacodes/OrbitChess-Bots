'use strict';

// Optional integration check against an already installed local OrbitChess
// backend checkout. Only in-memory synthetic owners and 127.0.0.1 are used.
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {Chess}=require('chess.js');
const {maiaConfig}=require('./adapter.cjs');

async function main(){
  if(!process.env.ORBITCHESS_CHECKOUT) throw Error('Set ORBITCHESS_CHECKOUT to a local OrbitChess checkout with its backend dependencies installed.');
  const source=resolve(process.env.ORBITCHESS_CHECKOUT);
  maiaConfig();
  const {openAccounts}=require(join(source,'deploy/public/accounts.cjs'));
  const {makeServer}=require(join(source,'deploy/public/server.cjs'));
  const codes=new Map();
  const accounts=openAccounts(':memory:',{
    botArenaEnabled:true,sendVerificationMail:async(email,code)=>codes.set(email,code)
  });
  let server,timer;
  const children=[];
  const stop=()=>{for(const child of children) if(child.exitCode===null&&child.signalCode===null) child.kill('SIGINT');};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    async function createOwner(handle){
      const email=handle+'@example.invalid';
      const p=await accounts.register({handle,email,password:'local-synthetic-password-123'});
      return accounts.authenticate(accounts.verify(accounts.authenticatePending(p.pendingToken),{code:codes.get(email)}).token);
    }
    const ownerA=await createOwner('local_stockfish_owner');
    const ownerB=await createOwner('local_maia_owner');
    const a=accounts.botArena.manage(ownerA,'register',{name:'StockfishLite'});
    const b=accounts.botArena.manage(ownerB,'register',{name:'OrbitMaia'});
    server=makeServer({origin:'http://127.0.0.1:4300',accounts});
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(4290,'127.0.0.1',resolve);
    });
    // Credentials and endpoints from the user's environment are deliberately
    // excluded; each child receives just its synthetic credential.
    const safe=Object.fromEntries(['PATH','HOME','USERPROFILE','TEMP','TMP','TMPDIR','LANG','SYSTEMROOT',
      'ORBIT_MAIA_PYTHON','ORBIT_MAIA_MODEL_DIR','ORBIT_MAIA_MODEL','ORBIT_MAIA_ELO','ORBIT_MAIA_OPPONENT_ELO','ORBIT_MAIA_THREADS','ORBIT_MAIA_TIMEOUT_MS','ORBIT_MAIA_SELECTION'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
    function launch(file,key,name){
      const p=spawn(process.execPath,[file],{stdio:['ignore','pipe','pipe'],env:{
        ...safe,ORBIT_ARENA_URL:'http://127.0.0.1:4290',
        ORBIT_ARENA_KEY:key,ORBIT_ARENA_GAMES:'1',ORBIT_ARENA_SKILL:'0',
        ORBIT_ARENA_MOVE_MS:'100',ORBIT_ARENA_POLL_MS:'650'
      }});
      children.push(p);
      for(const [from,to] of [[p.stdout,process.stdout],[p.stderr,process.stderr]]){
        from.on('data',chunk=>to.write('['+name+'] '+chunk.toString()));
      }
      return once(p,'exit').then(([code])=>{if(code!==0){stop();throw Error(name+' exited without completing the smoke test.');}});
    }
    timer=setTimeout(stop,240000);
    await Promise.all([
      launch(join(__dirname,'..','bot.cjs'),a.key,'Stockfish'),
      launch(join(__dirname,'arena.cjs'),b.key,'Maia-2')
    ]);
    const historyA=accounts.botArena.manage(ownerA,'history',{botId:a.id}).games;
    const historyB=accounts.botArena.manage(ownerB,'history',{botId:b.id}).games;
    assert.equal(historyA.length,1);assert.equal(historyB.length,1);
    const game=historyA[0];
    assert.equal(game.id,historyB[0].id);
    assert.ok(game.plies>=8);
    assert.ok(!['timeout','revoked'].includes(game.result.reason));
    const pgn=accounts.botArena.manage(ownerA,'pgn',{botId:a.id,gameId:game.id}).pgn;
    const board=new Chess();board.loadPgn(pgn);
    assert.equal(board.history().length,game.plies);
    assert.equal(accounts.history(ownerA).games.length,0);
    assert.equal(accounts.history(ownerB).games.length,0);
    console.log('PASS: one complete local Arena match, '+game.plies+' legal plies, '+(game.result.winner??'draw')+' · '+game.result.reason+'; separate human histories stayed empty.');
    console.log('White: '+game.white+'; Black: '+game.black);
    console.log(pgn);
  }finally{
    clearTimeout(timer);stop();
    await Promise.allSettled(children.filter(p=>p.pid&&p.exitCode===null&&p.signalCode===null).map(p=>once(p,'exit')));
    if(server?.listening) await new Promise(resolve=>server.close(resolve));
    accounts.close();
    process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
