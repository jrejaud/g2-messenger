import { describe, expect, it } from 'vitest';
import { DemoWorld } from '../src/dev/demo-world';
import { measureTextWrap } from '@evenrealities/pretext';
import { layout, LINE } from '../src/core/layout';
import { bytes, hasGlyph } from '../src/core/text';
import { frames } from '../src/dev/gallery';

describe('gallery frames', () => {
  const fx = frames();
  it.each(fx.map((f) => [f.name, f] as const))('%s lays out within lens limits', (_n, f) => {
    const p = layout(f.state);
    expect(p.boxes.length).toBeLessThanOrEqual(8);
    expect(p.boxes.filter((b) => b.capture).length).toBe(1);
    for (const b of p.boxes) {
      expect(bytes(b.text)).toBeLessThan(1000);
      for (const v of [b.x, b.y, b.w, b.h]) expect(Number.isInteger(v), `${b.name} geometry must be integers (firmware rejects floats)`).toBe(true);
      expect(b.x + b.w).toBeLessThanOrEqual(576);
      expect(b.y + b.h).toBeLessThanOrEqual(288);
      const inner = b.w - 2 * (b.pad ?? 0) - 2 * (b.border ?? 0);
      const rows = Math.floor((b.h - 2 * (b.pad ?? 0) - 2 * (b.border ?? 0)) / LINE);
      expect(measureTextWrap(b.text, inner).lineCount, `${b.name} overflows (would scroll)`).toBeLessThanOrEqual(Math.max(1, rows));
      for (const ch of b.text) expect(hasGlyph(ch.codePointAt(0)!), `glyph ${ch} in ${b.name}`).toBe(true);
    }
  });
  it('dump', () => {
    for (const f of fx) {
      const p = layout(f.state);
      console.log(`\n=== ${f.name} [${p.screen}]\n` + p.boxes.map((b) => `#${b.name} c${b.color}${b.border ? ' [border]' : ''}: ${b.text}`).join('\n'));
    }
  });
});

describe('gate findings (2026-11-24)', () => {
  const fx = frames();
  const frame = (n: string) => layout(fx.find((f) => f.name === n)!.state);
  it('scrolled to the oldest message, the first day separator is the top line', () => {
    const t = frame('07-thread-top').boxes.find((b) => b.name === 'thread')!;
    expect(t.text.split('\n')[0]!.trim()).toMatch(/^(Today|Yesterday|[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+)$/);
  });
  it('the inbox ages are a left-aligned column (no space padding)', () => {
    const ages = frame('02-inbox').boxes.find((b) => b.name === 'ages')!;
    for (const l of ages.text.split('\n')) expect(l).not.toMatch(/^ +\S/);
  });
  it('the cursor row is the brightest inbox row', () => {
    const rows = frame('02-inbox').boxes.filter((b) => b.name.startsWith('row'));
    expect(rows[0]!.color).toBe(4);
    for (const r of rows.slice(1)) expect(r.color).toBeLessThan(4);
  });
  it('the unsettled tail is dimmer than the settled words while listening', () => {
    const p = frame('11-listening');
    expect(p.boxes.find((b) => b.name === 'tail')!.color).toBeLessThan(p.boxes.find((b) => b.name === 'words')!.color);
  });
});

describe('thread sides (Jordan, 2026-11-24)', () => {
  it('my messages carry no "You:" and sit right; theirs sit left', () => {
    const t = layout(frames().find((f) => f.name === '05-thread')!.state).boxes.find((b) => b.name === 'thread')!;
    expect(t.text).not.toMatch(/You:/);
    const mine = t.text.split('\n').find((l) => l.includes('Yes, leaving in 10'))!;
    const theirs = t.text.split('\n').find((l) => l.includes('Are you coming'))!;
    expect(mine.search(/\S/)).toBeGreaterThan(20);
    expect(theirs.search(/\S/)).toBeLessThan(8);
  });
});

describe('banner countdown (Jordan, 2026-11-25)', () => {
  const fx = frames();
  const bar = (n: string) => layout(fx.find((f) => f.name === n)!.state).boxes.find((b) => b.name === 'countdown')!.text;
  it('starts full and is about half after 15 of 30 seconds', () => {
    const full = bar('17-banner').length;
    const half = bar('17b-banner-half').length;
    expect(full).toBeGreaterThan(20);
    expect(half / full).toBeGreaterThan(0.4);
    expect(half / full).toBeLessThan(0.6);
  });
});

describe('spoken reaction confirm (Jordan, 2026-11-26)', () => {
  const fx = frames();
  const text = (n: string) => layout(fx.find((f) => f.name === n)!.state).boxes.map((b) => b.text).join('\n');
  it('emoji the lens font can draw stay emoji, never a word in parentheses', async () => {
    const { lensText } = await import('../src/core/text');
    expect(lensText('😍')).toBe('😍');
    expect(lensText('😎 sent')).toBe('😎 sent');
    expect(lensText('✅')).toBe('(done)'); // draws as an empty box on the lens
  });
  it('the confirm shows what was heard, the emoji itself, and Send focused', () => {
    const t = text('17f-react-picked');
    expect(t).toContain('hilarious');
    expect(t).toContain('😂');
    expect(t).toContain('Send');
    expect(t).not.toMatch(/\([a-z]+\)/);
  });
  it('an AI pick says there was no exact match instead of guessing silently', () => {
    const t = text('17g-react-picked-ai');
    expect(t).toMatch(/no .*cat.* emoji/i);
    expect(t).toContain('😍');
  });
});

describe('line breaks (Jordan, 2026-11-25)', () => {
  it('a multi-line message keeps its lines in the thread, and rows stay one line', async () => {
    const { lensText, fit } = await import('../src/core/text');
    expect(lensText('line one\nline two')).toBe('line one\nline two');
    expect(lensText('a\n\n\n\nb')).toBe('a\n\nb');
    expect(fit('line one\nline two', 500)).toBe('line one line two');
    const w = new DemoWorld();
    let s = w.base();
    const marco = w.chats().find((c) => c.id === 'marco')!;
    s = w.step(s, { t: 'gesture', g: 'tap' });
    s = w.step(s, { t: 'incoming', chat: marco, message: { id: 'nl', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text: 'first line\nsecond line', kind: 'text' } });
    const lines = layout(s).glide!.lines;
    const i = lines.findIndex((l) => l.includes('first line'));
    expect(lines[i]).not.toContain('second line');
    expect(lines[i + 1]).toContain('second line');
  });
});
