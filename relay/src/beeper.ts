// Client for Beeper Desktop's local API (HTTP + the /v1/ws event stream).
import WebSocket from 'ws';
import type { Chat, Message } from '../../src/core/types.ts';
import { mapChat, mapMessage, parseTime, type BeeperAttachment, type BeeperChat, type BeeperMessage } from './map.ts';

// Phone photos run 2-6 MB (a 2.25 MB WhatsApp photo failed under the old 2 MB cap, 2026-11-27); the lens resizes
// every photo to two 288x144 tiles, so the cap only stops something absurd.
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

interface Page<T> { items: T[]; hasMore: boolean; oldestCursor?: string | null; newestCursor?: string | null }

export class BeeperError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class BeeperApi {
  readonly base: string;
  private token: string;

  constructor(baseUrl: string, token: string) {
    this.base = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async raw(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
    const res = await fetch(this.base + path, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      let detail = '';
      try { detail = ((await res.json()) as { message?: string; error?: string }).message ?? ''; } catch { /* not json */ }
      throw new BeeperError(`beeper ${res.status} on ${init.method ?? 'GET'} ${path.split('?')[0]}${detail ? `: ${detail}` : ''}`, res.status);
    }
    return res;
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await (await this.raw(path, init)).json()) as T;
  }

  /** True when Beeper Desktop answers and accepts the token. */
  async ping(): Promise<boolean> {
    try {
      await this.raw('/v1/accounts', {}, 4_000);
      return true;
    } catch {
      return false;
    }
  }

  async chats(limit: number): Promise<Chat[]> {
    const out: Chat[] = [];
    let cursor: string | null | undefined;
    while (out.length < limit) {
      const q = new URLSearchParams({ limit: String(Math.min(200, limit - out.length)) });
      if (cursor) { q.set('cursor', cursor); q.set('direction', 'before'); }
      const page = await this.json<Page<BeeperChat>>(`/v1/chats?${q}`);
      for (const c of page.items) if (!(c as { isArchived?: boolean }).isArchived) out.push(mapChat(c));
      if (!page.hasMore || !page.oldestCursor || page.items.length === 0) break;
      cursor = page.oldestCursor;
    }
    return out.sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
  }

  async chat(chatId: string): Promise<BeeperChat> {
    return this.json<BeeperChat>(`/v1/chats/${encodeURIComponent(chatId)}`);
  }

  /** Oldest first, ending at the newest (or at the message just before `before`). */
  async messages(chatId: string, limit: number, before?: string): Promise<Message[]> {
    const have: BeeperMessage[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < 12; page++) {
      const q = new URLSearchParams();
      if (cursor) { q.set('cursor', cursor); q.set('direction', 'before'); }
      const res = await this.json<Page<BeeperMessage>>(`/v1/chats/${encodeURIComponent(chatId)}/messages?${q}`);
      have.push(...res.items);
      const sorted = sortMessages(dedupe(have));
      const cut = before ? sorted.findIndex((m) => m.id === before) : sorted.length;
      if (cut >= 0 && cut >= limit) break;
      if (!res.hasMore || !res.oldestCursor || res.items.length === 0) break;
      cursor = res.oldestCursor;
    }
    const sorted = sortMessages(dedupe(have)).filter((m) => !m.isDeleted && m.type !== 'REACTION');
    const end = before ? sorted.findIndex((m) => m.id === before) : sorted.length;
    const stop = end < 0 ? sorted.length : end;
    return sorted.slice(Math.max(0, stop - limit), stop).map(mapMessage);
  }

  async message(chatId: string, messageId: string): Promise<BeeperMessage> {
    return this.json<BeeperMessage>(`/v1/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`);
  }

  async send(chatId: string, text: string): Promise<Message> {
    const sent = await this.json<{ chatID: string; pendingMessageID: string }>(
      `/v1/chats/${encodeURIComponent(chatId)}/messages`,
      { method: 'POST', body: JSON.stringify({ text }) },
    );
    try {
      return mapMessage(await this.message(sent.chatID, sent.pendingMessageID));
    } catch {
      return { id: sent.pendingMessageID, chatId: sent.chatID, sender: 'You', mine: true, at: Date.now(), text, kind: 'text' };
    }
  }

  async react(chatId: string, messageId: string, emoji: string): Promise<void> {
    await this.raw(`/v1/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ reactionKey: emoji }),
    });
  }

  async markRead(chatId: string): Promise<void> {
    await this.raw(`/v1/chats/${encodeURIComponent(chatId)}/read`, { method: 'POST', body: '{}' });
  }

  /** First image of a message as bytes, or null when it has none / is too big. */
  async media(chatId: string, messageId: string): Promise<{ contentType: string; base64: string } | null> {
    const msg = await this.message(chatId, messageId);
    const att = pickImage(msg.attachments ?? []);
    if (!att) return null;
    const urls: string[] = [];
    const src = att.type === 'video' ? att.posterImg : att.srcURL;
    if (src && src.startsWith('file://')) urls.push(src);
    const remote = att.type === 'video' ? att.posterImg : att.id;
    if (remote && /^(mxc|localmxc):\/\//.test(remote)) {
      const dl = await this.json<{ srcURL?: string; error?: string }>('/v1/assets/download', {
        method: 'POST',
        body: JSON.stringify({ url: remote }),
      }).catch(() => null);
      if (dl?.srcURL) urls.push(dl.srcURL);
    }
    if (src && src.startsWith('/')) urls.push(`file://${src}`);
    for (const url of urls) {
      const res = await this.raw(`/v1/assets/serve?${new URLSearchParams({ url })}`, {}, 20_000).catch(() => null);
      if (!res) continue;
      const declared = Number(res.headers.get('content-length') ?? 0);
      if (declared > MAX_MEDIA_BYTES) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_MEDIA_BYTES) return null;
      const contentType = res.headers.get('content-type')?.split(';')[0]?.trim() || att.mimeType || 'image/jpeg';
      return { contentType, base64: buf.toString('base64') };
    }
    return null;
  }

  /**
   * Live events. Calls `onMessage` for each new incoming message and `onStatus` as the event
   * stream goes up or down. Returns a stop function. Delivery is at-most-once; callers refetch on reconnect.
   */
  watch(onMessage: (message: Message, chat: Chat) => void, onStatus: (online: boolean) => void): () => void {
    let stopped = false;
    let ws: WebSocket | null = null;
    let timer: NodeJS.Timeout | undefined;
    let attempt = 0;
    const seen = new Set<string>();
    const startedAt = Date.now();

    const handle = async (ev: { type?: string; chatID?: string; ids?: string[] }) => {
      if (ev.type !== 'message.upserted' || !ev.chatID || !ev.ids) return;
      for (const id of ev.ids) {
        const key = `${ev.chatID}|${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (seen.size > 4000) seen.delete(seen.values().next().value as string);
        try {
          const bm = await this.message(ev.chatID, id);
          if (bm.isSender || bm.isDeleted || bm.type === 'REACTION') continue;
          if (parseTime(bm.timestamp) < startedAt - 5 * 60_000) continue;
          const chat = mapChat({ ...(await this.chat(ev.chatID)), preview: bm });
          onMessage(mapMessage(bm), chat);
        } catch {
          seen.delete(key); // retry on the next upsert for this id
        }
      }
    };

    const connect = () => {
      if (stopped) return;
      const url = this.base.replace(/^http/, 'ws') + '/v1/ws';
      const sock = new WebSocket(url, { headers: { authorization: `Bearer ${this.token}` } });
      ws = sock;
      sock.on('message', (data) => {
        let ev: { type?: string; chatID?: string; ids?: string[] };
        try { ev = JSON.parse(data.toString()); } catch { return; }
        if (ev.type === 'ready') {
          attempt = 0;
          sock.send(JSON.stringify({ type: 'subscriptions.set', chatIDs: ['*'] }));
          onStatus(true);
        } else {
          void handle(ev);
        }
      });
      const down = () => {
        if (ws !== sock) return;
        ws = null;
        onStatus(false);
        if (!stopped) timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++));
      };
      sock.on('close', down);
      sock.on('error', () => { try { sock.close(); } catch { /* already closed */ } down(); });
    };
    connect();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      try { ws?.close(); } catch { /* ignore */ }
    };
  }
}

function dedupe(list: BeeperMessage[]): BeeperMessage[] {
  const seen = new Map<string, BeeperMessage>();
  for (const m of list) seen.set(m.id, m);
  return [...seen.values()];
}

export function sortMessages(list: BeeperMessage[]): BeeperMessage[] {
  return [...list].sort((a, b) => {
    const t = parseTime(a.timestamp) - parseTime(b.timestamp);
    if (t !== 0) return t;
    return Number(a.sortKey ?? 0) - Number(b.sortKey ?? 0);
  });
}

export function pickImage(atts: BeeperAttachment[]): BeeperAttachment | undefined {
  return atts.find((a) => a.type === 'img') ?? atts.find((a) => a.type === 'video' && a.posterImg);
}
