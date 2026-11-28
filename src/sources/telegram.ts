// Telegram, directly from the phone: gramjs (MTProto) over wss to Telegram's web endpoints. No server.
// The session string is the login; it lives in the Even app's local storage on the phone.
import '../shims/polyfill';
import type { TelegramClient as TC } from 'telegram';
import type { Chat, Message, MessageKind, Source, SourceEvent } from '../core/types';

type Tg = typeof import('telegram');
let tgLib: Promise<{ tg: Tg; sessions: typeof import('telegram/sessions'); events: typeof import('telegram/events') }> | null = null;
/** gramjs is ~900 KB: load it only when Telegram is the source. */
export const loadTelegram = () =>
  (tgLib ??= Promise.all([import('telegram'), import('telegram/sessions'), import('telegram/events')]).then(([tg, sessions, events]) => ({ tg, sessions, events })));

export interface TelegramConfig {
  apiId: number;
  apiHash: string;
  session: string;
}

import { TG_REACTION } from '../core/reactions';
export { TG_REACTION };

type AnyMsg = import('telegram').Api.Message;

export function messageKind(m: AnyMsg): { kind: MessageKind; text: string; duration?: number } {
  const text = m.message ?? '';
  if (m.photo) return { kind: 'photo', text };
  if (m.voice) {
    const attr = (m.document?.attributes ?? []).find((a) => a.className === 'DocumentAttributeAudio') as { duration?: number } | undefined;
    return { kind: 'voice', text, duration: attr?.duration };
  }
  if (m.videoNote || m.video || m.gif) return { kind: 'video', text };
  if (m.sticker) {
    const alt = (m.document?.attributes ?? []).find((a) => a.className === 'DocumentAttributeSticker') as { alt?: string } | undefined;
    return { kind: 'sticker', text: alt?.alt ?? '' };
  }
  if (m.document) {
    const name = (m.document.attributes ?? []).find((a) => a.className === 'DocumentAttributeFilename') as { fileName?: string } | undefined;
    return { kind: 'file', text: name?.fileName ?? text };
  }
  if (!text && m.action) return { kind: 'other', text: '' };
  return { kind: 'text', text };
}

const nameOf = (e: unknown): string => {
  const x = e as { firstName?: string; lastName?: string; title?: string; username?: string } | undefined;
  if (!x) return '';
  return x.title ?? ([x.firstName, x.lastName].filter(Boolean).join(' ') || x.username || '');
};

export class TelegramSource implements Source {
  readonly kind = 'telegram' as const;
  private client?: TC;
  private entities = new Map<string, unknown>();
  private chatCache = new Map<string, Chat>();
  private subs = new Set<(e: SourceEvent) => void>();
  private handler?: unknown;

  constructor(private cfg: TelegramConfig, private onSession: (s: string) => void = () => {}) {}

  private emit(e: SourceEvent): void {
    for (const cb of this.subs) cb(e);
  }

  async start(): Promise<void> {
    const { tg, sessions, events } = await loadTelegram();
    const session = webSession(new sessions.StringSession(this.cfg.session));
    const client = new tg.TelegramClient(session, this.cfg.apiId, this.cfg.apiHash, {
      connectionRetries: 5,
      useWSS: true,
      autoReconnect: true,
    });
    client.setLogLevel('error' as never);
    this.client = client;
    await client.connect();
    if (!(await client.checkAuthorization())) throw new Error('telegram: not signed in');
    const saved = client.session.save() as unknown as string;
    if (saved && saved !== this.cfg.session) this.onSession(saved);
    const onNew = async (ev: import('telegram/events').NewMessageEvent): Promise<void> => {
      const m = ev.message;
      const chatId = String(m.chatId ?? '');
      if (!chatId) return;
      let chat = this.chatCache.get(chatId);
      if (!chat) {
        await this.chats(60).catch(() => []);
        chat = this.chatCache.get(chatId);
      }
      if (!chat) return;
      const message = this.mapMessage(m, chatId, chat);
      chat = { ...chat, lastAt: message.at, lastText: message.text, unread: message.mine ? 0 : chat.unread + 1 };
      this.chatCache.set(chatId, chat);
      this.emit({ t: 'message', message, chat });
    };
    this.handler = onNew;
    client.addEventHandler(onNew, new events.NewMessage({}));
    this.emit({ t: 'status', online: true });
  }

  async stop(): Promise<void> {
    await this.client?.disconnect().catch(() => {});
    this.client = undefined;
  }

  private need(): TC {
    if (!this.client) throw new Error('telegram: not started');
    return this.client;
  }

  async chats(limit: number): Promise<Chat[]> {
    const dialogs = await this.need().getDialogs({ limit });
    const now = Date.now() / 1000;
    const out: Chat[] = [];
    for (const d of dialogs) {
      const id = String(d.id);
      this.entities.set(id, d.inputEntity);
      const mute = (d.dialog as { notifySettings?: { muteUntil?: number } } | undefined)?.notifySettings?.muteUntil ?? 0;
      const chat: Chat = {
        id,
        title: d.title || d.name || 'Telegram',
        network: 'Telegram',
        unread: d.unreadCount ?? 0,
        lastAt: (d.date ?? 0) * 1000,
        lastText: d.message ? messageKind(d.message).text : '',
        kind: d.isChannel && !d.isGroup ? 'channel' : d.isGroup ? 'group' : 'dm',
        muted: mute > now,
        chosen: this.chatCache.get(id)?.chosen,
      };
      this.chatCache.set(id, chat);
      out.push(chat);
    }
    return out;
  }

  private entity(chatId: string): unknown {
    return this.entities.get(chatId) ?? chatId;
  }

  private mapMessage(m: AnyMsg, chatId: string, chat?: Chat): Message {
    const k = messageKind(m);
    const reactions = (m.reactions?.results ?? [])
      .map((r) => (r.reaction as { emoticon?: string }).emoticon)
      .filter((x): x is string => !!x);
    return {
      id: String(m.id),
      chatId,
      sender: m.out ? 'You' : nameOf(m.sender) || (chat?.kind === 'dm' ? chat.title : ''),
      mine: !!m.out,
      at: (m.date ?? 0) * 1000,
      text: k.text,
      kind: k.kind,
      duration: k.duration,
      reactions: reactions.length ? reactions : undefined,
    };
  }

  async messages(chatId: string, limit: number, before?: string): Promise<Message[]> {
    const list = await this.need().getMessages(this.entity(chatId) as never, { limit, offsetId: before ? Number(before) : 0 });
    const chat = this.chatCache.get(chatId);
    return [...list]
      .filter((m) => m.className === 'Message')
      .map((m) => this.mapMessage(m, chatId, chat))
      .filter((m) => m.kind !== 'other' || m.text)
      .reverse();
  }

  async send(chatId: string, text: string): Promise<Message> {
    const m = await this.need().sendMessage(this.entity(chatId) as never, { message: text });
    return this.mapMessage(m, chatId, this.chatCache.get(chatId));
  }

  async react(chatId: string, messageId: string, emoji: string): Promise<void> {
    const { tg } = await loadTelegram();
    await this.need().invoke(
      new tg.Api.messages.SendReaction({
        peer: this.entity(chatId) as never,
        msgId: Number(messageId),
        reaction: [new tg.Api.ReactionEmoji({ emoticon: TG_REACTION[emoji] ?? emoji })],
      }),
    );
  }

  async markRead(chatId: string): Promise<void> {
    await this.need().markAsRead(this.entity(chatId) as never);
    const c = this.chatCache.get(chatId);
    if (c) this.chatCache.set(chatId, { ...c, unread: 0 });
  }

  async media(chatId: string, messageId: string): Promise<Blob | null> {
    const [m] = await this.need().getMessages(this.entity(chatId) as never, { ids: [Number(messageId)] });
    if (!m?.photo && !m?.voice) return null;
    const data = await this.need().downloadMedia(m, {});
    if (!data || typeof data === 'string') return null;
    return new Blob([new Uint8Array(data as Uint8Array)], { type: m.voice ? 'audio/ogg' : 'image/jpeg' });
  }

  on(cb: (e: SourceEvent) => void): () => void {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
}

/**
 * Phone sign-in: phone number → code (arrives in the user's Telegram app) → cloud password if set.
 * Returns the session string to store.
 */
export class TelegramLogin {
  private client?: TC;
  private phone = '';
  private hash = '';

  constructor(private apiId: number, private apiHash: string) {}

  async sendCode(phone: string): Promise<'app' | 'sms'> {
    const { tg, sessions } = await loadTelegram();
    this.client ??= new tg.TelegramClient(new sessions.StringSession(''), this.apiId, this.apiHash, { connectionRetries: 3, useWSS: true });
    await this.client.connect();
    this.phone = phone.replace(/[^\d+]/g, '');
    const r = await this.client.sendCode({ apiId: this.apiId, apiHash: this.apiHash }, this.phone);
    this.hash = r.phoneCodeHash;
    return r.isCodeViaApp ? 'app' : 'sms';
  }

  /** 'password' means the account has a cloud password: call `password()` next. */
  async code(code: string): Promise<{ session: string } | 'password'> {
    const { tg } = await loadTelegram();
    const c = this.client;
    if (!c) throw new Error('send the code first');
    try {
      await c.invoke(new tg.Api.auth.SignIn({ phoneNumber: this.phone, phoneCodeHash: this.hash, phoneCode: code.replace(/\D/g, '') }));
    } catch (e) {
      if (String((e as { errorMessage?: string }).errorMessage ?? e).includes('SESSION_PASSWORD_NEEDED')) return 'password';
      throw e;
    }
    return { session: c.session.save() as unknown as string };
  }

  async password(pw: string): Promise<{ session: string }> {
    const c = this.client;
    if (!c) throw new Error('send the code first');
    await c.signInWithPassword({ apiId: this.apiId, apiHash: this.apiHash }, { password: async () => pw, onError: async (e) => { throw e; } });
    return { session: c.session.save() as unknown as string };
  }

  async close(): Promise<void> {
    await this.client?.disconnect().catch(() => {});
  }
}

const WEB_DC: Record<number, string> = { 1: 'pluto', 2: 'venus', 3: 'aurora', 4: 'vesta', 5: 'flora' };

/**
 * A session made by a Node client stores the data centre as a raw IP. A browser can only open wss to
 * Telegram's web hostnames (the IP has no matching TLS certificate), so point it at the same DC by name.
 */
export function webSession<S extends { dcId: number; serverAddress?: string; port?: number; setDC(dc: number, addr: string, port: number): void }>(s: S): S {
  const addr = s.serverAddress ?? '';
  if (s.dcId && /^\d+\.\d+\.\d+\.\d+$|:/.test(addr) && WEB_DC[s.dcId]) s.setDC(s.dcId, `${WEB_DC[s.dcId]}.web.telegram.org`, 443);
  return s;
}
