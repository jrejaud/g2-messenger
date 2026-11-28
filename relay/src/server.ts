// Messenger relay: a WebSocket front for Beeper Desktop's local API.
// Wire protocol (JSON text frames):
//   client -> relay  first frame   {t:'auth', token}
//   relay  -> client               {t:'ready', online} | {t:'error', error:'unauthorized'} then close(4401)
//   client -> relay  request       {id, op:'chats'|'messages'|'send'|'react'|'markRead'|'media', ...args}
//   relay  -> client response      {id, ok:true, data} | {id, ok:false, error}
//   relay  -> client push          {t:'message', message, chat} | {t:'status', online}
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { BeeperApi } from './beeper.ts';

export interface Backend {
  ping(): Promise<boolean>;
  chats: BeeperApi['chats'];
  messages: BeeperApi['messages'];
  send: BeeperApi['send'];
  react: BeeperApi['react'];
  markRead: BeeperApi['markRead'];
  media: BeeperApi['media'];
  watch: BeeperApi['watch'];
}

export interface RelayOptions {
  token: string;
  backend: Backend;
  port?: number;
  host?: string;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`missing ${name}`);
  return v;
};
const num = (v: unknown, dflt: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.min(max, Math.floor(v))) : dflt;

export async function handleRequest(b: Backend, req: Record<string, unknown>): Promise<unknown> {
  switch (req.op) {
    case 'chats': return b.chats(num(req.limit, 30, 200));
    case 'messages': return b.messages(str(req.chatId, 'chatId'), num(req.limit, 20, 100), typeof req.before === 'string' ? req.before : undefined);
    case 'send': return b.send(str(req.chatId, 'chatId'), str(req.text, 'text'));
    case 'react': await b.react(str(req.chatId, 'chatId'), str(req.messageId, 'messageId'), str(req.emoji, 'emoji')); return null;
    case 'markRead': await b.markRead(str(req.chatId, 'chatId')); return null;
    case 'media': return b.media(str(req.chatId, 'chatId'), str(req.messageId, 'messageId'));
    default: throw new Error(`unknown op ${String(req.op)}`);
  }
}

export function startRelay(opts: RelayOptions) {
  const { backend, token } = opts;
  let online = false;
  const clients = new Set<WebSocket>();
  const push = (frame: unknown) => {
    const text = JSON.stringify(frame);
    for (const c of clients) if (c.readyState === c.OPEN) c.send(text);
  };

  const http = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      const beeper = await backend.ping();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, beeper }));
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ server: http, maxPayload: 256 * 1024 });
  wss.on('connection', (ws) => {
    let authed = false;
    const drop = setTimeout(() => { if (!authed) ws.close(4401, 'auth timeout'); }, 10_000);
    ws.on('close', () => { clearTimeout(drop); clients.delete(ws); });
    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!authed) {
        if (msg.t === 'auth' && typeof msg.token === 'string' && safeEqual(msg.token, token)) {
          authed = true;
          clearTimeout(drop);
          clients.add(ws);
          ws.send(JSON.stringify({ t: 'ready', online }));
        } else {
          // Length and shape only, never the value: tells a mistyped token (wrong length, stray space) from a wrong one.
          const got = typeof msg.token === 'string' ? msg.token : '';
          console.error(`auth rejected: frame t=${String(msg.t)} token len=${got.length} (want ${token.length}) non-alnum=${got.replace(/[A-Za-z0-9]/g, '').length}`);
          ws.send(JSON.stringify({ t: 'error', error: 'unauthorized' }));
          ws.close(4401, 'unauthorized');
        }
        return;
      }
      const id = msg.id;
      if (id === undefined) return;
      try {
        const data = await handleRequest(backend, msg);
        ws.send(JSON.stringify({ id, ok: true, data }));
      } catch (e) {
        ws.send(JSON.stringify({ id, ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
    });
  });

  const stopWatch = backend.watch(
    (message, chat) => push({ t: 'message', message, chat }),
    (up) => {
      if (up === online) return;
      online = up;
      push({ t: 'status', online });
    },
  );

  return new Promise<{ port: number; close: () => Promise<void> }>((resolve) => {
    http.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', () => {
      const addr = http.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        close: () => new Promise<void>((done) => {
          stopWatch();
          for (const c of wss.clients) c.terminate();
          wss.close(() => http.close(() => done()));
        }),
      });
    });
  });
}

// Entry point: `node --experimental-strip-types src/server.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  const need = (k: string) => {
    const v = process.env[k];
    if (!v) { console.error(`missing env ${k}`); process.exit(2); }
    return v;
  };
  const api = new BeeperApi(process.env.BEEPER_URL ?? 'http://127.0.0.1:23373', need('BEEPER_TOKEN'));
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const { port: bound } = await startRelay({ token: need('RELAY_TOKEN'), backend: api, port, host });
  console.log(`messenger relay on ${host}:${bound} -> ${api.base}`);
}
