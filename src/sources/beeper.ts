// Beeper source: a browser WebSocket client for the Messenger relay (relay/), which fronts Beeper Desktop.
// Wire protocol: see relay/src/server.ts.
import type { Chat, Message, Source, SourceEvent } from '../core/types';
import { reactionFor } from '../core/reactions';

export interface BeeperSourceOptions {
  /** wss://host/ (or ws:// for local tests). */
  url: string;
  /** Shared relay token, sent in the first frame (never in the URL). */
  token: string;
  /** Per-request timeout. Default 10 s. */
  timeoutMs?: number;
  /** First reconnect delay; doubles up to `maxBackoffMs`. Default 1 s. */
  backoffMs?: number;
  maxBackoffMs?: number;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function b64ToBlob(base64: string, type: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export class BeeperSource implements Source {
  readonly kind = 'beeper' as const;
  private ws: WebSocket | null = null;
  private subs = new Set<(e: SourceEvent) => void>();
  private pending = new Map<number, Pending>();
  private seq = 1;
  /** Each chat's network, from the chat list and pushed events: a reaction is mapped onto its network's set. */
  private networks = new Map<string, string>();
  private stopped = true;
  private ready = false;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private waiters: { resolve: () => void; reject: (e: Error) => void }[] = [];
  private readonly timeoutMs: number;
  private readonly backoffMs: number;
  private readonly maxBackoffMs: number;

  constructor(private opts: BeeperSourceOptions) {
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.backoffMs = opts.backoffMs ?? 1000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
  }

  /** Resolves once the relay accepted the token. Rejects on the first failed attempt; reconnects keep going unless the token was refused. */
  start(): Promise<void> {
    this.stopped = false;
    if (this.ready) return Promise.resolve();
    const done = new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }));
    if (!this.ws) this.connect();
    return done;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    this.retry = undefined;
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    this.failPending(new Error('source stopped'));
    this.settle(new Error('source stopped'));
    try { ws?.close(); } catch { /* already closed */ }
  }

  private connect(): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.opts.url);
    } catch (e) {
      this.onDown(null, e instanceof Error ? e.message : 'bad url');
      return;
    }
    this.ws = ws;
    // A connect that never completes the auth handshake counts as down (some WebViews never fire close).
    setTimeout(() => {
      if (this.ws === ws && !this.ready) {
        this.onDown(ws, 'connect timeout');
        try { ws.close(); } catch { /* ignore */ }
      }
    }, this.timeoutMs);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: this.opts.token }));
    ws.onmessage = (ev) => this.onFrame(ws, typeof ev.data === 'string' ? ev.data : '');
    ws.onclose = (ev) => this.onDown(ws, ev.code === 4401 ? 'unauthorized' : `closed (${ev.code})`, ev.code === 4401);
    ws.onerror = () => { /* onclose follows */ };
  }

  private onFrame(ws: WebSocket, raw: string): void {
    if (ws !== this.ws) return;
    let f: Record<string, unknown>;
    try { f = JSON.parse(raw); } catch { return; }
    if (typeof f.id === 'number') {
      const p = this.pending.get(f.id);
      if (!p) return;
      this.pending.delete(f.id);
      clearTimeout(p.timer);
      if (f.ok) p.resolve(f.data);
      else p.reject(new Error(typeof f.error === 'string' ? f.error : 'relay error'));
      return;
    }
    switch (f.t) {
      case 'ready':
        this.ready = true;
        this.attempt = 0;
        this.settle();
        this.emit({ t: 'status', online: f.online !== false });
        break;
      case 'status':
        this.emit({ t: 'status', online: !!f.online, detail: f.online ? undefined : 'Beeper is offline' });
        break;
      case 'message':
        this.noteNetwork(f.chat as Chat);
        this.emit({ t: 'message', message: f.message as Message, chat: f.chat as Chat });
        break;
      case 'chat':
        this.noteNetwork(f.chat as Chat);
        this.emit({ t: 'chat', chat: f.chat as Chat });
        break;
      case 'error':
        // Followed by a close; onDown reports it.
        break;
    }
  }

  private onDown(ws: WebSocket | null, detail: string, fatal = false): void {
    if (ws && ws !== this.ws) return;
    const wasReady = this.ready;
    this.ws = null;
    this.ready = false;
    this.failPending(new Error(`relay connection lost: ${detail}`));
    this.settle(new Error(`relay unreachable: ${detail}`));
    if (this.stopped) return;
    if (fatal) {
      this.emit({ t: 'status', online: false, detail: 'unauthorized' });
      return; // a wrong token never fixes itself
    }
    if (wasReady || this.attempt === 0) this.emit({ t: 'status', online: false, detail });
    const delay = Math.min(this.maxBackoffMs, this.backoffMs * 2 ** this.attempt++);
    this.retry = setTimeout(() => { this.retry = undefined; if (!this.stopped) this.connect(); }, delay);
  }

  private settle(err?: Error): void {
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) err ? w.reject(err) : w.resolve();
  }

  private failPending(err: Error): void {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }

  private emit(e: SourceEvent): void {
    for (const cb of [...this.subs]) {
      try { cb(e); } catch (err) { console.warn('[beeper] listener threw', err); }
    }
  }

  private request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    const ws = this.ws;
    if (!ws || !this.ready || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('relay offline'));
    const id = this.seq++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`relay timeout on ${op}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      ws.send(JSON.stringify({ id, op, ...args }));
    });
  }

  private noteNetwork(c: Chat | undefined): void {
    if (c?.id && c.network) this.networks.set(c.id, c.network);
  }

  async chats(limit: number): Promise<Chat[]> {
    const list = await this.request<Chat[]>('chats', { limit });
    for (const c of list) this.noteNetwork(c);
    return list;
  }

  messages(chatId: string, limit: number, before?: string): Promise<Message[]> {
    return this.request('messages', { chatId, limit, ...(before ? { before } : {}) });
  }

  send(chatId: string, text: string): Promise<Message> {
    return this.request('send', { chatId, text });
  }

  async react(chatId: string, messageId: string, emoji: string): Promise<void> {
    await this.request('react', { chatId, messageId, emoji: reactionFor(this.networks.get(chatId), emoji) });
  }

  async markRead(chatId: string): Promise<void> {
    await this.request('markRead', { chatId });
  }

  async media(chatId: string, messageId: string): Promise<Blob | null> {
    const r = await this.request<{ contentType: string; base64: string } | null>('media', { chatId, messageId });
    return r ? b64ToBlob(r.base64, r.contentType) : null;
  }

  on(cb: (e: SourceEvent) => void): () => void {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
}
