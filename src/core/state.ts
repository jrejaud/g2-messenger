// The lens state machine: a pure reducer. Gestures, source events and async results come in as
// actions; the reducer returns the next state plus effects for the app shell to run.
import type { Chat, Message, SourceKind } from './types';
import { hasGlyph } from './text';
import { SCROLL_LINES, THREAD_ROWS, threadLineOwners, threadLines, threadWindow } from './thread-lines';

export type Screen =
  | 'connect' | 'inbox' | 'thread' | 'actions' | 'quick' | 'react' | 'listening' | 'confirm'
  | 'catchup' | 'digest' | 'standby' | 'banner' | 'bannerMenu' | 'photo' | 'gallery';

export type Gesture = 'up' | 'down' | 'tap' | 'double' | 'hold' | 'release';
export type Conn = 'none' | 'connecting' | 'online' | 'offline';
export type ActionId = 'quick' | 'react' | 'photo' | 'gallery' | 'voice' | 'translate';
/** What a tapped banner offers (Jordan, 2026-11-29): react, a voice reply, or open the chat. */
export type BannerItem = 'react' | 'reply' | 'open';

export const PAGE = 5;
export const BUSY_GROUP = 8;
export const BANNER_MS = 30_000; // Jordan, 2026-11-25: 8 s was too short to react on the real glasses
export const MIN_HOLD_MS = 600;
export const MAX_HOLD_MS = 60_000;

export const REACTIONS: { emoji: string; word: string }[] = [
  { emoji: '❤', word: 'heart' },
  { emoji: '👍', word: 'like' },
  { emoji: '😂', word: 'haha' },
  { emoji: '😢', word: 'sad' },
  { emoji: '🙏', word: 'thanks' },
  { emoji: '🔥', word: 'fire' },
];

export const MENU = { standby: 1, chosen: 2, channels: 3, switchApp: 4, markAll: 5, allChats: 6, groups: 7, messages: 8 } as const;

export interface Thread {
  chatId: string;
  messages: Message[];
  /** Lines scrolled up from the newest (0 = the newest at the bottom). No per-message cursor (Jordan, 2026-11-26). */
  back: number;
  loading: boolean;
  /** No older messages to fetch. */
  complete: boolean;
  status?: 'sending' | 'sent' | 'failed' | 'reacted' | 'translating';
  origin: 'inbox' | 'digest' | 'standby' | 'catchup';
  translated: Record<string, string>;
  /** Older pages fetched only to learn whether the chat has photos (for the Gallery action). */
  probes?: number;
}

/** The photo gallery of the open thread (Jordan, 2026-11-27). seeking: an older page was asked for to go on past
 *  the oldest loaded photo. */
export interface Gallery {
  chatId: string;
  messageId: string;
  status: 'loading' | 'shown' | 'failed';
  seeking?: boolean;
}

export interface Dictation {
  chatId: string;
  reqId: number;
  startedAt: number;
  final: string;
  interim: string;
  phase: 'listening' | 'finishing' | 'writing' | 'choosing' | 'picked' | 'empty' | 'failed';
  /** reply: send what was said; intent: the AI writes the message from it. */
  mode: 'reply' | 'intent' | 'react';
  /** For a spoken reaction: the message it goes on, and where to land after (Jordan, 2026-11-25). */
  reactTo?: { messageId: string; chatId: string; back: 'actions' | 'standby' };
  /**
   * phase picked: the emoji a spoken reaction landed on, waiting for a tap before it is sent (Jordan, 2026-11-26:
   * "cat" went out as 😍 with no chance to stop it). word: the words named it; ai: the nearest the AI could find.
   */
  picked?: string;
  pickedBy?: 'word' | 'ai';
  /** Focused button on the picked screen: 0 Send, 1 Say it again, 2 Back. */
  pickCursor?: number;
  back: Screen;
}

export interface State {
  now: number;
  conn: Conn;
  source?: SourceKind;
  hasAi: boolean;
  hasVoice: boolean;
  chats: Chat[];
  chosenOnly: boolean;
  /** Which inbox list shows: Messages (DMs and close groups) or Groups (every other group and channel). */
  list: 'messages' | 'groups';
  screen: Screen;
  inboxCursor: number;
  thread?: Thread;
  actions?: { cursor: number; items: ActionId[]; messageId: string };
  quick?: { cursor: number; drafts: string[]; loading: boolean; failed?: boolean };
  /** back: where double tap returns (the actions list, or Standby when it came from a banner). */
  react?: { cursor: number; messageId: string; chatId: string; quote?: Message; back: "actions" | "standby" };
  /** A brief confirmation over the dark Standby lens ("❤ sent"), cleared by a timer. */
  flash?: { text: string; seq: number };
  /** Emoji the lens font can draw, from VOICE_EMOJI (set by the app; the reducer stays free of font tables). */
  emojiChoices?: string[];
  dictation?: Dictation;
  confirm?: { cursor: number; text: string; chatId: string; back: Screen };
  catchup?: { chatId: string; summary?: string; cursor: number; failed?: boolean };
  digest?: { cursor: number; items: { chatId: string; title: string; line: string }[]; loading: boolean };
  banner?: { chat: Chat; message: Message; seq: number; shownAt: number };
  /** The React / Reply screen a tap on the banner opens; double tap closes it to Standby. */
  bannerMenu?: { chat: Chat; message: Message; cursor: number; items: BannerItem[] };
  photo?: { chatId: string; messageId: string; status: 'loading' | 'shown' | 'failed' };
  gallery?: Gallery;
  nextReq: number;
}

export type Action =
  | { t: 'gesture'; g: Gesture }
  | { t: 'menu'; id: number }
  | { t: 'tick'; now: number }
  | { t: 'conn'; conn: Conn; source?: SourceKind; hasAi?: boolean; hasVoice?: boolean }
  | { t: 'chats'; chats: Chat[] }
  | { t: 'thread'; chatId: string; messages: Message[]; older?: boolean }
  | { t: 'incoming'; chat: Chat; message: Message }
  | { t: 'partial'; reqId: number; final: string; interim: string }
  | { t: 'heard'; reqId: number; text: string }
  | { t: 'micFailed'; reqId: number }
  | { t: 'drafts'; chatId: string; drafts: string[] | null }
  | { t: 'written'; reqId: number; text: string | null }
  | { t: 'emojiPicked'; reqId: number; emoji: string | null }
  | { t: 'catchup'; chatId: string; summary: string | null }
  | { t: 'digest'; items: { chatId: string; title: string; line: string }[] }
  | { t: 'translated'; messageId: string; text: string | null }
  | { t: 'sent'; chatId: string; message: Message }
  | { t: 'sendFailed'; chatId: string }
  | { t: 'photo'; messageId: string; ok: boolean }
  | { t: "bannerTimeout"; seq: number }
  | { t: "flashClear"; seq: number };

export type Effect =
  | { t: 'loadThread'; chatId: string }
  | { t: 'loadOlder'; chatId: string; before: string }
  | { t: 'send'; chatId: string; text: string }
  | { t: 'react'; chatId: string; messageId: string; emoji: string }
  | { t: 'markRead'; chatId: string }
  | { t: 'micStart'; reqId: number }
  | { t: 'micStop'; reqId: number; cancel: boolean }
  | { t: 'drafts'; chatId: string }
  | { t: 'write'; reqId: number; chatId: string; said: string }
  | { t: 'pickEmoji'; reqId: number; said: string; choices: string[] }
  | { t: 'catchup'; chatId: string }
  | { t: 'digest' }
  | { t: 'translate'; chatId: string; messageId: string }
  | { t: 'photo'; chatId: string; messageId: string }
  | { t: 'playVoice'; chatId: string; messageId: string }
  | { t: 'openSetup' }
  | { t: 'later'; ms: number; action: Action }
  | { t: 'exit' };

export const initialState = (now: number): State => ({
  now,
  // Only emoji the lens font can draw (the flash shows the one that was sent).
  emojiChoices: VOICE_EMOJI.filter((e) => [...e].every((c) => hasGlyph(c.codePointAt(0) ?? 0))),
  conn: 'none',
  hasAi: false,
  hasVoice: false,
  chats: [],
  chosenOnly: false,
  list: 'messages',
  screen: 'connect',
  inboxCursor: 0,
  nextReq: 1,
});

// ---------- derived ----------

export const sortChats = (chats: Chat[]): Chat[] =>
  [...chats].sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || b.lastAt - a.lastAt);

/** Messages holds the DMs and the groups marked close; Groups holds every other group and channel, kept out of the
 *  way (Jordan, 2026-11-27). */
export const inMessages = (c: Chat): boolean => c.kind === 'dm' || (c.kind === 'group' && !!c.close);

/** The chats the inbox shows: the current list, chosen ones only when filtered. Channels sit under Groups. */
export const inboxChats = (s: State): Chat[] =>
  s.chats.filter((c) => (s.list === 'groups' ? !inMessages(c) : inMessages(c)) && (!s.chosenOnly || c.chosen));

export const channelChats = (s: State): Chat[] => s.chats.filter((c) => c.kind === 'channel');

export const chatById = (s: State, id: string): Chat | undefined => s.chats.find((c) => c.id === id);

/** What a tap, a quick reply or "heart it" acts on: the latest message the other person sent (Jordan, 2026-11-26:
 *  "quick reply should only work on the latest message another person sent in the chat"). */
export const selectedMessage = (s: State): Message | undefined => s.thread?.messages.findLast((m) => !m.mine);

export const isPhoto = (m: Message): boolean => m.kind === 'photo';

/** Older pages a thread fetches, at most, to find out whether the chat has photos at all. */
export const PHOTO_PROBES = 3;

/** The photo the gallery opens on: the newest one in the thread's current view, else the one nearest to it. */
export function galleryStart(s: State): Message | undefined {
  const t = s.thread;
  if (!t) return undefined;
  const owners = threadLineOwners(s);
  const w = threadWindow(owners.length, t.back);
  const bottom = w.top + THREAD_ROWS - 1;
  let best: { m: Message; d: number } | undefined;
  t.messages.forEach((m, i) => {
    if (!isPhoto(m)) return;
    const first = owners.indexOf(i);
    const last = owners.lastIndexOf(i);
    if (first < 0) return;
    const d = last < w.top ? w.top - last : first > bottom ? first - bottom : 0;
    // Ties go to the newer photo (later in the list).
    if (!best || d <= best.d) best = { m, d };
  });
  return best?.m;
}

/** Photos of the open thread, oldest first, and where the gallery's photo sits among them. */
export function galleryPhotos(s: State): { photos: Message[]; index: number } {
  const photos = s.thread?.messages.filter(isPhoto) ?? [];
  return { photos, index: photos.findIndex((m) => m.id === s.gallery?.messageId) };
}

export function actionItems(s: State, m: Message): ActionId[] {
  const items: ActionId[] = [];
  if (s.hasAi) items.push('quick');
  items.push('react');
  if (m.kind === 'photo') items.push('photo');
  if (s.thread?.messages.some(isPhoto)) items.push('gallery');
  if (m.kind === 'voice') items.push('voice');
  if (s.hasAi && !m.mine && m.text.trim()) items.push('translate');
  return items;
}

export function menuItems(s: State): { id: number; label: string }[] {
  if (s.conn === 'none') return [];
  const items: { id: number; label: string }[] = [{ id: MENU.standby, label: 'Standby' }];
  items.push(s.list === 'groups' ? { id: MENU.messages, label: 'Messages' } : { id: MENU.groups, label: 'Groups' });
  items.push(s.chosenOnly ? { id: MENU.allChats, label: 'All chats' } : { id: MENU.chosen, label: 'Chosen chats only' });
  if (s.hasAi && s.source !== 'beeper' && channelChats(s).length) items.push({ id: MENU.channels, label: 'Channels' });
  items.push({ id: MENU.markAll, label: 'Mark all read' });
  items.push({ id: MENU.switchApp, label: 'Switch chat app' });
  return items;
}

/** Whether a new message should pop up as a banner in Standby. A chat the wearer picked beats its mute in the
 *  source app (Jordan, 2026-11-26: picking a chat is the louder, more specific choice). */
export const notifies = (s: State, chat: Chat, m: Message): boolean =>
  !m.mine && (!chat.muted || !!chat.chosen) && chat.kind !== 'channel' && (!s.chosenOnly || !!chat.chosen);

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

// ---------- reducer ----------

type R = [State, Effect[]];
const same = (s: State): R => [s, []];

export function reduce(s: State, a: Action): R {
  switch (a.t) {
    case 'tick':
      return same({ ...s, now: a.now });
    case 'conn': {
      const next: State = {
        ...s,
        conn: a.conn,
        source: a.source ?? s.source,
        hasAi: a.hasAi ?? s.hasAi,
        hasVoice: a.hasVoice ?? s.hasVoice,
      };
      if (a.conn === 'none') return same({ ...next, screen: 'connect', thread: undefined, chats: [] });
      if (s.screen === 'connect' && (a.conn === 'online' || a.conn === 'connecting')) return same({ ...next, screen: 'inbox' });
      return same(next);
    }
    case 'chats': {
      const chats = sortChats(a.chats);
      const n = inboxChats({ ...s, chats }).length;
      return same({ ...s, chats, inboxCursor: clamp(s.inboxCursor, 0, Math.max(0, n - 1)) });
    }
    case 'thread': {
      const t = s.thread;
      if (!t || t.chatId !== a.chatId) return same(s);
      if (a.older) {
        const known = new Set(t.messages.map((m) => m.id));
        const older = a.messages.filter((m) => !known.has(m.id));
        // `back` counts from the newest line, so lines added above leave the view where it was.
        const next: State = { ...s, thread: { ...t, messages: [...older, ...t.messages], loading: false, complete: older.length === 0 } };
        if (s.gallery?.seeking && s.gallery.chatId === a.chatId) return seekOlder(next);
        return probePhotos(next);
      }
      return probePhotos({ ...s, thread: { ...t, messages: a.messages, back: 0, loading: false, probes: 0 } });
    }
    case 'incoming':
      return incoming(s, a.chat, a.message);
    case "flashClear":
      return s.flash?.seq === a.seq ? same({ ...s, flash: undefined }) : same(s);
    case "bannerTimeout":
      if (s.screen === 'banner' && s.banner?.seq === a.seq) return same({ ...s, screen: 'standby', banner: undefined });
      return same(s);
    case 'sent': {
      const t = s.thread;
      if (!t || t.chatId !== a.chatId) return same(s);
      const messages = t.messages.some((m) => m.id === a.message.id) ? t.messages : [...t.messages, a.message];
      return same({ ...s, thread: { ...t, messages, back: 0, status: 'sent' } });
    }
    case 'sendFailed':
      return s.thread?.chatId === a.chatId ? same({ ...s, thread: { ...s.thread, status: 'failed' } }) : same(s);
    case 'drafts':
      if (!s.quick) return same(s);
      return same({ ...s, quick: { ...s.quick, drafts: a.drafts ?? [], loading: false, failed: !a.drafts } });
    case 'catchup':
      if (s.catchup?.chatId !== a.chatId) return same(s);
      return same({ ...s, catchup: { ...s.catchup, summary: a.summary ?? undefined, failed: !a.summary } });
    case 'digest':
      return same({ ...s, digest: { cursor: 0, items: a.items, loading: false } });
    case 'translated': {
      const t = s.thread;
      if (!t) return same(s);
      const translated = a.text ? { ...t.translated, [a.messageId]: a.text } : t.translated;
      return same({ ...s, thread: { ...t, translated, status: a.text ? undefined : 'failed' } });
    }
    case 'photo':
      if (s.gallery?.messageId === a.messageId) return same({ ...s, gallery: { ...s.gallery, status: a.ok ? 'shown' : 'failed' } });
      if (s.photo?.messageId !== a.messageId) return same(s);
      return same({ ...s, photo: { ...s.photo, status: a.ok ? 'shown' : 'failed' } });
    case 'partial':
      if (s.dictation?.reqId !== a.reqId) return same(s);
      return same({ ...s, dictation: { ...s.dictation, final: a.final, interim: a.interim } });
    case 'heard':
      return heard(s, a.reqId, a.text);
    case 'micFailed':
      if (s.dictation?.reqId !== a.reqId) return same(s);
      return same({ ...s, dictation: { ...s.dictation, phase: 'failed' } });
    case 'emojiPicked': {
      const d = s.dictation;
      if (d?.reqId !== a.reqId || !d.reactTo) return same(s);
      if (!a.emoji) return same({ ...s, dictation: { ...d, phase: 'failed' } });
      return same(pick(s, d, a.emoji, 'ai'));
    }
    case 'written': {
      const d = s.dictation;
      if (d?.reqId !== a.reqId) return same(s);
      if (!a.text) return same({ ...s, dictation: { ...d, phase: 'failed' } });
      return same({ ...s, screen: 'confirm', confirm: { cursor: 0, text: a.text, chatId: d.chatId, back: d.back }, dictation: undefined });
    }
    case 'menu':
      return menu(s, a.id);
    case 'gesture':
      return gesture(s, a.g);
  }
}

/** A chat's first pages may hold no photo while older ones do: fetch a few older pages so Gallery can be offered. */
function probePhotos(s: State): R {
  const t = s.thread;
  const first = t?.messages[0];
  if (!t || !first || t.complete || t.loading || t.messages.some(isPhoto) || (t.probes ?? 0) >= PHOTO_PROBES) return same(refreshActions(s));
  return [{ ...s, thread: { ...t, loading: true, probes: (t.probes ?? 0) + 1 } }, [{ t: 'loadOlder', chatId: t.chatId, before: first.id }]];
}

/** The actions list follows the thread: Gallery appears once a probe finds the chat's first photo. */
function refreshActions(s: State): State {
  const m = s.actions && s.thread?.messages.find((x) => x.id === s.actions!.messageId);
  return m && s.actions ? { ...s, actions: { ...s.actions, items: actionItems(s, m) } } : s;
}

function showGalleryPhoto(s: State, m: Message, seeking = false): R {
  const gallery: Gallery = { chatId: m.chatId, messageId: m.id, status: 'loading', seeking };
  return [{ ...s, screen: 'gallery', gallery, actions: undefined }, [{ t: 'photo', chatId: m.chatId, messageId: m.id }]];
}

/** An older page landed while the gallery was waiting to go past its oldest photo. */
function seekOlder(s: State): R {
  const t = s.thread!;
  const g = s.gallery!;
  const { photos, index } = galleryPhotos(s);
  const prev = index > 0 ? photos[index - 1] : undefined;
  if (prev) return showGalleryPhoto(s, prev);
  const first = t.messages[0];
  if (!t.complete && first) return [{ ...s, thread: { ...t, loading: true } }, [{ t: 'loadOlder', chatId: t.chatId, before: first.id }]];
  return same({ ...s, gallery: { ...g, seeking: false } });
}

function galleryGesture(s: State, g: Gesture): R {
  const t = s.thread;
  const gal = s.gallery;
  if (!t || !gal) return same({ ...s, screen: t ? 'thread' : 'inbox', gallery: undefined });
  const { photos, index } = galleryPhotos(s);
  switch (g) {
    case 'up': {
      const prev = index > 0 ? photos[index - 1] : undefined;
      if (prev) return showGalleryPhoto(s, prev);
      const first = t.messages[0];
      if (t.complete || t.loading || !first) return same(s);
      return [{ ...s, gallery: { ...gal, seeking: true }, thread: { ...t, loading: true } }, [{ t: 'loadOlder', chatId: t.chatId, before: first.id }]];
    }
    case 'down': {
      const next = photos[index + 1];
      return next ? showGalleryPhoto(s, next) : same(s);
    }
    case 'double':
      // Back to the thread exactly where it was scrolled.
      return same({ ...s, screen: 'thread', gallery: undefined });
    default:
      return same(s);
  }
}

function incoming(s: State, chat: Chat, m: Message): R {
  const others = s.chats.filter((c) => c.id !== chat.id);
  const isOpen = s.thread?.chatId === chat.id;
  const merged: Chat = isOpen && ['thread', 'actions', 'react', 'quick', 'gallery'].includes(s.screen) ? { ...chat, unread: 0 } : chat;
  let next: State = { ...s, chats: sortChats([merged, ...others]) };
  const fx: Effect[] = [];
  if (isOpen && s.thread && !s.thread.messages.some((x) => x.id === m.id)) {
    const t = s.thread;
    const messages = [...t.messages, m];
    // At the newest line the view follows the new message; scrolled up, it stays on what was being read.
    const added = t.back > 0 ? threadLines({ ...next, thread: { ...t, messages } }).length - threadLines(s).length : 0;
    next = { ...next, thread: { ...t, messages, back: t.back + added } };
    if (merged.unread === 0 && !m.mine) fx.push({ t: 'markRead', chatId: chat.id });
  }
  // Keep the inbox cursor on the same chat while the list re-sorts.
  if (s.screen === 'inbox') {
    const before = inboxChats(s)[s.inboxCursor]?.id;
    const idx = inboxChats(next).findIndex((c) => c.id === before);
    if (idx >= 0) next = { ...next, inboxCursor: idx };
  }
  if ((s.screen === 'standby' || s.screen === 'banner') && notifies(s, chat, m)) {
    const seq = (s.banner?.seq ?? 0) + 1;
    next = { ...next, screen: "banner", banner: { chat, message: m, seq, shownAt: s.now } };
    fx.push({ t: 'later', ms: BANNER_MS, action: { t: 'bannerTimeout', seq } });
  }
  return [next, fx];
}

function openThread(s: State, chatId: string, origin: Thread['origin']): R {
  const chat = chatById(s, chatId);
  const chats = s.chats.map((c) => (c.id === chatId ? { ...c, unread: 0 } : c));
  const thread: Thread = { chatId, messages: [], back: 0, loading: true, complete: false, origin, translated: {} };
  const fx: Effect[] = [{ t: 'loadThread', chatId }];
  if (chat && chat.unread > 0) fx.push({ t: 'markRead', chatId });
  return [{ ...s, chats, screen: 'thread', thread, actions: undefined, react: undefined, quick: undefined }, fx];
}

function startListening(s: State, chatId: string, mode: Dictation['mode'], back: Screen): R {
  if (s.conn !== 'online' || !s.hasVoice) return same(s);
  const reqId = s.nextReq;
  const dictation: Dictation = { chatId, reqId, startedAt: s.now, final: '', interim: '', phase: 'listening', mode, back };
  return [{ ...s, nextReq: reqId + 1, screen: 'listening', dictation }, [{ t: 'micStart', reqId }, { t: 'later', ms: MAX_HOLD_MS, action: { t: 'gesture', g: 'release' } }]];
}

const VOICE_REACTION = /^(?:(heart|love|like|thumbs up|haha|lol|sad|thanks|thank you|fire)\s*(?:it|that|this)?)[.!]?$/i;
const REACTION_WORD: Record<string, string> = {
  heart: '❤', love: '❤', like: '👍', 'thumbs up': '👍', haha: '😂', lol: '😂', sad: '😢', thanks: '🙏', 'thank you': '🙏', fire: '🔥',
};

/** "heart it" / "thumbs up" said while a message is selected reacts instead of replying. */
export function voiceReaction(text: string): string | null {
  const m = VOICE_REACTION.exec(text.trim());
  return m?.[1] ? (REACTION_WORD[m[1].toLowerCase()] ?? null) : null;
}

/**
 * Emoji a spoken reaction can land on: all in Telegram's default reaction set and (filtered by the caller) in the
 * lens font. The AI picks from these; plain words map without it.
 */
export const VOICE_EMOJI = ['❤', '👍', '👎', '😂', '🤣', '🔥', '🙏', '😢', '😭', '🎉', '👏', '😍', '🥰', '🤔', '😁', '😱', '🤯', '💯', '👌', '😎', '😡', '👀', '💔', '🤝', '😴'];

const SPOKEN_EMOJI: [RegExp, string][] = [
  [/\b(heart|love)\b/, '❤'], [/\b(thumbs? up|like|yes|agree)\b/, '👍'], [/\bthumbs? down|dislike\b/, '👎'],
  [/\b(haha|lol|laugh|funny|hilarious)\b/, '😂'], [/\bfire|lit\b/, '🔥'], [/\b(thanks|thank you|pray|please)\b/, '🙏'],
  [/\b(sad|sorry)\b/, '😢'], [/\b(cry|crying)\b/, '😭'], [/\b(party|congrat\w*|celebrate)\b/, '🎉'], [/\b(clap|applause|bravo)\b/, '👏'],
  [/\b(think|thinking|hmm)\b/, '🤔'], [/\b(shock\w*|scream|omg)\b/, '😱'], [/\bmind blown|wow\b/, '🤯'], [/\b(100|hundred)\b/, '💯'],
  [/\b(ok|okay)\b/, '👌'], [/\bcool\b/, '😎'], [/\b(angry|mad)\b/, '😡'], [/\beyes|looking\b/, '👀'], [/\bbroken heart|heartbroken\b/, '💔'],
  [/\b(deal|handshake)\b/, '🤝'], [/\b(sleep\w*|tired)\b/, '😴'],
];

/** A spoken reaction without the AI: an emoji said outright, or a common word ("thumbs up", "hilarious"). */
export function emojiFromSpeech(text: string, allowed: readonly string[] = VOICE_EMOJI): string | null {
  for (const ch of text) if (allowed.includes(ch)) return ch;
  const t = text.toLowerCase();
  // Longest phrases first so "broken heart" is not read as "heart".
  for (const [re, e] of [...SPOKEN_EMOJI].sort((a, b) => b[0].source.length - a[0].source.length)) if (re.test(t) && allowed.includes(e)) return e;
  return null;
}

function finishReaction(s: State, to: NonNullable<Dictation['reactTo']>, emoji: string): R {
  const fx: Effect[] = [{ t: 'react', chatId: to.chatId, messageId: to.messageId, emoji }];
  const t = s.thread;
  if (to.back === 'standby' || !t) {
    const seq = (s.flash?.seq ?? 0) + 1;
    return [
      { ...s, screen: 'standby', react: undefined, dictation: undefined, flash: { text: `${emoji} sent`, seq } },
      [...fx, { t: 'later', ms: FLASH_MS, action: { t: 'flashClear', seq } }],
    ];
  }
  const messages = t.messages.map((m) => (m.id === to.messageId ? { ...m, reactions: [...(m.reactions ?? []), emoji] } : m));
  return [{ ...s, screen: 'thread', react: undefined, actions: undefined, dictation: undefined, thread: { ...t, messages, status: 'reacted' } }, fx];
}

/** A spoken reaction waits on the lens for a tap; nothing is sent yet. */
const pick = (s: State, d: Dictation, emoji: string, by: 'word' | 'ai', final = d.final): State => ({
  ...s,
  dictation: { ...d, final, interim: '', phase: 'picked', picked: emoji, pickedBy: by, pickCursor: 0 },
});

/** Listen again for the same dictation, keeping what a reaction goes on. */
function relisten(s: State, d: Dictation): R {
  const backTo = { ...s, screen: d.back, dictation: undefined };
  const [n, fx] = startListening(backTo, d.chatId, d.mode, d.back);
  if (!n.dictation || !d.reactTo) return [n, fx];
  return [{ ...n, dictation: { ...n.dictation, reactTo: d.reactTo } }, fx];
}

function heard(s: State, reqId: number, text: string): R {
  const d = s.dictation;
  if (d?.reqId !== reqId) return same(s);
  const said = text.trim();
  if (!said) return same({ ...s, dictation: { ...d, phase: 'empty' } });
  if (d.mode === 'react' && d.reactTo) {
    const emoji = emojiFromSpeech(said, s.emojiChoices ?? VOICE_EMOJI);
    if (emoji) return same(pick(s, d, emoji, 'word', said));
    if (!s.hasAi) return same({ ...s, dictation: { ...d, final: said, phase: 'failed' } });
    return [
      { ...s, dictation: { ...d, final: said, interim: '', phase: 'choosing' } },
      [{ t: 'pickEmoji', reqId, said, choices: [...(s.emojiChoices ?? VOICE_EMOJI)] }],
    ];
  }
  const target = d.back === 'thread' || d.back === 'actions' ? selectedMessage(s) : undefined;
  const emoji = voiceReaction(said);
  if (emoji && target && s.thread) {
    // Confirmed like any spoken reaction; double tap there returns to the thread.
    const reactTo = { messageId: target.id, chatId: d.chatId, back: 'actions' as const };
    return same(pick(s, { ...d, mode: 'react', reactTo }, emoji, 'word', said));
  }
  if (d.mode === 'intent') {
    return [{ ...s, dictation: { ...d, final: said, interim: '', phase: 'writing' } }, [{ t: 'write', reqId, chatId: d.chatId, said }]];
  }
  return same({ ...s, screen: 'confirm', confirm: { cursor: 0, text: said, chatId: d.chatId, back: d.back }, dictation: undefined });
}

function menu(s: State, id: number): R {
  switch (id) {
    case MENU.standby:
      return same({ ...s, screen: 'standby', banner: undefined });
    case MENU.chosen:
      return same({ ...s, chosenOnly: true, inboxCursor: 0, screen: s.screen === 'standby' ? 'standby' : 'inbox' });
    case MENU.allChats:
      return same({ ...s, chosenOnly: false, inboxCursor: 0, screen: s.screen === 'standby' ? 'standby' : 'inbox' });
    case MENU.groups:
    case MENU.messages: {
      // From Standby the list switches quietly; anywhere else the inbox opens on the list picked.
      const list = id === MENU.groups ? 'groups' : 'messages';
      const screen: Screen = s.screen === 'standby' ? 'standby' : 'inbox';
      return same({ ...s, list, inboxCursor: 0, screen, ...(screen === 'inbox' ? { thread: undefined } : {}) });
    }
    case MENU.channels:
      return [{ ...s, screen: 'digest', digest: { cursor: 0, items: [], loading: true } }, [{ t: 'digest' }]];
    case MENU.markAll: {
      const unread = s.chats.filter((c) => c.unread > 0);
      return [{ ...s, chats: s.chats.map((c) => ({ ...c, unread: 0 })) }, unread.map((c) => ({ t: 'markRead', chatId: c.id }) as Effect)];
    }
    case MENU.switchApp:
      return [{ ...s, conn: 'none', screen: 'connect', thread: undefined, chats: [] }, [{ t: 'openSetup' }]];
    default:
      return same(s);
  }
}

function backFromThread(s: State): R {
  const origin = s.thread?.origin ?? 'inbox';
  if (origin === 'digest' && s.digest) return same({ ...s, screen: 'digest', thread: undefined });
  if (origin === 'standby') return same({ ...s, screen: 'standby', thread: undefined });
  return same({ ...s, screen: 'inbox', thread: undefined });
}

function gesture(s: State, g: Gesture): R {
  // Releases outside a dictation are noise (the firmware sends one after every hold).
  if (g === 'release' && s.screen !== 'listening') return same(s);
  switch (s.screen) {
    case 'connect':
      return same(s);
    case 'standby':
      if (g === 'double' || g === 'tap') return same({ ...s, screen: 'inbox' });
      return same(s);
    case 'banner': {
      const b = s.banner;
      if (!b) return same({ ...s, screen: 'standby' });
      // Jordan, 2026-11-29: tap opens React / Reply, hold records a voice reply, double tap (the G2's undo) dismisses.
      if (g === 'tap') {
        const items: BannerItem[] = ['react', ...(s.hasVoice && s.conn === 'online' ? (['reply'] as const) : []), 'open'];
        return same({ ...s, screen: 'bannerMenu', banner: undefined, bannerMenu: { chat: b.chat, message: b.message, cursor: 0, items } });
      }
      if (g === 'hold') return startListening({ ...s, banner: undefined }, b.chat.id, 'reply', 'standby');
      return same({ ...s, screen: 'standby', banner: undefined });
    }
    case 'bannerMenu':
      return bannerMenuGesture(s, g);
    case 'inbox':
      return inboxGesture(s, g);
    case 'thread':
      return threadGesture(s, g);
    case 'actions':
      return actionsGesture(s, g);
    case 'quick':
      return quickGesture(s, g);
    case 'react':
      return reactGesture(s, g);
    case 'listening':
      return listeningGesture(s, g);
    case 'confirm':
      return confirmGesture(s, g);
    case 'catchup':
      return catchupGesture(s, g);
    case 'digest':
      return digestGesture(s, g);
    case 'photo':
      if (g === 'double' || g === 'tap') return same({ ...s, screen: 'thread', photo: undefined });
      return same(s);
    case 'gallery':
      return galleryGesture(s, g);
  }
}

function bannerMenuGesture(s: State, g: Gesture): R {
  const bm = s.bannerMenu;
  if (!bm) return same({ ...s, screen: 'standby' });
  const closed: State = { ...s, bannerMenu: undefined };
  switch (g) {
    case 'up':
    case 'down':
      return same({ ...s, bannerMenu: { ...bm, cursor: clamp(bm.cursor + (g === 'up' ? -1 : 1), 0, bm.items.length - 1) } });
    case 'double':
      return same({ ...closed, screen: 'standby' });
    case 'hold':
      return startListening(closed, bm.chat.id, 'reply', 'standby');
    case 'tap':
      switch (bm.items[bm.cursor]) {
        case 'react':
          return same({ ...closed, screen: 'react', react: { cursor: 0, messageId: bm.message.id, chatId: bm.chat.id, quote: bm.message, back: 'standby' } });
        case 'reply':
          return startListening(closed, bm.chat.id, 'reply', 'standby');
        case 'open':
          return openThread(closed, bm.chat.id, 'standby');
        default:
          return same(s);
      }
    default:
      return same(s);
  }
}

function inboxGesture(s: State, g: Gesture): R {
  const list = inboxChats(s);
  const chat = list[s.inboxCursor];
  switch (g) {
    case 'up':
      return same({ ...s, inboxCursor: clamp(s.inboxCursor - 1, 0, Math.max(0, list.length - 1)) });
    case 'down':
      return same({ ...s, inboxCursor: clamp(s.inboxCursor + 1, 0, Math.max(0, list.length - 1)) });
    case 'tap':
      if (!chat) return same(s);
      if (chat.kind === 'group' && chat.unread > BUSY_GROUP && s.hasAi) {
        return [{ ...s, screen: 'catchup', catchup: { chatId: chat.id, cursor: 0 } }, [{ t: 'catchup', chatId: chat.id }]];
      }
      return openThread(s, chat.id, 'inbox');
    case 'hold':
      return chat ? startListening(s, chat.id, 'reply', 'inbox') : same(s);
    case 'double':
      return [s, [{ t: 'exit' }]];
    default:
      return same(s);
  }
}

function threadGesture(s: State, g: Gesture): R {
  const t = s.thread;
  if (!t) return same({ ...s, screen: 'inbox' });
  const total = threadLines(s).length;
  switch (g) {
    case 'up': {
      // A page per swipe (the drawer glides it); clamped so swiping past the oldest line never piles up offset.
      const w = threadWindow(total, t.back + SCROLL_LINES);
      const fx: Effect[] = [];
      let loading = t.loading;
      const first = t.messages[0];
      // The oldest page is in view: fetch the page before it once.
      if (w.top <= SCROLL_LINES && !t.complete && !t.loading && first) {
        fx.push({ t: 'loadOlder', chatId: t.chatId, before: first.id });
        loading = true;
      }
      return [{ ...s, thread: { ...t, back: w.back, loading, status: undefined } }, fx];
    }
    case 'down':
      return same({ ...s, thread: { ...t, back: threadWindow(total, t.back - SCROLL_LINES).back, status: undefined } });
    case 'tap': {
      const m = selectedMessage(s);
      if (!m) return same(s);
      return same({ ...s, screen: 'actions', actions: { cursor: 0, items: actionItems(s, m), messageId: m.id } });
    }
    case 'hold':
      return startListening(s, t.chatId, 'reply', 'thread');
    case 'double':
      return backFromThread(s);
    default:
      return same(s);
  }
}

function actionsGesture(s: State, g: Gesture): R {
  const a = s.actions;
  const t = s.thread;
  if (!a || !t) return same({ ...s, screen: 'thread' });
  const m = t.messages.find((x) => x.id === a.messageId);
  switch (g) {
    case 'up':
      return same({ ...s, actions: { ...a, cursor: clamp(a.cursor - 1, 0, a.items.length - 1) } });
    case 'down':
      return same({ ...s, actions: { ...a, cursor: clamp(a.cursor + 1, 0, a.items.length - 1) } });
    case 'double':
      return same({ ...s, screen: 'thread', actions: undefined });
    case 'hold':
      return startListening(s, t.chatId, 'reply', 'thread');
    case 'tap': {
      if (!m) return same(s);
      switch (a.items[a.cursor]) {
        case 'quick':
          return [{ ...s, screen: 'quick', quick: { cursor: 0, drafts: [], loading: true } }, [{ t: 'drafts', chatId: t.chatId }]];
        case 'react':
          return same({ ...s, screen: "react", react: { cursor: 0, messageId: m.id, chatId: t.chatId, quote: m, back: "actions" } });
        case 'photo':
          return [{ ...s, screen: 'photo', photo: { chatId: t.chatId, messageId: m.id, status: 'loading' } }, [{ t: 'photo', chatId: t.chatId, messageId: m.id }]];
        case 'gallery': {
          const start = galleryStart(s);
          return start ? showGalleryPhoto(s, start) : same(s);
        }
        case 'voice':
          return [{ ...s, screen: 'thread', actions: undefined }, [{ t: 'playVoice', chatId: t.chatId, messageId: m.id }]];
        case 'translate':
          return [{ ...s, screen: 'thread', actions: undefined, thread: { ...t, status: 'translating' } }, [{ t: 'translate', chatId: t.chatId, messageId: m.id }]];
        default:
          return same(s);
      }
    }
    default:
      return same(s);
  }
}

function quickGesture(s: State, g: Gesture): R {
  const q = s.quick;
  const t = s.thread;
  if (!q || !t) return same({ ...s, screen: 'thread' });
  const n = Math.max(1, q.drafts.length);
  switch (g) {
    case 'up':
      return same({ ...s, quick: { ...q, cursor: clamp(q.cursor - 1, 0, n - 1) } });
    case 'down':
      return same({ ...s, quick: { ...q, cursor: clamp(q.cursor + 1, 0, n - 1) } });
    case 'double':
      return same({ ...s, screen: 'actions', quick: undefined });
    case 'hold':
      return startListening(s, t.chatId, 'intent', 'thread');
    case 'tap': {
      const text = q.drafts[q.cursor];
      if (!text) return same(s);
      return same({ ...s, screen: 'confirm', confirm: { cursor: 0, text, chatId: t.chatId, back: 'thread' }, quick: undefined });
    }
    default:
      return same(s);
  }
}

export const FLASH_MS = 1500;

function reactGesture(s: State, g: Gesture): R {
  const r = s.react;
  const t = s.thread;
  if (!r) return same({ ...s, screen: t ? 'thread' : 'standby' });
  const fromBanner = r.back === 'standby' || !t;
  switch (g) {
    case 'up':
      return same({ ...s, react: { ...r, cursor: clamp(r.cursor - 1, 0, REACTIONS.length - 1) } });
    case 'down':
      return same({ ...s, react: { ...r, cursor: clamp(r.cursor + 1, 0, REACTIONS.length - 1) } });
    case 'double':
      return same({ ...s, screen: fromBanner ? 'standby' : 'actions', react: undefined });
    case 'hold': {
      // Say the reaction instead of picking it (Jordan, 2026-11-25). Double tap while listening returns here.
      const [n, fx] = startListening(s, r.chatId, 'react', 'react');
      if (!n.dictation) return [n, fx];
      return [{ ...n, dictation: { ...n.dictation, reactTo: { messageId: r.messageId, chatId: r.chatId, back: fromBanner ? 'standby' : 'actions' } } }, fx];
    }
    case 'tap': {
      const emoji = REACTIONS[r.cursor]?.emoji ?? '❤';
      const fx: Effect[] = [{ t: 'react', chatId: r.chatId, messageId: r.messageId, emoji }];
      if (fromBanner || !t) {
        // Back to the dark lens, with a short confirmation so the wearer knows it went out.
        const seq = (s.flash?.seq ?? 0) + 1;
        return [
          { ...s, screen: 'standby', react: undefined, flash: { text: `${emoji} sent`, seq } },
          [...fx, { t: 'later', ms: FLASH_MS, action: { t: 'flashClear', seq } }],
        ];
      }
      const messages = t.messages.map((m) => (m.id === r.messageId ? { ...m, reactions: [...(m.reactions ?? []), emoji] } : m));
      return [{ ...s, screen: 'thread', react: undefined, actions: undefined, thread: { ...t, messages, status: 'reacted' } }, fx];
    }
    default:
      return same(s);
  }
}

function listeningGesture(s: State, g: Gesture): R {
  const d = s.dictation;
  if (!d) return same({ ...s, screen: 'inbox' });
  const backTo = (x: State): State => ({ ...x, screen: d.back === 'standby' ? 'standby' : d.back, dictation: undefined });
  if (d.phase === 'picked') {
    const cursor = d.pickCursor ?? 0;
    const choice = g === 'tap' ? cursor : g === 'hold' ? 1 : g === 'double' ? 2 : -1;
    if (g === 'up' || g === 'down') return same({ ...s, dictation: { ...d, pickCursor: clamp(cursor + (g === 'up' ? -1 : 1), 0, 2) } });
    if (choice === 0 && d.picked && d.reactTo) return finishReaction(s, d.reactTo, d.picked);
    if (choice === 1) return relisten(s, d);
    if (choice === 2) return same(backTo(s));
    return same(s);
  }
  if (d.phase === 'empty' || d.phase === 'failed') {
    if (g === 'hold') return relisten(s, d);
    if (g === 'tap' || g === 'double') return same(backTo(s));
    return same(s);
  }
  if (d.phase !== 'listening') {
    if (g === 'double') return same(backTo(s));
    return same(s);
  }
  switch (g) {
    case 'release':
    case 'tap':
      if (s.now - d.startedAt < MIN_HOLD_MS) return [backTo(s), [{ t: 'micStop', reqId: d.reqId, cancel: true }]];
      return [{ ...s, dictation: { ...d, phase: 'finishing' } }, [{ t: 'micStop', reqId: d.reqId, cancel: false }]];
    case 'double':
      return [backTo(s), [{ t: 'micStop', reqId: d.reqId, cancel: true }]];
    default:
      return same(s);
  }
}

function confirmGesture(s: State, g: Gesture): R {
  const c = s.confirm;
  if (!c) return same({ ...s, screen: 'inbox' });
  switch (g) {
    case 'up':
      return same({ ...s, confirm: { ...c, cursor: clamp(c.cursor - 1, 0, 2) } });
    case 'down':
      return same({ ...s, confirm: { ...c, cursor: clamp(c.cursor + 1, 0, 2) } });
    case 'double':
      return cancelConfirm(s);
    case 'hold':
      return startListening({ ...s, confirm: undefined }, c.chatId, 'reply', c.back);
    case 'tap':
      if (c.cursor === 0) return send(s, c.chatId, c.text);
      if (c.cursor === 1) return startListening({ ...s, confirm: undefined }, c.chatId, 'reply', c.back);
      return cancelConfirm(s);
    default:
      return same(s);
  }
}

function cancelConfirm(s: State): R {
  const back = s.confirm?.back ?? 'inbox';
  return same({ ...s, screen: back === 'thread' && s.thread ? 'thread' : back, confirm: undefined });
}

function send(s: State, chatId: string, text: string): R {
  const fx: Effect[] = [{ t: 'send', chatId, text }];
  if (s.thread?.chatId === chatId) {
    return [{ ...s, screen: 'thread', confirm: undefined, thread: { ...s.thread, status: 'sending' } }, fx];
  }
  // Replying from the inbox or a banner: open the thread so the wearer sees it land.
  const origin: Thread['origin'] = s.confirm?.back === 'standby' ? 'standby' : 'inbox';
  const [opened, more] = openThread({ ...s, confirm: undefined }, chatId, origin);
  return [{ ...opened, thread: opened.thread ? { ...opened.thread, status: 'sending' } : undefined }, [...fx, ...more]];
}

function catchupGesture(s: State, g: Gesture): R {
  const c = s.catchup;
  if (!c) return same({ ...s, screen: 'inbox' });
  switch (g) {
    case "up":
      return same({ ...s, catchup: { ...c, cursor: 0 } });
    case "down":
      return same({ ...s, catchup: { ...c, cursor: 1 } });
    case 'double':
      return same({ ...s, screen: 'inbox', catchup: undefined });
    case 'hold':
      return startListening({ ...s, catchup: undefined }, c.chatId, 'reply', 'inbox');
    case 'tap':
      if (c.cursor === 0) return openThread({ ...s, catchup: undefined }, c.chatId, 'inbox');
      return startListening({ ...s, catchup: undefined }, c.chatId, 'reply', 'inbox');
    default:
      return same(s);
  }
}

function digestGesture(s: State, g: Gesture): R {
  const d = s.digest;
  if (!d) return same({ ...s, screen: 'inbox' });
  const n = Math.max(1, d.items.length);
  switch (g) {
    case 'up':
      return same({ ...s, digest: { ...d, cursor: clamp(d.cursor - 1, 0, n - 1) } });
    case 'down':
      return same({ ...s, digest: { ...d, cursor: clamp(d.cursor + 1, 0, n - 1) } });
    case 'double':
      return same({ ...s, screen: 'inbox' });
    case 'tap': {
      const it = d.items[d.cursor];
      return it ? openThread(s, it.chatId, 'digest') : same(s);
    }
    default:
      return same(s);
  }
}
