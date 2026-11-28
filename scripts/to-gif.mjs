#!/usr/bin/env node
// Lens clip (mp4 from sim-demo.mjs) -> small crisp README GIF: few colours (green on black), no dithering.
//
//   node scripts/to-gif.mjs <in.mp4> <out.gif> [--from <s>] [--to <s>] [--fps 20]
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';

const [input, output, ...rest] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: to-gif.mjs <in.mp4> <out.gif> [--from <s>] [--to <s>] [--fps 20]');
  process.exit(2);
}
const opt = (k) => {
  const i = rest.indexOf(`--${k}`);
  return i < 0 ? undefined : rest[i + 1];
};
const from = opt('from');
const to = opt('to');
const fps = opt('fps') ?? '20';
execFileSync('ffmpeg', [
  '-v', 'error', '-y',
  ...(from ? ['-ss', from] : []), ...(to ? ['-to', to] : []), '-i', input,
  '-vf', `fps=${fps},split[a][b];[a]palettegen=max_colors=24:stats_mode=full:reserve_transparent=0[p];[b][p]paletteuse=dither=none`,
  '-loop', '0', output,
]);
console.log(JSON.stringify({ out: output, mb: +(statSync(output).size / 1e6).toFixed(2) }));
