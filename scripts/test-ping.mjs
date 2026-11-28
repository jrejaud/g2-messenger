#!/usr/bin/env node
// Send a test Telegram message TO yourself from a bot you own, so Messenger's Standby banner can be tested on
// real glasses. Needs TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_CHAT_ID (your user id; message the bot
// once first), in the environment or .env.local.
//
//   node scripts/test-ping.mjs ["text"]
//   node scripts/test-ping.mjs --count 3 --gap 12 "text"   # several, N seconds apart (banner stacking / fade)
import { readFileSync } from 'node:fs';

const env = { ...process.env };
try {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = /^(?:export\s+)?(TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID)=["']?([^"'\n]*)/.exec(line);
    if (m && !env[m[1]]) env[m[1]] = m[2];
  }
} catch {
  /* env vars may already be set */
}
const token = env.TELEGRAM_BOT_TOKEN;
const chat = env.TELEGRAM_CHAT_ID;
if (!token || !chat) {
  console.error('test-ping: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (env or .env.local)');
  process.exit(2);
}
const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(n);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return Number(v);
};
const count = flag('--count', 1);
const gap = flag('--gap', 10);
const text = args.join(' ') || 'Messenger test message';
for (let i = 0; i < count; i++) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: count > 1 ? `${text} (${i + 1}/${count})` : text }),
  });
  const j = await r.json();
  if (!j.ok) {
    console.error(`test-ping: Telegram refused: ${j.description}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ sent: j.result.message_id, at: new Date().toISOString() }));
  if (i < count - 1) await new Promise((res) => setTimeout(res, gap * 1000));
}
