'use strict';
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { join, resolve } = require('node:path');
const { reconstruct } = require('../bot.cjs');

function integer(env, key, fallback, min, max) {
  const raw = env[key] ?? String(fallback);
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw Error(`${key} must be ${min}–${max}.`);
  }
  return Number(raw);
}

function maiaConfig(env = process.env) {
  const kind = env.ORBIT_MAIA_MODEL || 'blitz';
  if (!['blitz', 'rapid'].includes(kind)) throw Error('ORBIT_MAIA_MODEL must be blitz or rapid.');
  const selection = env.ORBIT_MAIA_SELECTION || 'sample';
  if (!['sample', 'top'].includes(selection)) throw Error('ORBIT_MAIA_SELECTION must be sample or top.');
  return {
    kind, selection, skill: integer(env, 'ORBIT_MAIA_ELO', 1400, 600, 2600),
    opponent: integer(env, 'ORBIT_MAIA_OPPONENT_ELO', 1400, 600, 2600),
    threads: integer(env, 'ORBIT_MAIA_THREADS', 2, 1, 4),
    timeout: integer(env, 'ORBIT_MAIA_TIMEOUT_MS', 3000, 100, 10000),
    python: env.ORBIT_MAIA_PYTHON || join(__dirname, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
    modelDir: resolve(env.ORBIT_MAIA_MODEL_DIR || join(__dirname, 'models')),
  };
}

function createMaiaEngine(settings, {
  executable = settings.python,
  args = [join(__dirname, 'worker.py'), '--model', settings.kind, '--threads', String(settings.threads), '--model-dir', settings.modelDir, '--selection', settings.selection || 'sample', ...(settings.seed === undefined ? [] : ['--seed', String(settings.seed)])],
} = {}) {
  // Positive allowlist: no Arena keys, tokens, GitHub credentials or inherited Python path.
  const env = Object.fromEntries(['PATH', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'SYSTEMROOT'].filter(k=>process.env[k] !== undefined).map(k=>[k,process.env[k]]));
  env.PYTHONUNBUFFERED = '1';
  const child = spawn(executable, args, {stdio:['pipe','pipe','pipe'], env});
  const lines = createInterface({input:child.stdout,crlfDelay:Infinity});
  child.stderr.resume();
  let pending = null, closed = false, ready = false, serial = 0;
  function settle(error, value) {
    if (!pending) return;
    const request = pending;
    pending = null;
    clearTimeout(request.timer);
    if (error) request.reject(error);
    else request.resolve(value);
  }
  function close() {
    if (closed) return;
    closed = true;
    settle(Error('Maia-2 worker stopped.'));
    lines.close();
    child.kill();
  }
  function fail(message) { settle(Error(message)); close(); }
  child.on('error', () => fail('Could not launch Maia-2. Check Python and run the offline preparation.'));
  child.on('exit', () => fail('Maia-2 worker exited. Run offline preparation/benchmark for diagnostics.'));
  child.stdin.on('error', () => fail('Maia-2 worker input closed.'));
  lines.on('line', line => {
    let message;
    try { if (line.length > 4096) throw Error(); message = JSON.parse(line); }
    catch { fail('Malformed Maia-2 worker response.'); return; }
    if (!ready && message?.ready === true) {
      ready = true;
      settle(null);
    } else if (ready && pending && Number.isInteger(message?.id) && message.id === pending.id && typeof message.uci === 'string') {
      settle(null, message.uci);
    } else fail('Unexpected Maia-2 worker response.');
  });
  function wait(id, timeout, payload) {
    if (closed || pending) return Promise.reject(Error('Maia-2 worker unavailable or busy.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('Maia-2 worker response timed out.'), timeout);
      pending = {id,timer,resolve,reject};
      if (payload) {
        try { child.stdin.write(JSON.stringify(payload)+'\n'); }
        catch { fail('Maia-2 worker input closed.'); }
      }
    });
  }
  async function init() {
    if (closed) throw Error('Maia-2 worker unavailable.');
    if (!ready) await wait(null, 60000);
  }
  async function move(g) {
    const board = reconstruct(g);
    if (board.isGameOver() || g.turn !== g.color) throw Error('No engine move required.');
    if (!ready) throw Error('Maia-2 worker not initialized.');
    // Leave room for status response transit, local validation and move POST.
    const budget = Math.min(settings.timeout, Number.isFinite(g.clock?.moveRemainingMs) ? Math.floor(g.clock.moveRemainingMs)-1500 : settings.timeout);
    if (budget < 50) throw Error('Insufficient Arena clock time for safe Maia-2 inference.');
    const id = ++serial;
    const uci = await wait(id, budget, {id, fen:board.fen(), skill:settings.skill, opponent:settings.opponent});
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || !board.moves({verbose:true}).some(m=>m.lan===uci)) {
      close(); throw Error('Maia-2 returned no legal UCI move.');
    }
    return uci;
  }
  return {init,move,close};
}
module.exports = {maiaConfig,createMaiaEngine};
