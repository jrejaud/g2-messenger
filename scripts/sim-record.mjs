#!/usr/bin/env node
// Record the simulator's lens framebuffer while driving gestures, then encode an mp4 with the real
// frame timing. Needs the simulator's automation port reachable at --port (ssh -L from the simulator host).
//
//   node scripts/sim-record.mjs --out clip.mp4 --steps "wait:800 down*4 wait:600 down wait:800 click wait:1500 up*6"
//
// Steps: up|down|click|double_click|long_press|long_press_release|context_menu, optional *N repeat,
// wait:<ms>, gap:<ms> (pause between repeated gestures, default 450), js:<expr> is not supported.
// --skip N / --lead <ms>: drop boot frames, cap the first frame's hold (see the encode step).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []),
);
const port = Number(args.port ?? 9898);
const out = args.out ?? 'clip.mp4';
const steps = (args.steps ?? '').split(/\s+/).filter(Boolean);
const scale = Number(args.scale ?? 2);
const base = `http://127.0.0.1:${port}`;
const dir = `${out}.frames`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = [];
let recording = true;

async function grab() {
  let n = 0;
  let lastLen = -1;
  while (recording) {
    const t = Date.now();
    try {
      const r = await fetch(`${base}/api/screenshot/glasses`);
      const buf = Buffer.from(await r.arrayBuffer());
      // Skip byte-identical consecutive frames by length+hash-lite; keep timing on the previous frame.
      const sig = buf.length;
      if (sig !== lastLen || n === 0 || frames.length === 0 || Buffer.compare(buf, frames[frames.length - 1].buf) !== 0) {
        const file = join(dir, `f${String(n).padStart(5, '0')}.png`);
        writeFileSync(file, buf);
        frames.push({ file, t, buf });
        n++;
        lastLen = sig;
      }
    } catch {
      /* simulator busy; try again */
    }
    const dt = Date.now() - t;
    if (dt < 30) await sleep(30 - dt);
  }
}

async function input(action) {
  const r = await fetch(`${base}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  if (!r.ok) throw new Error(`input ${action} → HTTP ${r.status}`);
}

const ping = await fetch(`${base}/api/ping`).then((r) => r.text()).catch((e) => String(e));
if (!/pong/i.test(ping)) {
  console.error(`simulator not reachable on ${base}: ${ping}`);
  process.exit(3);
}

const grabbing = grab();
const t0 = Date.now();
const log = [];
for (const step of steps) {
  const [name, arg] = step.split(':');
  if (name === 'wait') {
    await sleep(Number(arg));
    continue;
  }
  const [action, times] = name.split('*');
  const n = Number(times ?? 1);
  const gap = Number(args.gap ?? 450);
  for (let i = 0; i < n; i++) {
    log.push(`${Date.now() - t0}ms ${action}`);
    await input(action);
    if (i < n - 1) await sleep(gap);
  }
}
await sleep(Number(args.tail ?? 800));
recording = false;
await grabbing;

if (frames.length < 2) {
  console.error(`only ${frames.length} distinct frames captured`);
  process.exit(1);
}
// ffconcat with each frame held until the next one arrived. --skip N drops the first N distinct frames (boot
// screens); --lead <ms> caps how long the first kept frame is held (trims a dark wait before the first change).
const skip = Number(args.skip ?? 0);
const lead = args.lead != null ? Number(args.lead) : Infinity;
const lines = ['ffconcat version 1.0'];
frames.forEach((f, i) => {
  if (i < skip) return;
  const next = frames[i + 1]?.t ?? f.t + 500;
  const dur = i === skip ? Math.min(next - f.t, lead) : next - f.t;
  lines.push(`file '${f.file.split('/').pop()}'`, `duration ${(dur / 1000).toFixed(3)}`);
});
lines.push(`file '${frames[frames.length - 1].file.split('/').pop()}'`);
writeFileSync(join(dir, 'list.ffconcat'), lines.join('\n'));
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.ffconcat'),
  // Lit pixels are alpha over pure green; composite on black so the lens reads like glass.
  '-filter_complex', `color=black:s=576x288[bg];[bg][0:v]overlay=shortest=1,scale=${576 * scale}:${288 * scale}:flags=neighbor,fps=50`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
]);
console.log(JSON.stringify({ out, frames: frames.length, seconds: ((frames[frames.length - 1].t - frames[0].t) / 1000).toFixed(1), log }));
