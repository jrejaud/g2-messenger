import { describe, expect, it } from 'vitest';
import { MENU, reduce, type State } from '../src/core/state';
import { BANNER_LINES, layout } from '../src/core/layout';
import { DemoWorld } from '../src/dev/demo-world';

// Jordan, 2026-11-29: the banner looks like the G2's own notification card, a card near the top that shows the
// whole message up to a max length, with the countdown bar kept.
const bannerWith = (text: string): State => {
  const w = new DemoWorld();
  const s = w.steps(w.base(), [{ t: 'menu', id: MENU.standby }]);
  const marco = w.chats().find((c) => c.id === 'marco')!;
  return reduce(s, { t: 'incoming', chat: marco, message: { id: 'n1', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text, kind: 'text' } })[0];
};
const box = (s: State, name: string) => layout(s).boxes.find((b) => b.name === name)!;

describe('banner card', () => {
  it('sits at the top of the lens with app name, sender, message and the countdown inside the frame', () => {
    const s = bannerWith('Rooftop is packed, come up the side stairs');
    const frame = box(s, 'frame');
    expect(frame.y).toBeLessThan(30);
    expect(frame.border).toBeGreaterThan(0);
    expect(box(s, 'app').text).toContain('WhatsApp');
    expect(box(s, 'who').text).toContain('Marco');
    expect(box(s, 'text').text).toBe('Rooftop is packed, come up the side stairs');
    const bar = box(s, 'countdown');
    expect(bar.y + bar.h).toBeLessThanOrEqual(frame.y + frame.h);
    expect(bar.text.trim().length).toBeGreaterThan(0);
  });
  it('grows to show a longer message whole, up to the line cap, never into the input strip', () => {
    const short = box(bannerWith('yo'), 'frame');
    const mid = bannerWith('We are on the rooftop, third floor. Take the side stairs because the lift is broken again and the queue is long');
    expect(box(mid, 'frame').h).toBeGreaterThan(short.h);
    expect(box(mid, 'text').text).not.toContain('…');
    const long = bannerWith('word '.repeat(200));
    const lines = box(long, 'text').text.split('\n');
    expect(lines).toHaveLength(BANNER_LINES);
    expect(lines.at(-1)).toContain('…');
    const f = box(long, 'frame');
    expect(f.y + f.h).toBeLessThanOrEqual(288 - 27);
  });
});
