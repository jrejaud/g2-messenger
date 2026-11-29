// State → lens page. Pure: the drawer diffs pages and animates the thread glide.
//
// House rules (even-frontend design-rules.md): header row, brightness for hierarchy, one cursor style
// per screen (▶ glyph in lists, a rounded border on button stacks; a thread has no cursor, it scrolls), no hint
// footers, no drawn dividers, lists PAGE and reading text GLIDES.
import {
  BANNER_MS, PAGE, REACTIONS, actionItems, channelChats, chatById, galleryPhotos, inboxChats, menuItems, selectedMessage,
  type ActionId, type BannerItem, type State,
} from './state';
import { age, clock, dayLabel } from './time';
import { center, clampBytes, fit, lensText, padLeftTo, width, wrap } from './text';
import { THREAD_ROWS, messagePreview, threadLines, threadWindow } from './thread-lines';
import type { Message } from './types';

export { THREAD_ROWS, messagePreview, threadLines };

export const W = 576;
export const H = 288;
export const LINE = 27;
/** The banner shows the message up to this many lines, the last one cut with an ellipsis. */
export const BANNER_LINES = 4;
const BANNER_TEXT_W = 480;

export interface Box {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: number;
  pad?: number;
  border?: number;
  borderColor?: number;
  radius?: number;
  capture?: boolean;
}

export interface ImageBox {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Glide {
  boxId: number;
  /** Identity of the content being scrolled: a glide only animates within the same key. */
  key: string;
  lines: string[];
  rows: number;
  /** Line range of the selected item; the viewport keeps it in view with the least motion. */
  focus: [number, number];
}

export interface Page {
  screen: string;
  boxes: Box[];
  images: ImageBox[];
  menu: { id: number; label: string }[];
  blank?: boolean;
  glide?: Glide;
}

const header = (left: string, right = '', rightColor = 1): Box[] => {
  const boxes: Box[] = [{ id: 1, name: "hdr", x: 6, y: 2, w: right ? 374 : W - 12, h: LINE, text: fit(lensText(left), right ? 368 : 556), color: 2, pad: 0 }];
  if (right) boxes.push({ id: 2, name: "hdr-r", x: 380, y: 2, w: 190, h: LINE, text: padLeftTo(right, 186), color: rightColor, pad: 0 });
  return boxes;
};

export const CURSOR = '▶ ';
export const INDENT = ' '.repeat(Math.max(1, Math.round(width(CURSOR) / Math.max(1, width(' ')))));
const mark = (on: boolean): string => (on ? CURSOR : INDENT);
const DOT = '● ';
const NO_DOT = ' '.repeat(Math.max(1, Math.round(width(DOT) / Math.max(1, width(' ')))));

const offlineTag = (s: State): string => (s.conn === 'offline' ? 'offline' : s.conn === 'connecting' ? 'connecting' : '');

/** First item index on the page holding `cursor`: lists flip a page at a time. */
export const windowStart = (cursor: number, size = PAGE): number => Math.floor(cursor / size) * size;

/** The viewport top that shows [start, end] with the least motion from `prev`. */
export function viewportTop(prev: number | undefined, total: number, rows: number, start: number, end: number): number {
  const maxTop = Math.max(0, total - rows);
  let top = prev === undefined ? maxTop : Math.min(prev, maxTop);
  if (start < top) top = start;
  if (end > top + rows - 1) top = Math.min(start, end - rows + 1);
  return Math.max(0, Math.min(maxTop, top));
}

export function layout(s: State): Page {
  const menu = menuItems(s);
  const page = (screen: string, boxes: Box[], extra: Partial<Page> = {}): Page => ({ screen, boxes: withInput(boxes), images: [], menu, ...extra });

  switch (s.screen) {
    case 'connect':
      return page('connect', [
        ...header('MESSENGER'),
        { id: 3, name: "title", x: 0, y: 70, w: W, h: 35, text: 'No chat app connected', color: 4, pad: 4 },
        {
          id: 4, name: 'body', x: 0, y: 110, w: W, h: 100, color: 3, pad: 4, capture: true,
          text: "Open Messenger on your phone",
        },
      ]);

    case 'standby':
      if (s.flash)
        return page('standby', [{ id: 1, name: 'flash', x: 0, y: 130, w: W, h: 35, text: center(lensText(s.flash.text), 560), color: 2, pad: 4 }]);
      return page('standby', [{ id: 1, name: 'blank', x: 0, y: 0, w: W, h: H, text: ' ', color: 0, capture: true }], { blank: true });

    case 'banner': {
      const b = s.banner;
      if (!b) return page('standby', [{ id: 1, name: 'blank', x: 0, y: 0, w: W, h: H, text: ' ', color: 0, capture: true }], { blank: true });
      // Shaped like the G2's own notification card (Jordan, 2026-11-29; reference: Even Help Center "Notifications"):
      // a thin rounded outline near the top, app name left and time right, the sender, then the message wrapped to
      // BANNER_LINES lines. The card grows with the message; our countdown bar sits along its bottom.
      const who = b.chat.kind === 'group' ? `${b.chat.title}: ${b.message.sender}` : b.chat.title;
      const all = wrap(lensText(messagePreview(b.message)), BANNER_TEXT_W);
      const body = all.length > BANNER_LINES ? [...all.slice(0, BANNER_LINES - 1), fit(all.slice(BANNER_LINES - 1).join(' '), BANNER_TEXT_W)] : all;
      const x = 32;
      const w = W - 2 * x;
      const top = 12;
      const textY = top + 2 + 2 * LINE + 4;
      const textH = Math.max(1, body.length) * LINE + 8;
      const barY = textY + textH;
      return page('banner', [
        { id: 1, name: 'frame', x, y: top, w, h: barY + LINE + 4 - top, text: ' ', color: 0, border: 2, borderColor: 13, radius: 8, capture: true },
        { id: 2, name: 'app', x: x + 10, y: top + 4, w: 330, h: LINE + 4, text: fit(lensText(b.chat.network), 320), color: 2, pad: 2 },
        { id: 3, name: 'when', x: x + w - 150, y: top + 4, w: 140, h: LINE + 4, text: padLeftTo(age(b.message.at, s.now), 134), color: 2, pad: 2 },
        { id: 4, name: 'who', x: x + 10, y: top + 4 + LINE, w: w - 20, h: LINE + 4, text: fit(lensText(who), w - 32), color: 3, pad: 2 },
        { id: 5, name: 'text', x: x + 10, y: textY, w: w - 20, h: textH, text: body.join('\n') || ' ', color: 4, pad: 2 },
        // Countdown to the fade: a dim bar that shrinks once a second (one text upgrade per tick).
        { id: 6, name: 'countdown', x: x + 10, y: barY - 4, w: w - 20, h: LINE + 4, text: bannerBar(BANNER_MS - (s.now - b.shownAt), w - 28), color: 1, pad: 0 },
      ]);
    }

    case 'bannerMenu': {
      // Tapped banner (Jordan, 2026-11-29): who and the message, then React / Reply / Open chat. Double tap closes it.
      const bm = s.bannerMenu;
      if (!bm) return page('standby', [{ id: 1, name: 'blank', x: 0, y: 0, w: W, h: H, text: ' ', color: 0, capture: true }], { blank: true });
      const who = bm.chat.kind === 'group' ? `${bm.chat.title}: ${bm.message.sender}` : bm.chat.title;
      return page('bannerMenu', [
        ...header(who.toUpperCase(), age(bm.message.at, s.now)),
        { id: 3, name: 'quote', x: 0, y: 34, w: W, h: 35, text: fit(lensText(quote(bm.message)), 560), color: 0, pad: 4 },
        ...buttons(bm.items.map((i) => BANNER_LABELS[i]), bm.cursor, 78),
      ]);
    }

    case 'inbox':
      return inbox(s, page);

    case 'thread':
      return thread(s, page);

    case 'actions': {
      const m = selectedMessage(s);
      const chat = s.thread ? chatById(s, s.thread.chatId) : undefined;
      const items = s.actions?.items ?? (m ? actionItems(s, m) : []);
      return page('actions', [
        ...header((chat?.title ?? '').toUpperCase()),
        { id: 3, name: "quote", x: 0, y: 34, w: W, h: 35, text: fit(lensText(quote(m)), 560), color: 0, pad: 4 },
        ...buttons(items.map(actionLabel), s.actions?.cursor ?? 0, 78),
      ]);
    }

    case 'quick': {
      const q = s.quick;
      const chat = s.thread ? chatById(s, s.thread.chatId) : undefined;
      const title = `QUICK REPLY  ·  ${(chat?.title ?? '').toUpperCase()}`;
      if (!q || q.loading) return page('quick', [...header(title), status(3, 'Writing three replies…')]);
      if (q.failed || !q.drafts.length) return page('quick', [...header(title), status(3, 'No replies this time. Hold to say what you mean.')]);
      return page('quick', [
        ...header(title),
        ...q.drafts.slice(0, 3).map((d, i) => row(3 + i, 56 + i * LINE, `${mark(i === q.cursor)}${lensText(d)}`, i === q.cursor ? 4 : 3, i === q.cursor, W)),
      ]);
    }

    case 'react': {
      const r = s.react;
      const chat = r ? chatById(s, r.chatId) : undefined;
      const m = s.thread?.messages.find((x) => x.id === r?.messageId) ?? r?.quote;
      const boxes: Box[] = [
        ...header(`REACT  ·  ${(chat?.title ?? '').toUpperCase()}`),
        { id: 3, name: "quote", x: 0, y: 34, w: W, h: 35, text: fit(lensText(quote(m)), 560), color: 0, pad: 4 },
      ];
      const cellW = 94;
      const cur = r?.cursor ?? 0;
      boxes.push({ id: 4, name: "rx-focus", x: 8 + cur * cellW, y: 100, w: cellW - 6, h: 52, text: " ", color: 0, border: 2, borderColor: 13, radius: 8 });
      boxes.push({ id: 5, name: "rx", x: 8, y: 100, w: W - 16, h: 52, pad: 12, color: 4, text: placeAt(REACTIONS.map((rx, i) => ({ text: rx.emoji, x: i * cellW + (cellW - 6) / 2 - 12 - width(rx.emoji) / 2 }))) });
      return page('react', boxes);
    }

    case 'listening':
      return listening(s, page);

    case 'confirm': {
      const c = s.confirm;
      const chat = c ? chatById(s, c.chatId) : undefined;
      const lines = wrap(`"${lensText(c?.text ?? '')}"`, 560);
      const shown = lines.length > 2 ? [lines[0] ?? '', fit(lines[1] ?? '', 540)] : lines;
      return page('confirm', [
        ...header(`Send to ${chat?.title ?? 'chat'}?`),
        { id: 3, name: 'text', x: 0, y: 40, w: W, h: 62, text: shown.join('\n'), color: 4, pad: 4 },
        ...buttons(['Send', 'Say it again', 'Cancel'], c?.cursor ?? 0, 112),
      ]);
    }

    case 'catchup': {
      const c = s.catchup;
      const chat = c ? chatById(s, c.chatId) : undefined;
      const lines = c?.summary ? wrap(lensText(c.summary), 560).slice(0, 4) : [c?.failed ? "No summary this time." : "Catching you up…"];
      const text = lines.join("\n");
      return page('catchup', [
        ...header((chat?.title ?? '').toUpperCase(), chat ? `${chat.unread} new` : ''),
        { id: 3, name: "summary", x: 0, y: 40, w: W, h: lines.length * LINE + 10, text, color: 3, pad: 4 },
        ...buttons(["Read all", "Reply"], c?.cursor ?? 0, 40 + lines.length * LINE + 10 + Math.round(LINE / 2)),
      ]);
    }

    case 'digest': {
      const d = s.digest;
      if (!d || d.loading) return page('digest', [...header('CHANNELS'), status(3, `Reading ${channelChats(s).length} channels…`)]);
      if (!d.items.length) return page('digest', [...header('CHANNELS'), status(3, 'No channel posts today.')]);
      const start = windowStart(d.cursor);
      const rows = d.items.slice(start, start + PAGE);
      return page('digest', [
        ...header("CHANNELS", `${d.cursor + 1}/${d.items.length}`),
        ...rows.map((it, i) => {
          const on = start + i === d.cursor;
          return row(3 + i, 44 + i * LINE, `${mark(on)}${lensText(it.title)}  ·  ${lensText(it.line)}`, on ? 4 : 3, i === 0, W);
        }),
      ]);
    }

    case 'photo': {
      const p = s.photo;
      if (p?.status === 'failed') return page('photo', [...header('PHOTO'), status(3, 'Could not load the photo.')]);
      const images: ImageBox[] = [0, 1, 2, 3].map((i) => ({ id: 10 + i, name: `tile${i}`, x: (i % 2) * 288, y: Math.floor(i / 2) * 144, w: 288, h: 144 }));
      return page('photo', [{ id: 1, name: 'capture', x: 0, y: 0, w: W, h: H, text: ' ', color: 0, capture: true }], { images });
    }

    case 'gallery':
      return gallery(s, page);
  }
}

/** The gallery's photo: a 288x288 square on the left half, as two stacked image tiles. */
export const GALLERY_PHOTO = { w: 288, h: 288 } as const;
const COL_X = GALLERY_PHOTO.w + 10;
const COL_W = W - COL_X - 4;

/**
 * Gallery (Jordan, 2026-11-27): the photo on the left, and beside it who sent it, when, and its caption. Swipes walk
 * the chat's photos; n/N counts from the newest, so loading older photos never renumbers the ones already seen.
 */
function gallery(s: State, page: PageFn): Page {
  const g = s.gallery;
  const { photos, index } = galleryPhotos(s);
  const m = photos[index];
  const n = index >= 0 ? `${photos.length - index}/${photos.length}` : '';
  const loading = g?.status === 'loading';
  const right = g?.seeking ? 'older…' : loading ? `loading…  ${n}` : n;
  const hdr: Box = {
    id: 1, name: 'hdr', x: COL_X, y: 2, w: COL_W, h: LINE, color: 2, pad: 0,
    text: placeAt([{ text: 'GALLERY', x: 0 }, { text: right, x: COL_W - 4 - width(right) }]),
  };
  const who = m ? (m.mine ? 'You' : lensText(m.sender)) : '';
  const when = m ? `${dayLabel(m.at, s.now)}  ${clock(m.at)}` : '';
  const failed = g?.status === 'failed';
  const caption = failed ? 'Could not load this photo.' : lensText(m?.text.trim() ?? '');
  const lines = wrap(caption, COL_W - 16);
  const shown = lines.length > 5 ? [...lines.slice(0, 4), fit(lines.slice(4).join(' '), COL_W - 16)] : lines;
  const boxes: Box[] = [
    hdr,
    { id: 3, name: 'who', x: COL_X, y: 40, w: COL_W, h: LINE + 8, text: fit(who || ' ', COL_W - 8), color: 3, pad: 4 },
    { id: 4, name: 'when', x: COL_X, y: 40 + LINE + 4, w: COL_W, h: LINE + 8, text: fit(when || ' ', COL_W - 8), color: 1, pad: 4 },
    { id: 5, name: 'caption', x: COL_X, y: 112, w: COL_W, h: 5 * LINE + 8, text: clampBytes(shown.join('\n') || ' '), color: failed ? 3 : 4, pad: 4 },
  ];
  // Image tiles exist only once the photo is ready: while it loads (a fetch, a resize, then two tiles over BLE, a
  // few seconds) the left half shows a dim placeholder, so the last photo never sits beside this one's caption
  // (Jordan, 2026-11-27: "a loading indicator for images"). A failed photo drops them too.
  if (loading) boxes.push({ id: 6, name: 'loading', x: 0, y: 130, w: 288, h: LINE + 8, text: center('Loading photo…', 280), color: 2, pad: 4 });
  const images: ImageBox[] = failed || loading ? [] : [0, 1].map((i) => ({ id: 10 + i, name: `tile${i}`, x: 0, y: i * 144, w: 288, h: 144 }));
  return page('gallery', boxes, { images });
}

type PageFn = (screen: string, boxes: Box[], extra?: Partial<Page>) => Page;

function row(id: number, y: number, text: string, color: number, capture: boolean, w = 470): Box {
  return { id, name: `row${id}`, x: 6, y, w: w - 6, h: LINE, text: fit(text, w - 14), color, pad: 0, capture };
}

function status(id: number, text: string): Box {
  return { id, name: 'status', x: 0, y: 56, w: W, h: 120, text: wrap(text, 560).join('\n'), color: 3, pad: 4, capture: true };
}

function buttons(labels: string[], cursor: number, y0: number): Box[] {
  return labels.map((label, i) => {
    const on = i === cursor;
    return {
      id: 10 + i, name: `btn${i}`, x: 4, y: y0 + i * 40, w: 300, h: 39, pad: 4,
      text: label, color: on ? 4 : 2, border: on ? 2 : 0, borderColor: on ? 13 : 0, radius: 8, capture: i === 0,
    };
  });
}

const BANNER_LABELS: Record<BannerItem, string> = { react: 'React', reply: 'Reply by voice', open: 'Open chat' };

const ACTION_LABELS: Record<ActionId, string> = {
  quick: 'Quick reply', react: 'React', photo: 'View photo', gallery: 'Gallery', voice: 'Play voice note', translate: 'Translate',
};
const actionLabel = (a: ActionId): string => ACTION_LABELS[a];


const quote = (m?: Message): string => (!m ? '' : m.kind === 'text' ? `"${messagePreview(m)}"` : messagePreview(m));

function inbox(s: State, page: PageFn): Page {
  const list = inboxChats(s);
  const groups = s.list === 'groups';
  const title = s.chosenOnly ? (groups ? 'CHOSEN GROUPS' : 'CHOSEN CHATS') : groups ? 'GROUPS' : 'MESSAGES';
  const tag = offlineTag(s);
  if (!list.length) {
    const msg = s.conn === 'connecting' ? 'Loading your chats…' : s.chosenOnly ? 'No chosen chats yet. Pick them in Messenger on your phone.' : groups ? 'No other groups.' : 'No chats yet.';
    return page('inbox', [...header(title, tag), status(3, msg)]);
  }
  const start = windowStart(s.inboxCursor);
  const rows = list.slice(start, start + PAGE);
  const pages = Math.ceil(list.length / PAGE);
  const right = tag || (pages > 1 ? `${Math.floor(start / PAGE) + 1}/${pages}` : '');
  // One header box (the page marker is placed in it) leaves room for the input box: 8 containers max.
  const hdr = header(title)[0]!;
  const boxes: Box[] = [{ ...hdr, text: right ? placeAt([{ text: title, x: 0 }, { text: right, x: hdr.w - 4 - width(right) }]) : title }];
  // Every row slot exists on every page so a page flip is a text (and brightness) upgrade, never a rebuild.
  for (let i = 0; i < PAGE; i++) {
    const c = rows[i];
    const on = start + i === s.inboxCursor;
    const text = c ? `${mark(on)}${c.unread ? DOT : NO_DOT}${lensText(c.title)}${c.unread > 1 && c.kind === 'group' ? ` (${c.unread})` : ''}  ·  ${c.network}` : ' ';
    boxes.push(row(3 + i, 44 + i * LINE, text, on ? 4 : c?.unread ? 1 : 0, i === 0, 500));
  }
  boxes.push({
    id: 8, name: "ages", x: 514, y: 44, w: 62, h: PAGE * LINE, color: 1, pad: 0,
    // Left-aligned at a fixed x: the font has only a 5 px space, so padding cannot right-align exactly.
    text: Array.from({ length: PAGE }, (_, i) => (rows[i] ? age(rows[i].lastAt, s.now) : " ")).join("\n"),
  });
  return page('inbox', boxes);
}

function thread(s: State, page: PageFn): Page {
  const t = s.thread;
  const chat = t ? chatById(s, t.chatId) : undefined;
  const title = `${(chat?.title ?? '').toUpperCase()}  ·  ${chat?.network ?? ''}`;
  const lines = threadLines(s);
  const w = threadWindow(lines.length, t?.back ?? 0);
  const right =
    offlineTag(s) ||
    (t?.status === 'sending' ? 'sending…' : t?.status === 'sent' ? 'sent' : t?.status === 'failed' ? 'not sent' : t?.status === 'reacted' ? 'reacted' : t?.status === 'translating' ? 'translating…' : '') ||
    (t && t.messages.length ? `${w.page}/${w.pages}` : '');
  const rightColor = t?.status === 'sent' || t?.status === 'failed' ? 4 : 1;
  if (!t || (t.loading && !t.messages.length)) return page('thread', [...header(title, right, rightColor), status(3, 'Loading…')]);
  if (!t.messages.length) return page('thread', [...header(title, right, rightColor), status(3, 'No messages yet. Hold to say something.')]);
  const box: Box = {
    id: 3, name: 'thread', x: 0, y: 34, w: W, h: THREAD_ROWS * LINE + 30, color: 3, pad: 4, capture: true,
    text: clampBytes(lines.slice(w.top, w.top + THREAD_ROWS).join('\n')),
  };
  // The drawer glides between windows; focusing the whole window makes its target exactly w.top.
  return page('thread', [...header(title, right, rightColor), box], {
    glide: { boxId: 3, key: t.chatId, lines, rows: THREAD_ROWS, focus: [w.top, w.top + THREAD_ROWS - 1] },
  });
}

function listening(s: State, page: PageFn): Page {
  const d = s.dictation;
  const chat = d ? chatById(s, d.chatId) : undefined;
  const title = `${d?.mode === 'react' ? 'REACT' : 'REPLY'}  ·  ${(chat?.title ?? '').toUpperCase()}`;
  if (!d) return page('listening', [...header(title), status(3, ' ')]);
  if (d.phase === 'picked') return picked(s, title, page);
  const secs = Math.max(0, Math.floor((s.now - d.startedAt) / 1000));
  const right =
    d.phase === 'listening' ? `● ${secs}s` : d.phase === 'finishing' ? 'finishing…' : d.phase === 'writing' ? 'writing…' : d.phase === 'choosing' ? 'choosing…' : d.phase === 'empty' ? 'heard nothing' : 'failed';
  const settled = wrap(lensText(d.final), 560);
  const tail = d.interim.trim() ? wrap(`(${lensText(d.interim.trim())}…)`, 560) : [];
  const said = settled.filter((l) => l.trim());
  const words =
    d.phase === "empty" ? "Nothing heard. Hold to try again." : d.phase === "failed" ? (d.mode === "react" && d.final ? "No emoji for that. Hold to try again." : "Speech did not go through. Hold to try again.") : [...Array(4).fill(" "), ...said].slice(-4).join("\n");
  // Words sit at the bottom of a fixed box so the tail box under them never moves (a move is a page rebuild).
  const wordsMsg = d.phase === "empty" || d.phase === "failed";
  // Settled words bright; the tail the recognizer may still change dimmer, in its own box under them.
  const shownTail = d.phase === "listening" || d.phase === "finishing" ? (said.length || tail.length ? tail.slice(-2) : ["Listening…"]) : [];
  return page("listening", [
    ...header(title, right, d.phase === "listening" ? 4 : 1),
    { id: 3, name: "words", x: 0, y: 40, w: W, h: 4 * LINE + 10, text: clampBytes(words || " "), color: 4, pad: 4 },
    { id: 4, name: "tail", x: 0, y: 40 + 4 * LINE, w: W, h: 2 * LINE + 10, text: clampBytes(wordsMsg ? " " : shownTail.join("\n") || " "), color: 0, pad: 4 },
  ]);
}

/**
 * A spoken reaction waiting for a tap (Jordan, 2026-11-26): what was heard, the emoji framed like the picker's
 * focus cell, and the confirm screen's button stack. An AI pick says it is the nearest, not an exact match.
 */
function picked(s: State, title: string, page: PageFn): Page {
  const d = s.dictation!;
  const said = lensText(d.final.trim());
  const line = d.pickedBy === 'ai' ? `No "${said}" emoji. Closest:` : `You said "${said}"`;
  const emoji = lensText(d.picked ?? '');
  const cellW = 88;
  return page('picked', [
    ...header(title),
    { id: 3, name: 'said', x: 0, y: 34, w: W, h: 35, text: fit(line, 560), color: 3, pad: 4 },
    { id: 4, name: 'rx-focus', x: 8, y: 76, w: cellW, h: 52, text: ' ', color: 0, border: 2, borderColor: 13, radius: 8 },
    { id: 5, name: 'rx', x: 8, y: 76, w: cellW, h: 52, pad: 12, color: 4, text: placeAt([{ text: emoji, x: cellW / 2 - 12 - width(emoji) / 2 }]) },
    ...buttons(['Send', 'Say it again', 'Back'], d.pickCursor ?? 0, 138),
  ]);
}

/** The box that takes input: a blank strip, so the firmware's swipe bounce never moves visible text. */
const INPUT: Box = { id: 9, name: 'input', x: 0, y: H - LINE, w: W, h: LINE, text: ' ', color: 0, pad: 0, capture: true };

function withInput(boxes: Box[]): Box[] {
  // A page that is one blank box (standby, the photo viewer) already captures on blank text.
  if (boxes.length === 1 && boxes[0]?.text === ' ') return [{ ...boxes[0], capture: true }];
  return [...boxes.map((b) => ({ ...b, capture: false })), INPUT];
}

/** One line with each part starting at (about) its x, using spaces; the font is proportional. */
export function placeAt(parts: { text: string; x: number }[]): string {
  let out = '';
  const sp = Math.max(1, width(' '));
  for (const p of parts) {
    const gap = Math.max(out ? 1 : 0, Math.round((p.x - width(out)) / sp));
    out += ' '.repeat(gap) + p.text;
  }
  return out;
}

// A block glyph, not a rule character: a row of ━ reads as (and is gated as) a divider.
const BAR = '▂';

/** The banner's time-left bar: full at the start, empty at the fade. */
export function bannerBar(leftMs: number, maxPx: number): string {
  const frac = Math.max(0, Math.min(1, leftMs / BANNER_MS));
  const n = Math.floor((maxPx / Math.max(1, width(BAR))) * frac);
  return n > 0 ? BAR.repeat(n) : ' ';
}
