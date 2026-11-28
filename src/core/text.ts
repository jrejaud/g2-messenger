// Text that is safe to put on the lens: every glyph exists in the firmware font, every row fits by
// PIXEL width (the font is proportional), every payload fits the 999-byte budget.
import { getAdvW, getTextWidth } from '@evenrealities/pretext';

const EMOJI_WORDS: Record<string, string> = {
  '✅': '(done)', '✔': '(done)', '☑': '(done)', '😮': '(wow)', '🎤': '(mic)', '😀': ':)', '😃': ':)', '🙂': ':)',
  '😉': ';)', '😍': '(love)', '🥰': '(love)', '😘': '(kiss)', '😭': '(crying)', '😡': '(angry)', '🤔': '(thinking)',
  '👏': '(clap)', '🙌': '(yay)', '💯': '(100)', '🤣': '(lol)', '😅': '(phew)', '😎': '(cool)', '🤷': '(shrug)',
  '👀': '(eyes)', '🎂': '(cake)', '🍾': '(cheers)', '🥳': '(party)', '💪': '(strong)', '👌': '(ok)', '🤝': '(deal)',
  '♦': '(diamond)', '📷': '(photo)', '📎': '(file)',
};

const VS = /[︎️‍\u{1F3FB}-\u{1F3FF}]/gu;

/** True when the firmware font chain has a glyph for this codepoint. */
export const hasGlyph = (cp: number): boolean => cp === 10 || cp === 32 || getAdvW(cp) > 0;

/** Glyphs the font table lists but the lens draws as an empty box: always shown as their word. */
const BOXED = new Set(['✅', '✔', '☑']);

/**
 * Lens-safe text: drops variation selectors and skin tones, keeps emoji the font has (never ✅,
 * which draws as an empty box), turns known missing emoji into a word, drops the rest.
 * The font check comes first: 😍 drew as "(love)" on the real glasses while the font has it (2026-11-26).
 */
export function lensText(s: string): string {
  let out = '';
  for (const ch of s.replace(VS, '')) {
    const cp = ch.codePointAt(0) ?? 32;
    const word = BOXED.has(ch) || !hasGlyph(cp) ? EMOJI_WORDS[ch] : undefined;
    if (word) out += word;
    else if (cp === 9) out += ' ';
    else if (cp === 10) out += '\n';
    else if (cp < 32) continue;
    else if (hasGlyph(cp)) out += ch;
  }
  // Line breaks survive (a thread shows them); runs of blank lines collapse to one.
  return out.replace(/ {2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const bytes = (s: string): number => new TextEncoder().encode(s).length;

/** Cut to `max` UTF-8 bytes without splitting a character. */
export function clampBytes(s: string, max = 990): string {
  if (bytes(s) <= max) return s;
  let out = '';
  let n = 0;
  for (const ch of s) {
    const b = bytes(ch);
    if (n + b > max) break;
    out += ch;
    n += b;
  }
  return out;
}

export const width = (s: string): number => getTextWidth(s);

const ELLIPSIS = hasGlyph(0x2026) ? '…' : '...';

/** One line that fits `maxPx`, cut with … when it does not. */
export function fit(raw: string, maxPx: number): string {
  // One line by definition: a line break inside a row would wrap it.
  const s = raw.replace(/\s*\n\s*/g, " ");
  if (width(s) <= maxPx) return s;
  let lo = 0;
  let hi = s.length;
  const chars = [...s];
  hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(chars.slice(0, mid).join('').trimEnd() + ELLIPSIS) <= maxPx) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('').trimEnd() + ELLIPSIS;
}

/** Word-wrap to lines no wider than `maxPx`; a word longer than a line is broken by character. */
export function wrap(s: string, maxPx: number): string[] {
  const lines: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (width(next) <= maxPx) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      let w = word;
      while (width(w) > maxPx) {
        let k = [...w].length - 1;
        while (k > 1 && width([...w].slice(0, k).join('')) > maxPx) k--;
        lines.push([...w].slice(0, k).join(''));
        w = [...w].slice(k).join('');
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

const SPACE = Math.max(1, width(' '));

/** Leading spaces that push `s` to end at `maxPx` (right-aligned within a proportional font). */
export function padLeftTo(s: string, maxPx: number): string {
  const n = Math.max(0, Math.floor((maxPx - width(s)) / SPACE));
  return ' '.repeat(n) + s;
}

/** Leading spaces that centre `s` in `maxPx`. */
export function center(s: string, maxPx: number): string {
  const n = Math.max(0, Math.floor((maxPx - width(s)) / 2 / SPACE));
  return ' '.repeat(n) + s;
}
