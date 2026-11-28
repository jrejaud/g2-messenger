// Read-only check of BeeperSource against the deployed relay (prints network/kind/unread only).
// RELAY_URL=wss://... RELAY_TOKEN=... node --experimental-transform-types scripts/beeper-live.ts
import { BeeperSource } from '../src/sources/beeper.ts';
const s = new BeeperSource({ url: process.env.RELAY_URL ?? '', token: process.env.RELAY_TOKEN ?? '' });
const t0 = Date.now();
await s.start();
const chats = await s.chats(5);
console.log(JSON.stringify({ ms: Date.now() - t0, chats: chats.map((c) => ({ network: c.network, kind: c.kind, unread: c.unread })) }));
await s.stop();
process.exit(0);
