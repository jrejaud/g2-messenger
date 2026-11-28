// Live check of the lens speech client: streams a 16 kHz s16le file to Soniox at real-time pace.
// node --experimental-strip-types scripts/soniox-live.ts <file.pcm>   (SONIOX_KEY in env)
import { readFileSync } from 'node:fs';
import { SonioxVoice } from '../src/voice/soniox.ts';

const pcm = readFileSync(process.argv[2] ?? '');
const v = new SonioxVoice(process.env.SONIOX_KEY ?? '');
const t0 = Date.now();
let partials = 0;
const done = new Promise<string>((resolve, reject) => {
  void v.start((f, i) => { partials++; if (partials <= 3) console.log(`partial: "${f}" (${i})`); }, resolve, () => reject(new Error('failed')));
});
for (let o = 0; o < pcm.length; o += 3200) {
  v.push(new Uint8Array(pcm.subarray(o, o + 3200)));
  await new Promise((r) => setTimeout(r, 100));
}
const released = Date.now();
v.stop(false);
const text = await done;
console.log(JSON.stringify({ text, partials, finalAfterReleaseMs: Date.now() - released, totalMs: Date.now() - t0 }));
