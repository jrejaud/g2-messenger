// Read-only live check: starts the relay against a real Beeper Desktop and prints the first chats as
// mapped objects, reduced to network + kind + unread (no names, no message text). Never sends, reacts or marks read.
// Usage: BEEPER_URL=... BEEPER_TOKEN=... node --experimental-strip-types scripts/live-check.ts
import WebSocket from 'ws';
import { BeeperApi } from '../src/beeper.ts';
import { startRelay } from '../src/server.ts';
import type { Chat, Message } from '../../src/core/types.ts';

const api = new BeeperApi(process.env.BEEPER_URL ?? 'http://127.0.0.1:23373', process.env.BEEPER_TOKEN ?? '');
// Hand the relay only read ops, so this script cannot write even by mistake.
const readOnly = {
  ping: () => api.ping(),
  chats: api.chats.bind(api),
  messages: api.messages.bind(api),
  media: api.media.bind(api),
  watch: api.watch.bind(api),
  send: async (): Promise<Message> => { throw new Error('read-only'); },
  react: async () => { throw new Error('read-only'); },
  markRead: async () => { throw new Error('read-only'); },
};
const relay = await startRelay({ token: 'live-check', backend: readOnly });
const ws = new WebSocket(`ws://127.0.0.1:${relay.port}`);
await new Promise((r) => ws.once('open', r));
let seq = 0;
const pending = new Map<number, (f: { ok: boolean; data?: unknown; error?: string }) => void>();
ws.on('message', (raw) => {
  const f = JSON.parse(raw.toString());
  if (typeof f.id === 'number') pending.get(f.id)?.(f);
});
const call = <T>(op: string, args: object = {}) => new Promise<T>((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (f) => (f.ok ? resolve(f.data as T) : reject(new Error(f.error))));
  ws.send(JSON.stringify({ id, op, ...args }));
});
ws.send(JSON.stringify({ t: 'auth', token: 'live-check' }));
await new Promise((r) => setTimeout(r, 300));

console.log('health:', await (await fetch(`http://127.0.0.1:${relay.port}/health`)).text());
const chats = await call<Chat[]>('chats', { limit: 5 });
console.log(`chats: ${chats.length}`);
for (const c of chats) console.log(JSON.stringify({ network: c.network, kind: c.kind, unread: c.unread }));
if (chats[0]) {
  const msgs = await call<Message[]>('messages', { chatId: chats[0].id, limit: 5 });
  const sorted = msgs.every((m, i) => i === 0 || m.at >= msgs[i - 1]!.at);
  console.log(`messages in first chat: ${msgs.length}, oldest-first: ${sorted}, kinds: ${msgs.map((m) => m.kind).join(',')}`);
  const photo = msgs.find((m) => m.kind === 'photo');
  if (photo) {
    const media = await call<{ contentType: string; base64: string } | null>('media', { chatId: photo.chatId, messageId: photo.id });
    console.log('media:', media ? `${media.contentType}, ${Math.round(media.base64.length * 0.75)} bytes` : 'null');
  }
}
ws.close();
await relay.close();
