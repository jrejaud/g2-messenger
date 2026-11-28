// A thread as lines on the lens, and the window a scroll position shows. Shared by the reducer (to clamp the scroll
// and know when the oldest line is in view) and the layout (to draw it). The thread scrolls by lines, a page per
// swipe, with no per-message cursor (Jordan, 2026-11-26: "the arrow that selects a message isn't a good UX").
import type { State } from './state';
import type { Message } from './types';
import { center, lensText, padLeftTo, wrap } from './text';
import { dayKey, dayLabel } from './time';

export const THREAD_ROWS = 7;
/** 576 px lens minus 8 px padding plus slack: a line that wraps makes the firmware scroll the box itself. */
export const THREAD_TEXT_W = 576 - 28;
/** Lines one swipe moves: a page less one, so the last line of the old view stays as the first of the new. */
export const SCROLL_LINES = THREAD_ROWS - 1;

const dur = (s?: number): string => {
  const n = Math.round(s ?? 0);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

export function messagePreview(m: Message): string {
  const t = m.text.trim();
  switch (m.kind) {
    case 'photo':
      return t ? `[photo]  ${t}` : '[photo]';
    case 'voice':
      return `♪ ${dur(m.duration)}${t ? `  "${t}"` : ''}`;
    case 'video':
      return t ? `[video]  ${t}` : '[video]';
    case 'sticker':
      return t ? `[sticker] ${t}` : '[sticker]';
    case 'file':
      return `[file]  ${t}`;
    default:
      return t || '[message]';
  }
}

/** Every line of the open thread: day separators centred, theirs on the left, mine right-aligned with no name. */
export function threadLines(s: State, textW = THREAD_TEXT_W): string[] {
  return layoutThread(s, textW).lines;
}

/** For each thread line, the index in `thread.messages` of the message it belongs to (a day separator belongs to the
 *  message under it). The gallery opens on the photo in view. */
export function threadLineOwners(s: State, textW = THREAD_TEXT_W): number[] {
  return layoutThread(s, textW).owners;
}

function layoutThread(s: State, textW: number): { lines: string[]; owners: number[] } {
  const t = s.thread;
  const lines: string[] = [];
  const owners: number[] = [];
  if (!t) return { lines, owners };
  const chat = s.chats.find((c) => c.id === t.chatId);
  let lastDay = '';
  t.messages.forEach((m, i) => {
    const day = dayKey(m.at);
    if (day !== lastDay) {
      lines.push(center(dayLabel(m.at, s.now), textW));
      owners.push(i);
      lastDay = day;
    }
    const body = lensText(t.translated[m.id] ?? messagePreview(m));
    const who = !m.mine && chat?.kind === 'group' ? `${lensText(m.sender)}: ` : '';
    const react = m.reactions?.length ? `  ${m.reactions.map(lensText).join('')}` : '';
    for (const l of wrap(`${who}${body}${react}`, textW - (m.mine ? 60 : 0))) {
      lines.push(m.mine ? padLeftTo(l, textW) : l);
      owners.push(i);
    }
  });
  return { lines, owners };
}

/** The window `back` lines up from the newest: the top line shown, `back` clamped to the oldest line, and n/N pages
 *  counted from the newest page so every swipe up moves the position. */
export function threadWindow(total: number, back: number, rows = THREAD_ROWS): { top: number; back: number; page: number; pages: number } {
  const maxBack = Math.max(0, total - rows);
  const b = Math.max(0, Math.min(back, maxBack));
  const pages = Math.max(1, 1 + Math.ceil(maxBack / SCROLL_LINES));
  return { top: maxBack - b, back: b, page: pages - Math.ceil(b / SCROLL_LINES), pages };
}
