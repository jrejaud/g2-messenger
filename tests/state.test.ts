import { describe, expect, it } from 'vitest';
import { MENU, MIN_HOLD_MS, inboxChats, reduce, voiceReaction, type Action, type State } from '../src/core/state';
import { viewportTop, windowStart } from '../src/core/layout';
import { DemoWorld } from '../src/dev/demo-world';

const g = (x: 'up' | 'down' | 'tap' | 'double' | 'hold' | 'release'): Action => ({ t: 'gesture', g: x });

describe('inbox paging', () => {
  it('the cursor walks to the last row, then the next page starts at its top row', () => {
    expect(windowStart(4)).toBe(0);
    expect(windowStart(5)).toBe(5);
    expect(windowStart(9)).toBe(5);
  });
  it('opening a busy group goes to catch-up, a DM to the thread', () => {
    const w = new DemoWorld();
    const base = w.base();
    expect(w.steps(base, [g('tap')]).screen).toBe('thread');
    expect(w.steps(base, [g('down'), g('down'), g('tap')]).screen).toBe('catchup');
  });
  it('a new message keeps the cursor on the same chat while the list re-sorts', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [g('down'), g('down'), g('down')]); // Lena
    const before = inboxChats(s)[s.inboxCursor]?.id;
    const dev = w.chats().find((c) => c.id === 'dev')!;
    s = reduce(s, { t: 'incoming', chat: { ...dev, unread: 1, lastAt: s.now }, message: { id: 'x', chatId: 'dev', sender: 'Dev', mine: false, at: s.now, text: 'hi', kind: 'text' } })[0];
    expect(inboxChats(s)[s.inboxCursor]?.id).toBe(before);
  });
});

describe('thread viewport', () => {
  it('moves the least needed to keep the selection in view', () => {
    expect(viewportTop(undefined, 20, 7, 18, 19)).toBe(13);
    expect(viewportTop(13, 20, 7, 14, 14)).toBe(13);
    expect(viewportTop(13, 20, 7, 12, 12)).toBe(12);
    expect(viewportTop(0, 20, 7, 8, 9)).toBe(3);
  });
  it('scrolling near the oldest loaded message asks for older ones once', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [g('tap')]);
    const fx: string[] = [];
    for (let i = 0; i < 16; i++) {
      const [n, e] = reduce(s, g('up'));
      s = n;
      fx.push(...e.map((x) => x.t));
    }
    expect(fx.filter((t) => t === 'loadOlder').length).toBe(1);
  });
});

describe('thread scrolls, no message cursor (Jordan, 2026-11-26)', () => {
  it('draws no ▶ in a thread, and a swipe up moves the view a page with n/N following', async () => {
    const { layout } = await import('../src/core/layout');
    const w = new DemoWorld();
    const open = w.steps(w.base(), [g('tap')]);
    const text = (s: State) => layout(s).boxes.find((b) => b.name === 'thread')!.text;
    const pos = (s: State) => layout(s).boxes.find((b) => b.name === 'hdr-r')!.text.trim();
    expect(text(open)).not.toContain('▶');
    const up = w.steps(open, [g('up')]);
    expect(up.thread!.back).toBeGreaterThan(0);
    expect(text(up)).not.toBe(text(open));
    expect(pos(up)).not.toBe(pos(open));
    expect(w.steps(up, [g('down')]).thread!.back).toBe(0);
  });
  it('tap acts on the latest message the other person sent, wherever the view is scrolled', () => {
    const w = new DemoWorld();
    const open = w.steps(w.base(), [g('tap')]);
    const latest = open.thread!.messages.findLast((m) => !m.mine)!;
    for (const s of [open, w.steps(open, [g('up'), g('up'), g('up')])]) {
      const a = w.steps(s, [g('tap')]);
      expect(a.screen).toBe('actions');
      expect(a.actions!.messageId).toBe(latest.id);
    }
  });
});

describe('voice', () => {
  const listening = (): [DemoWorld, State] => {
    const w = new DemoWorld();
    const s = w.steps(w.base(), [g('tap'), g('hold')]);
    return [w, s];
  };
  it('a hold shorter than 600 ms is discarded', () => {
    const [, s] = listening();
    const [n, fx] = reduce({ ...s, now: s.now + MIN_HOLD_MS - 100 }, g('release'));
    expect(n.screen).toBe('thread');
    expect(fx).toContainEqual({ t: 'micStop', reqId: s.dictation!.reqId, cancel: true });
  });
  it('release → confirm with what was heard; nothing is sent before Send', () => {
    const [, s] = listening();
    let [n, fx] = reduce({ ...s, now: s.now + 2000 }, g('release'));
    expect(fx.map((f) => f.t)).toEqual(['micStop']);
    [n, fx] = reduce(n, { t: 'heard', reqId: s.dictation!.reqId, text: 'on my way' });
    expect(n.screen).toBe('confirm');
    expect(fx).toEqual([]);
    [n, fx] = reduce(n, g('tap'));
    expect(fx).toContainEqual({ t: 'send', chatId: 'marco', text: 'on my way' });
  });
  it('"heart it" offers a reaction to the selected message instead of replying; tap sends it', () => {
    expect(voiceReaction('Heart it.')).toBe('❤');
    expect(voiceReaction('thumbs up')).toBe('👍');
    expect(voiceReaction('heart it later tonight')).toBeNull();
    const [, s] = listening();
    let [n, fx] = reduce({ ...s, now: s.now + 2000, dictation: { ...s.dictation!, phase: 'finishing' } }, { t: 'heard', reqId: s.dictation!.reqId, text: 'heart it' });
    // Nothing goes out until the wearer confirms (Jordan, 2026-11-26).
    expect(fx).toEqual([]);
    expect(n.dictation?.phase).toBe('picked');
    expect(n.dictation?.picked).toBe('❤');
    [n, fx] = reduce(n, g('tap'));
    expect(n.screen).toBe('thread');
    expect(fx[0]).toMatchObject({ t: 'react', emoji: '❤' });
  });
  it('no hold while offline', () => {
    const w = new DemoWorld();
    const s = { ...w.steps(w.base(), [g('tap')]), conn: 'offline' as const };
    expect(reduce(s, g('hold'))[0].screen).toBe('thread');
  });
});

describe('standby', () => {
  it('a chosen chat pops a banner; tap then React opens the reaction picker; it fades after 30 s', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [{ t: 'menu', id: MENU.standby }]);
    const marco = w.chats().find((c) => c.id === 'marco')!;
    const m = { id: 'n1', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text: 'yo', kind: 'text' as const };
    let fx;
    [s, fx] = reduce(s, { t: 'incoming', chat: marco, message: m });
    expect(s.screen).toBe('banner');
    expect(fx).toContainEqual({ t: 'later', ms: 30_000, action: { t: 'bannerTimeout', seq: s.banner!.seq } });
    // Tap, then React, opens the picker (Jordan, 2026-11-29); picking sends it and flashes a confirmation.
    const [picker, fx1] = reduce(reduce(s, g('tap'))[0], g('tap'));
    expect(picker.screen).toBe('react');
    expect(fx1).toEqual([]);
    const [after, fx2] = reduce(picker, g('tap'));
    expect(after.screen).toBe('standby');
    expect(after.flash?.text).toBe('❤ sent');
    expect(fx2).toContainEqual({ t: 'react', chatId: 'marco', messageId: 'n1', emoji: '❤' });
    expect(reduce(after, { t: 'flashClear', seq: after.flash!.seq })[0].flash).toBeUndefined();
    expect(reduce(picker, g('double'))[0].screen).toBe('standby');
    expect(reduce(s, { t: 'bannerTimeout', seq: s.banner!.seq })[0].screen).toBe('standby');
  });
  it('a chat you picked pops a banner even when it is muted; an unpicked muted chat stays quiet', async () => {
    // Jordan, 2026-11-26: the Telegram test bot is muted in Beeper, so it never bannered.
    const { notifies } = await import('../src/core/state');
    const w = new DemoWorld();
    const s = w.base();
    const m = { id: 'n3', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text: 'yo', kind: 'text' as const };
    const marco = w.chats().find((c) => c.id === 'marco')!;
    expect(notifies(s, { ...marco, muted: true, chosen: true }, m)).toBe(true);
    expect(notifies(s, { ...marco, muted: true, chosen: false }, m)).toBe(false);
  });
  it('with "Chosen chats only", other chats stay quiet', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [{ t: 'menu', id: MENU.chosen }, { t: 'menu', id: MENU.standby }]);
    const lena = w.chats().find((c) => c.id === 'lena')!;
    s = reduce(s, { t: 'incoming', chat: lena, message: { id: 'n2', chatId: 'lena', sender: 'Lena', mine: false, at: s.now, text: 'hey', kind: 'text' } })[0];
    expect(s.screen).toBe('standby');
  });
});

describe('banner gestures (Jordan, 2026-11-29: tap = React or Reply, hold = voice reply, double = dismiss)', () => {
  const bannerUp = () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [{ t: 'menu', id: MENU.standby }]);
    const marco = w.chats().find((c) => c.id === 'marco')!;
    s = reduce(s, { t: 'incoming', chat: marco, message: { id: 'n1', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text: 'yo', kind: 'text' } })[0];
    return s;
  };
  it('a single tap opens a React / Reply screen for that message', () => {
    const [s, fx] = reduce(bannerUp(), g('tap'));
    expect(s.screen).toBe('bannerMenu');
    expect(s.bannerMenu).toMatchObject({ cursor: 0, items: ['react', 'reply', 'open'] });
    expect(s.bannerMenu?.message.id).toBe('n1');
    expect(fx).toEqual([]);
  });
  it('React opens the picker for the banner message; Reply starts a voice reply', () => {
    const [m] = reduce(bannerUp(), g('tap'));
    const [r] = reduce(m, g('tap'));
    expect(r.screen).toBe('react');
    expect(r.react).toMatchObject({ messageId: 'n1', chatId: 'marco', back: 'standby' });
    const [l, fx] = reduce(reduce(m, g('down'))[0], g('tap'));
    expect(l.screen).toBe('listening');
    expect(l.dictation).toMatchObject({ mode: 'reply', chatId: 'marco', back: 'standby' });
    expect(fx.map((f) => f.t)).toContain('micStart');
    const [o] = reduce(reduce(reduce(m, g('down'))[0], g('down'))[0], g('tap'));
    expect(o.screen).toBe('thread');
    expect(o.thread?.chatId).toBe('marco');
  });
  it('without voice, Reply is not offered', () => {
    const [m] = reduce({ ...bannerUp(), hasVoice: false }, g('tap'));
    expect(m.bannerMenu?.items).toEqual(['react', 'open']);
  });
  it('double tap on the React / Reply screen closes it back to Standby', () => {
    const [m] = reduce(bannerUp(), g('tap'));
    expect(m.screen).toBe('bannerMenu');
    const [s, fx] = reduce(m, g('double'));
    expect(s.screen).toBe('standby');
    expect(s.bannerMenu).toBeUndefined();
    expect(fx).toEqual([]);
  });
  it('tap and hold on the banner records a voice reply straight away', () => {
    const [s, fx] = reduce(bannerUp(), g('hold'));
    expect(s.screen).toBe('listening');
    expect(s.dictation).toMatchObject({ mode: 'reply', chatId: 'marco', back: 'standby' });
    expect(fx.map((f) => f.t)).toContain('micStart');
  });
  it('double tap dismisses the banner, nothing sent', () => {
    const [s, fx] = reduce(bannerUp(), g('double'));
    expect(s.screen).toBe('standby');
    expect(s.banner).toBeUndefined();
    expect(s.react).toBeUndefined();
    expect(fx).toEqual([]);
  });
});

describe('spoken reactions (Jordan, 2026-11-25)', () => {
  it('maps words and emoji without the AI', async () => {
    const { emojiFromSpeech } = await import('../src/core/state');
    expect(emojiFromSpeech('that is hilarious')).toBe('😂');
    expect(emojiFromSpeech('thumbs up')).toBe('👍');
    expect(emojiFromSpeech('broken heart')).toBe('💔');
    expect(emojiFromSpeech('🔥')).toBe('🔥');
    expect(emojiFromSpeech('a cat in a hat')).toBeNull();
  });
  const pickerFromBanner = () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [{ t: 'menu', id: MENU.standby }]);
    const marco = w.chats().find((c) => c.id === 'marco')!;
    s = reduce(s, { t: 'incoming', chat: marco, message: { id: 'n1', chatId: 'marco', sender: 'Marco', mine: false, at: s.now, text: 'yo', kind: 'text' } })[0];
    return reduce(reduce(s, g('tap'))[0], g('tap'))[0];
  };
  const heardIn = (l: State, text: string) => reduce({ ...l, dictation: { ...l.dictation!, phase: 'finishing' } }, { t: 'heard', reqId: l.dictation!.reqId, text });
  it('hold in the picker listens; a spoken word is shown for confirmation, nothing sent yet (Jordan, 2026-11-26)', () => {
    const picker = pickerFromBanner();
    const [l] = reduce(picker, g('hold'));
    expect(l.screen).toBe('listening');
    expect(l.dictation?.mode).toBe('react');
    const [picked, fx] = heardIn(l, 'that is hilarious');
    expect(fx).toEqual([]);
    expect(picked.screen).toBe('listening');
    expect(picked.dictation).toMatchObject({ phase: 'picked', picked: '😂', pickedBy: 'word', final: 'that is hilarious' });
  });
  it('confirmed with a tap, the reaction goes out and flashes on Standby', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    const [done, fx] = reduce(heardIn(l, 'that is hilarious')[0], g('tap'));
    expect(done.screen).toBe('standby');
    expect(done.flash?.text).toBe('😂 sent');
    expect(fx).toContainEqual({ t: 'react', chatId: 'marco', messageId: 'n1', emoji: '😂' });
  });
  it('hold says it again (still a reaction to the same message); double tap goes back to the picker', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    const [picked] = heardIn(l, 'that is hilarious');
    const [again, fx] = reduce(picked, g('hold'));
    expect(again.dictation).toMatchObject({ phase: 'listening', mode: 'react', reactTo: { messageId: 'n1', chatId: 'marco', back: 'standby' } });
    expect(fx.map((f) => f.t)).toContain('micStart');
    expect(fx.map((f) => f.t)).not.toContain('react');
    const [back, fx2] = reduce(picked, g('double'));
    expect(back.screen).toBe('react');
    expect(back.react?.messageId).toBe('n1');
    expect(fx2).toEqual([]);
    // The stray release after the confirming hold never sends anything.
    expect(reduce(picked, g('release'))[1]).toEqual([]);
  });
  it('down then tap on "Say it again" listens again; on "Back" returns to the picker', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    const [picked] = heardIn(l, 'that is hilarious');
    const [again, fx] = reduce(reduce(picked, g('down'))[0], g('tap'));
    expect(again.dictation?.phase).toBe('listening');
    expect(fx.map((f) => f.t)).not.toContain('react');
    expect(reduce(reduce(reduce(picked, g('down'))[0], g('down'))[0], g('tap'))[0].screen).toBe('react');
  });
  it('anything else asks the AI, which can only pick from the drawable set; its pick waits for a tap too', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    const [choosing, fx] = reduce(l, { t: 'heard', reqId: l.dictation!.reqId, text: 'cat' });
    expect(choosing.dictation?.phase).toBe('choosing');
    const ask = fx.find((f) => f.t === 'pickEmoji');
    expect(ask && ask.t === 'pickEmoji' && ask.choices.includes('👎')).toBe(false);
    const [picked, fx2] = reduce(choosing, { t: 'emojiPicked', reqId: l.dictation!.reqId, emoji: '😍' });
    expect(fx2).toEqual([]);
    expect(picked.dictation).toMatchObject({ phase: 'picked', picked: '😍', pickedBy: 'ai' });
    const [done] = reduce(picked, g('tap'));
    expect(done.flash?.text).toBe('😍 sent');
    expect(reduce(choosing, { t: 'emojiPicked', reqId: l.dictation!.reqId, emoji: null })[0].dictation?.phase).toBe('failed');
  });
  it('a retry after "no emoji for that" is still a reaction, not a text reply', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    const [failed] = reduce({ ...l, hasAi: false }, { t: 'heard', reqId: l.dictation!.reqId, text: 'cat' });
    expect(failed.dictation?.phase).toBe('failed');
    const [again] = reduce(failed, g('hold'));
    expect(again.dictation).toMatchObject({ phase: 'listening', mode: 'react', reactTo: { messageId: 'n1' } });
  });
  it('double tap while listening goes back to the picker', () => {
    const [l] = reduce(pickerFromBanner(), g('hold'));
    expect(reduce({ ...l, now: l.now + 2000 }, g('double'))[0].screen).toBe('react');
  });
});
