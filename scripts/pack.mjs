#!/usr/bin/env node
// Pack messenger.ehpk. The Even app only lets the WebView reach whitelisted hosts, so your Beeper relay's
// address has to be in app.json at pack time: set MESSENGER_RELAY_URL (env or .env.local), e.g.
//
//   MESSENGER_RELAY_URL=wss://my-computer.my-tailnet.ts.net npm run pack
//
// Without it the placeholder (wss://relay.example.com) stays, which is fine for Telegram-only use.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const env = { ...process.env };
try {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = /^(?:export\s+)?([A-Z0-9_]+)=["']?([^"'\n]*)/.exec(line);
    if (m && !env[m[1]]) env[m[1]] = m[2];
  }
} catch {
  /* no .env.local */
}
const PLACEHOLDER = 'wss://relay.example.com';
const relay = env.MESSENGER_RELAY_URL?.trim();
if (relay && !/^wss:\/\/[^/\s]+\/?$/.test(relay)) {
  console.error(`pack: MESSENGER_RELAY_URL must look like wss://host (got ${relay})`);
  process.exit(2);
}
const app = readFileSync('app.json', 'utf8');
mkdirSync('.tmp-pack', { recursive: true });
writeFileSync('.tmp-pack/app.json', relay ? app.replace(PLACEHOLDER, relay.replace(/\/$/, '')) : app);
console.log(`pack: relay whitelist = ${relay || `${PLACEHOLDER} (placeholder)`}`);
execFileSync('npx', ['evenhub', 'pack', '.tmp-pack/app.json', 'dist', '-o', 'messenger.ehpk', '--sdk-ver', '0.0.14'], { stdio: 'inherit' });
