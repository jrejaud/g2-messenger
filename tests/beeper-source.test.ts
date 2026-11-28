import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket as WS } from 'ws';
import { BeeperSource } from '../src/sources/beeper';
import { startRelay, type Backend } from '../relay/src/server.ts';
import type { Chat, Message, SourceEvent } from '../src/core/types';

const chat: Chat = { id: '!c', title: 'Ana', network: 'WhatsApp', unread: 1, lastAt: 1, lastText: 'hi', kind: 'dm' };
const msg: Message = { id: 'm1', chatId: '!c', sender: 'Ana', mine: false, at: 1, text: 'hi', kind: 'text' };

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });

/** A scripted relay: auth by token, then answers via `handle`. */
async function fakeRelay(handle: (req: Record<string, unknown>, ws: WS) => void, token = 'tok') {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.once('listening', r));
  const seen: Record<string, unknown>[] = [];
  const sockets = new Set<WS>();
  wss.on('connection', (ws) => {
    sockets.add(ws);
    let authed = false;
    ws.on('message', (raw) => {
      const f = JSON.parse(raw.toString());
      seen.push(f);
      if (!authed) {
        if (f.t === 'auth' && f.token === token) { authed = true; ws.send(JSON.stringify({ t: 'ready', online: true })); }
        else { ws.send(JSON.stringify({ t: 'error', error: 'unauthorized' })); ws.close(4401, 'unauthorized'); }
        return;
      }
      handle(f, ws);
    });
  });
  closers.push(() => new Promise<void>((r) => { for (const s of wss.clients) s.terminate(); wss.close(() => r()); }));
  const port = (wss.address() as { port: number }).port;
  return { url: `ws://127.0.0.1:${port}`, seen, wss, sockets };
}

const reply = (ws: WS, req: Record<string, unknown>, data: unknown) => ws.send(JSON.stringify({ id: req.id, ok: true, data }));

describe('BeeperSource', () => {
  it('authenticates in the first frame, not the URL, and answers requests by id', async () => {
    const r = await fakeRelay((req, ws) => {
      if (req.op === 'chats') reply(ws, req, [chat]);
      if (req.op === 'messages') reply(ws, req, [msg]);
    });
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    await s.start();
    expect(r.seen[0]).toEqual({ t: 'auth', token: 'tok' });
    expect(r.url).not.toContain('tok');
    const [chats, msgs] = await Promise.all([s.chats(5), s.messages('!c', 10, 'm0')]);
    expect(chats).toEqual([chat]);
    expect(msgs).toEqual([msg]);
    expect(r.seen.find((f) => f.op === 'messages')).toMatchObject({ chatId: '!c', limit: 10, before: 'm0' });
  });

  it('sends send/react/markRead and returns the sent message', async () => {
    const r = await fakeRelay((req, ws) => reply(ws, req, req.op === 'send' ? { ...msg, mine: true, text: req.text } : null));
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    await s.start();
    expect((await s.send('!c', 'yo')).text).toBe('yo');
    await s.react('!c', 'm1', '👍');
    await s.markRead('!c');
    expect(r.seen.filter((f) => f.op).map((f) => f.op)).toEqual(['send', 'react', 'markRead']);
    expect(r.seen.find((f) => f.op === 'react')).toMatchObject({ chatId: '!c', messageId: 'm1', emoji: '👍' });
  });

  it("maps a reaction onto Telegram's set for a Telegram chat, and leaves other networks alone", async () => {
    // Jordan, 2026-11-26: a 😂 from the picker on a Telegram chat via Beeper never arrived (Telegram has no 😂).
    const tg: Chat = { ...chat, id: '!tg', network: 'Telegram' };
    const r = await fakeRelay((req, ws) => reply(ws, req, req.op === 'chats' ? [chat, tg] : null));
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    await s.start();
    await s.chats(50);
    await s.react('!tg', 'm1', '😂');
    await s.react('!c', 'm1', '😂');
    const sent = r.seen.filter((f) => f.op === 'react');
    expect(sent[0]).toMatchObject({ chatId: '!tg', emoji: '🤣' });
    expect(sent[1]).toMatchObject({ chatId: '!c', emoji: '😂' });
  });

  it('rejects with the relay error', async () => {
    const r = await fakeRelay((req, ws) => ws.send(JSON.stringify({ id: req.id, ok: false, error: 'boom' })));
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    await s.start();
    await expect(s.chats(1)).rejects.toThrow('boom');
  });

  it('times out a request that never gets an answer', async () => {
    const r = await fakeRelay(() => {});
    const s = new BeeperSource({ url: r.url, token: 'tok', timeoutMs: 80 });
    closers.push(() => s.stop());
    await s.start();
    await expect(s.chats(1)).rejects.toThrow(/timeout/);
  });

  it('decodes media into a Blob, and null when there is none', async () => {
    const r = await fakeRelay((req, ws) => reply(ws, req, req.messageId === 'm1' ? { contentType: 'image/png', base64: Buffer.from('PNGDATA').toString('base64') } : null));
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    await s.start();
    const blob = await s.media('!c', 'm1');
    expect(blob?.type).toBe('image/png');
    expect(await blob!.text()).toBe('PNGDATA');
    expect(await s.media('!c', 'm2')).toBeNull();
  });

  it('delivers pushed messages and status events', async () => {
    const r = await fakeRelay(() => {});
    const s = new BeeperSource({ url: r.url, token: 'tok' });
    closers.push(() => s.stop());
    const events: SourceEvent[] = [];
    const off = s.on((e) => events.push(e));
    await s.start();
    const [sock] = [...r.sockets];
    sock!.send(JSON.stringify({ t: 'message', message: msg, chat }));
    sock!.send(JSON.stringify({ t: 'status', online: false }));
    await new Promise((x) => setTimeout(x, 50));
    expect(events).toEqual([
      { t: 'status', online: true },
      { t: 'message', message: msg, chat },
      { t: 'status', online: false, detail: 'Beeper is offline' },
    ]);
    off();
  });

  it('reconnects with backoff after a drop and fails in-flight requests', async () => {
    const r = await fakeRelay((req) => { if (req.op === 'chats') { /* hold */ } });
    const s = new BeeperSource({ url: r.url, token: 'tok', backoffMs: 20 });
    closers.push(() => s.stop());
    const events: SourceEvent[] = [];
    s.on((e) => events.push(e));
    await s.start();
    const inflight = s.chats(1);
    const caught = expect(inflight).rejects.toThrow(/connection lost/);
    for (const sock of r.sockets) sock.terminate();
    await caught;
    await new Promise((x) => setTimeout(x, 300));
    const statuses = events.filter((e) => e.t === 'status').map((e) => (e as { online: boolean }).online);
    expect(statuses).toEqual([true, false, true]);
    expect(r.seen.filter((f) => f.t === 'auth')).toHaveLength(2);
  });

  it('start rejects on a wrong token and does not retry', async () => {
    const r = await fakeRelay(() => {});
    const s = new BeeperSource({ url: r.url, token: 'wrong', backoffMs: 10 });
    closers.push(() => s.stop());
    await expect(s.start()).rejects.toThrow();
    await new Promise((x) => setTimeout(x, 150));
    expect(r.seen.filter((f) => f.t === 'auth')).toHaveLength(1);
  });

  it('start rejects when the relay is unreachable', async () => {
    const s = new BeeperSource({ url: 'ws://127.0.0.1:1', token: 'tok', backoffMs: 10, timeoutMs: 500 });
    closers.push(() => s.stop());
    await expect(s.start()).rejects.toThrow(/unreachable/);
  });

  it('requests fail fast while offline', async () => {
    const s = new BeeperSource({ url: 'ws://127.0.0.1:1', token: 'tok' });
    await expect(s.chats(1)).rejects.toThrow('relay offline');
  });
});

describe('relay server + BeeperSource, end to end with a fake backend', () => {
  it('serves /health, enforces the token and routes ops', async () => {
    const calls: string[] = [];
    let onMsg: (m: Message, c: Chat) => void = () => {};
    let onStat: (u: boolean) => void = () => {};
    const backend: Backend = {
      ping: async () => true,
      chats: async (n) => { calls.push(`chats ${n}`); return [chat]; },
      messages: async (c, n, b) => { calls.push(`messages ${c} ${n} ${b}`); return [msg]; },
      send: async (c, t) => ({ ...msg, mine: true, text: t }),
      react: async () => {},
      markRead: async () => {},
      media: async () => ({ contentType: 'image/jpeg', base64: 'AA==' }),
      watch: (m, s) => { onMsg = m; onStat = s; return () => {}; },
    };
    const relay = await startRelay({ token: 'secret', backend });
    closers.push(() => relay.close());
    const health = await (await fetch(`http://127.0.0.1:${relay.port}/health`)).json();
    expect(health).toEqual({ ok: true, beeper: true });

    const bad = new BeeperSource({ url: `ws://127.0.0.1:${relay.port}`, token: 'nope' });
    await expect(bad.start()).rejects.toThrow();

    const s = new BeeperSource({ url: `ws://127.0.0.1:${relay.port}`, token: 'secret' });
    closers.push(() => s.stop());
    const events: SourceEvent[] = [];
    s.on((e) => events.push(e));
    await s.start();
    expect(await s.chats(7)).toEqual([chat]);
    await s.messages('!c', 3, 'm9');
    expect(calls).toEqual(['chats 7', 'messages !c 3 m9']);
    expect((await s.send('!c', 'hello')).text).toBe('hello');
    expect((await s.media('!c', 'm1'))?.type).toBe('image/jpeg');
    onStat(true);
    onMsg(msg, chat);
    await new Promise((x) => setTimeout(x, 50));
    expect(events).toContainEqual({ t: 'message', message: msg, chat });
    expect(events).toContainEqual({ t: 'status', online: true });
  });
});
