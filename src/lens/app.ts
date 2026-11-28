// The lens controller: owns the state, feeds gestures and source events through the reducer, draws the
// page and runs effects against the services (source, speech, AI).
import type { EvenAppBridge, EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { GALLERY_PHOTO, layout } from '../core/layout';
import { chatById, initialState, reduce, type Action, type Effect, type State } from '../core/state';
import type { Chat, Message, Source, SourceKind } from '../core/types';
import { visible, type Visibility } from '../core/visibility';
import { Drawer } from './draw';
import { toGesture } from './input';
import { osMenuPick } from './os-menu';

export interface Voice {
  /** Opens a recognition stream; callbacks fire until `stop`. */
  start(onPartial: (final: string, interim: string) => void, onDone: (text: string) => void, onFail: () => void): Promise<void>;
  push(pcm: Uint8Array): void;
  stop(cancel: boolean): void;
}

export interface Ai {
  drafts(chatTitle: string, history: Message[]): Promise<string[]>;
  write(chatTitle: string, history: Message[], said: string): Promise<string>;
  catchup(chatTitle: string, history: Message[]): Promise<string>;
  digest(channels: { chatId: string; title: string; posts: Message[] }[]): Promise<{ chatId: string; title: string; line: string }[]>;
  translate(text: string): Promise<string>;
  /** One emoji from `choices` that best matches what the wearer said, or null. */
  emoji(said: string, choices: string[]): Promise<string | null>;
}

export interface Services {
  source: Source | null;
  sourceKind?: SourceKind;
  /** Chat ids the user picked on the phone ("Notify me only for these chats"). */
  chosen?: string[];
  /** Group ids the user marked close: they list under Messages. */
  close?: string[];
  /** Per-network visibility from the phone; a hidden chat never reaches the lens. */
  networks?: Record<string, Visibility>;
  voice?: Voice;
  ai?: Ai;
  mic?(on: boolean): Promise<void>;
  playVoice?(chatId: string, messageId: string): Promise<void>;
  /** The photo fitted into `size` (default the whole lens, 576x288) and cut into 288x144 tiles, row by row. */
  photoTiles?(blob: Blob, size?: { w: number; h: number }): Promise<Uint8Array[]>;
  exit?(): void;
  openSetup?(): void;
}

export class LensApp {
  state: State;
  readonly drawer: Drawer;
  private unsub?: () => void;
  private ticker?: ReturnType<typeof setInterval>;
  private activeReq = 0;
  /** Every network the source has listed, hidden ones included, so the phone can offer to turn them back on. */
  readonly networksSeen = new Set<string>();

  constructor(
    bridge: Pick<EvenAppBridge, 'createStartUpPageContainer' | 'rebuildPageContainer' | 'textContainerUpgrade' | 'updateImageRawData'>,
    private svc: Services,
    private now: () => number = () => Date.now(),
  ) {
    this.state = initialState(now());
    this.drawer = new Drawer(bridge);
  }

  async start(): Promise<void> {
    this.render();
    this.ticker = setInterval(() => this.tick(), 1000);
    await this.connect(this.svc);
  }

  /** Swap services (the phone finished setup, or switched source). */
  async connect(svc: Services): Promise<void> {
    this.unsub?.();
    await this.svc.source?.stop().catch(() => {});
    this.svc = svc;
    const src = svc.source;
    if (!src) {
      this.dispatch({ t: 'conn', conn: 'none' });
      return;
    }
    this.dispatch({ t: 'conn', conn: 'connecting', source: svc.sourceKind ?? src.kind, hasAi: !!svc.ai, hasVoice: !!svc.voice });
    const mark = (c: Chat): Chat => ({ ...c, chosen: !!svc.chosen?.includes(c.id), close: !!svc.close?.includes(c.id) });
    const shown = (c: Chat): boolean => {
      if (c.network) this.networksSeen.add(c.network);
      return visible(c, svc.networks);
    };
    this.unsub = src.on((e) => {
      if (e.t === 'status') return this.dispatch({ t: 'conn', conn: e.online ? 'online' : 'offline' });
      // A chat on a hidden network (or a hidden group) is dropped here: no list row, no banner.
      if (!shown(e.chat)) return;
      if (e.t === 'message') this.dispatch({ t: "incoming", chat: mark(e.chat), message: e.message });
      else if (e.t === 'chat') this.dispatch({ t: "chats", chats: [mark(e.chat), ...this.state.chats.filter((c) => c.id !== e.chat.id)] });
    });
    try {
      await src.start();
      this.dispatch({ t: "chats", chats: (await src.chats(60)).filter(shown).map(mark) });
      this.dispatch({ t: 'conn', conn: 'online' });
    } catch (e) {
      console.warn('[messenger] source failed to start', e);
      this.dispatch({ t: 'conn', conn: 'offline' });
    }
  }

  stop(): void {
    clearInterval(this.ticker);
    this.unsub?.();
  }

  onEvent(e: EvenHubEvent): void {
    const id = osMenuPick(e);
    if (id !== null) return this.dispatch({ t: 'menu', id });
    if (e.audioEvent?.audioPcm) {
      this.svc.voice?.push(e.audioEvent.audioPcm);
      return;
    }
    const g = toGesture(e);
    if (g) this.dispatch({ t: 'gesture', g });
  }

  dispatch(a: Action): void {
    if (a.t === 'gesture' || a.t === 'incoming') this.state = { ...this.state, now: this.now() };
    const [next, fx] = reduce(this.state, a);
    const changed = next !== this.state;
    this.state = next;
    if (changed) this.render();
    for (const f of fx) void this.run(f);
  }

  private tick(): void {
    const s = this.state;
    // Redraw once a second only where the lens shows a clock: the hold timer and the inbox ages.
    const live = (s.screen === 'listening' && s.dictation?.phase === 'listening') || s.screen === 'inbox' || s.screen === 'banner';
    this.state = { ...s, now: this.now() };
    if (live) this.render();
  }

  render(): Promise<void> {
    return this.drawer.draw(layout(this.state));
  }

  private history(chatId: string, n = 30): Promise<Message[]> {
    const t = this.state.thread;
    if (t?.chatId === chatId && t.messages.length >= Math.min(n, 10)) return Promise.resolve(t.messages.slice(-n));
    return this.svc.source?.messages(chatId, n) ?? Promise.resolve([]);
  }

  private async run(f: Effect): Promise<void> {
    const src = this.svc.source;
    try {
      switch (f.t) {
        case 'later':
          setTimeout(() => this.dispatch(f.action), f.ms);
          return;
        case 'loadThread':
          if (src) this.dispatch({ t: 'thread', chatId: f.chatId, messages: await src.messages(f.chatId, 40) });
          return;
        case 'loadOlder':
          if (src) this.dispatch({ t: 'thread', chatId: f.chatId, messages: await src.messages(f.chatId, 30, f.before), older: true });
          return;
        case 'send':
          if (!src) return;
          try {
            this.dispatch({ t: 'sent', chatId: f.chatId, message: await src.send(f.chatId, f.text) });
          } catch (e) {
            console.warn('[messenger] send failed', e);
            this.dispatch({ t: 'sendFailed', chatId: f.chatId });
          }
          return;
        case 'react':
          await src?.react(f.chatId, f.messageId, f.emoji);
          return;
        case 'markRead':
          await src?.markRead(f.chatId);
          return;
        case 'micStart':
          return this.micStart(f.reqId);
        case 'micStop':
          if (f.reqId !== this.activeReq) return;
          this.activeReq = 0;
          await this.svc.mic?.(false);
          this.svc.voice?.stop(f.cancel);
          return;
        case 'drafts': {
          const chat = chatById(this.state, f.chatId);
          const drafts = this.svc.ai ? await this.svc.ai.drafts(chat?.title ?? '', await this.history(f.chatId)).catch(() => null) : null;
          this.dispatch({ t: 'drafts', chatId: f.chatId, drafts });
          return;
        }
        case 'write': {
          const chat = chatById(this.state, f.chatId);
          const text = this.svc.ai ? await this.svc.ai.write(chat?.title ?? '', await this.history(f.chatId), f.said).catch(() => null) : null;
          this.dispatch({ t: 'written', reqId: f.reqId, text });
          return;
        }
        case 'catchup': {
          const chat = chatById(this.state, f.chatId);
          const n = Math.min(80, Math.max(20, chat?.unread ?? 20));
          const summary = this.svc.ai ? await this.svc.ai.catchup(chat?.title ?? '', await this.history(f.chatId, n)).catch(() => null) : null;
          this.dispatch({ t: 'catchup', chatId: f.chatId, summary });
          return;
        }
        case 'digest': {
          if (!src || !this.svc.ai) return this.dispatch({ t: 'digest', items: [] });
          const channels = this.state.chats.filter((c) => c.kind === 'channel').slice(0, 10);
          const posts = await Promise.all(channels.map(async (c) => ({ chatId: c.id, title: c.title, posts: await src.messages(c.id, 10).catch(() => []) })));
          const items = await this.svc.ai.digest(posts).catch(() => channels.map((c) => ({ chatId: c.id, title: c.title, line: c.lastText })));
          this.dispatch({ t: 'digest', items });
          return;
        }
        case 'pickEmoji': {
          const emoji = this.svc.ai ? await this.svc.ai.emoji(f.said, f.choices).catch(() => null) : null;
          this.dispatch({ t: 'emojiPicked', reqId: f.reqId, emoji: emoji && f.choices.includes(emoji) ? emoji : null });
          return;
        }
        case 'translate': {
          const m = this.state.thread?.messages.find((x) => x.id === f.messageId);
          const text = m && this.svc.ai ? await this.svc.ai.translate(m.text).catch(() => null) : null;
          this.dispatch({ t: 'translated', messageId: f.messageId, text });
          return;
        }
        case 'photo':
          return this.showPhoto(f.chatId, f.messageId);
        case 'playVoice':
          await this.svc.playVoice?.(f.chatId, f.messageId);
          return;
        case 'openSetup':
          this.svc.openSetup?.();
          return;
        case 'exit':
          this.svc.exit?.();
          return;
      }
    } catch (e) {
      console.warn(`[messenger] effect ${f.t} failed`, e);
    }
  }

  private async micStart(reqId: number): Promise<void> {
    const voice = this.svc.voice;
    if (!voice) return this.dispatch({ t: 'micFailed', reqId });
    this.activeReq = reqId;
    try {
      await voice.start(
        (final, interim) => this.dispatch({ t: 'partial', reqId, final, interim }),
        (text) => this.dispatch({ t: 'heard', reqId, text }),
        () => this.dispatch({ t: 'micFailed', reqId }),
      );
      if (this.activeReq === reqId) await this.svc.mic?.(true);
    } catch {
      this.dispatch({ t: 'micFailed', reqId });
    }
  }

  private async showPhoto(chatId: string, messageId: string): Promise<void> {
    // The viewer fills the lens; the gallery keeps the right half for who, when and the caption.
    const inGallery = this.state.gallery?.messageId === messageId;
    const current = (): boolean => (inGallery ? this.state.gallery?.messageId : this.state.photo?.messageId) === messageId;
    const blob = await this.svc.source?.media?.(chatId, messageId).catch(() => null);
    if (!current()) return;
    if (!blob || !this.svc.photoTiles) return this.dispatch({ t: 'photo', messageId, ok: false });
    const tiles = await this.svc.photoTiles(blob, inGallery ? GALLERY_PHOTO : undefined).catch(() => null);
    if (!current()) return;
    if (!tiles) return this.dispatch({ t: 'photo', messageId, ok: false });
    this.dispatch({ t: 'photo', messageId, ok: true });
    for (let i = 0; i < tiles.length; i++) {
      if (!current()) return;
      const tile = tiles[i];
      if (!tile) continue;
      let ok = await this.drawer.image(10 + i, `tile${i}`, tile);
      if (!ok) ok = await this.drawer.image(10 + i, `tile${i}`, tile); // sendFailed under load: one retry
    }
  }
}
