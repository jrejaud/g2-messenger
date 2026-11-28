#!/usr/bin/env node
// Record a demo clip of the lens end to end: start the app in demo mode (staged chats only), run the Even
// simulator on a Mac you can ssh to (SIM_HOST), drive it with sim-record.mjs, then clean up. Optional
// SIM_LOCK_START / SIM_LOCK_STOP: commands run around the recording (e.g. a screen lock on a shared Mac).
// SIM_HOST=local runs the simulator here (under xvfb-run on a headless Linux box). SIM_* are read from the
// environment or .env.local. --settle <ms> waits before recording (default 4000), --tail <ms> after.
//
//   node scripts/sim-demo.mjs --out docs/media/x.mp4 --query "standby&banner=2500" --steps "wait:6000 double_click wait:1500 click wait:2500"
//
// --query  extra URL switches for demo mode (standby, banner=<ms>; see src/main.ts)
// --steps  passed to sim-record.mjs (up|down|click|double_click|long_press … wait:<ms> gap:<ms>)
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []),
);
const env = { ...process.env };
try {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = /^(?:export\s+)?(SIM_[A-Z_]+)=["']?([^"'\n]*)/.exec(line);
    if (m && !env[m[1]]) env[m[1]] = m[2];
  }
} catch { /* no .env.local */ }
const BOX = env.SIM_HOST;
if (!BOX) { console.error('sim-demo: set SIM_HOST (an ssh host with evenhub-simulator installed)'); process.exit(2); }
const lockCmd = (k) => (env[k] ? ['sh', ['-c', env[k]]] : null);
const out = resolve(args.out ?? 'clip.mp4');
const steps = args.steps ?? 'wait:3000';
const query = args.query ? `&${args.query}` : '';
const DEV = 40000 + Math.floor(Math.random() * 9000);
const AUTO = DEV + 1;
const SIMLOG = `/tmp/sim-demo-${DEV}.log`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async (url, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
    try { if ((await fetch(url)).ok) return true; } catch { /* not yet */ }
  }
  return false;
};

// SIM_HOST=local: run the simulator on this machine (headless Linux: under xvfb-run).
const LOCAL = BOX === 'local';
const SIM_BIN = resolve('node_modules/@evenrealities/evenhub-simulator/bin/index.js');
const kids = [];
let lock = false;
let sim = false;
let localLog = '';
async function cleanup(code) {
  if (sim && !LOCAL) spawnSync('ssh', [BOX, `pkill -f 'evenhub-simulator .*:${DEV}/' ; true`], { timeout: 20000 });
  if (lock && lockCmd('SIM_LOCK_STOP')) spawnSync(...lockCmd('SIM_LOCK_STOP'), { timeout: 30000 });
  // Each child leads its own process group: killing npx alone left the vite it started running.
  for (const k of kids) { try { process.kill(-k.pid, 'SIGTERM'); } catch { /* already gone */ } }
  process.exit(code);
}
const die = (msg) => { console.error(`sim-demo: ${msg}`); return cleanup(1); };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => cleanup(130));

// 1. the app's dev server, loopback only
const vite = spawn(resolve('node_modules/.bin/vite'), ['--host', '127.0.0.1', '--port', String(DEV), '--strictPort'], { stdio: 'ignore', detached: true });
kids.push(vite);
if (!(await up(`http://127.0.0.1:${DEV}/`, 30000))) await die('dev server never answered');

// 2. remote only: one tunnel, the sim host reaches the dev server, we reach the simulator's automation API
if (!LOCAL) {
  const tun = spawn('ssh', ['-N', '-o', 'ExitOnForwardFailure=yes', '-R', `${DEV}:127.0.0.1:${DEV}`, '-L', `${AUTO}:127.0.0.1:${AUTO}`, BOX], { stdio: 'ignore', detached: true });
  kids.push(tun);
  await sleep(2500);
  if (tun.exitCode != null) await die('ssh tunnel to the simulator host failed');
}

// 3. the optional lock, then the simulator
const lk = lockCmd('SIM_LOCK_START') ? spawnSync(...lockCmd('SIM_LOCK_START'), { encoding: 'utf8', timeout: 60000 }) : { status: 0 };
if (lk.status !== 0) await die(`SIM_LOCK_START failed: ${(lk.stderr || lk.stdout).trim().slice(0, 200)}`);
lock = true;
const url = `http://127.0.0.1:${DEV}/?demo${query}`;
if (LOCAL) {
  const headless = process.platform === 'linux' && !process.env.DISPLAY;
  const simArgs = [SIM_BIN, url, '--automation-port', String(AUTO)];
  const [cmd, argv] = headless ? ['xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'node', ...simArgs]] : ['node', simArgs];
  const s = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const keep = (d) => (localLog = (localLog + d).slice(-4000));
  s.stdout.on('data', keep);
  s.stderr.on('data', keep);
  kids.push(s);
} else {
  const st = spawnSync('ssh', [BOX, `export PATH=$HOME/.local/bin:/opt/homebrew/bin:$PATH; (nohup evenhub-simulator '${url}' --automation-port ${AUTO} > ${SIMLOG} 2>&1 &); echo started`], { encoding: 'utf8', timeout: 30000 });
  if (st.status !== 0) await die(`simulator did not start: ${(st.stderr || st.stdout).trim()}`);
}
sim = true;
if (!(await up(`http://127.0.0.1:${AUTO}/api/ping`, 45000))) await die(`simulator automation API never answered${LOCAL ? `\n${localLog}` : ''}`);
// The app needs a few seconds to draw its first page; say so (with the simulator's log) instead of recording black.
await sleep(Number(args.settle ?? 4000));
const simLog = () => (LOCAL ? localLog.split('\n').slice(-15).join('\n') : spawnSync('ssh', [BOX, `tail -15 ${SIMLOG}`], { encoding: 'utf8', timeout: 15000 }).stdout);
if (/no active event container/.test(simLog()) || args.debug) console.error(`sim-demo: simulator log:\n${simLog()}`);

// 4. record
const rec = spawnSync('node', [resolve('scripts/sim-record.mjs'), '--port', String(AUTO), '--out', out, '--steps', steps, ...['tail', 'skip', 'lead'].flatMap((k) => (args[k] != null ? [`--${k}`, args[k]] : []))], { stdio: 'inherit' });
await cleanup(rec.status ?? 1);
