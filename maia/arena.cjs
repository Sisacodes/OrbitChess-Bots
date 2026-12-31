'use strict';
const { config, run } = require('../bot.cjs');
const { maiaConfig, createMaiaEngine } = require('./adapter.cjs');

async function main() {
  const settings = config(); // loopback by default; live requires explicit opt-in + scoped key
  const maia = maiaConfig();
  const control = new AbortController();
  process.once('SIGINT',()=>control.abort()); process.once('SIGTERM',()=>control.abort());
  const engine = createMaiaEngine(maia);
  const log = line => console.log(line.startsWith('Stockfish 19 Lite ready') ? `Maia-2 ${maia.kind} ready · CPU · self ${maia.skill}, opponent ${maia.opponent} conditioning · ${maia.selection}` : line);
  const result = await run(settings,{engine,log,signal:control.signal});
  if (result.completed<settings.games && !control.signal.aborted) process.exitCode=1;
}
if (require.main===module) main().catch(e=>{console.error(e.status?'Arena HTTP '+e.status:e.message);process.exitCode=1;});
