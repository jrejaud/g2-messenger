// 0.4.0 (Jordan, 2026-11-27, real-G2 test): the gallery, Messages vs Groups, and per-network visibility.
import { describe, expect, it } from 'vitest';
import { GALLERY_PHOTO, layout } from '../src/core/layout';
import { MENU, actionItems, galleryPhotos, inboxChats, menuItems, reduce, selectedMessage, type Action, type State } from '../src/core/state';
import { threadWindow } from '../src/core/thread-lines';
import { threadLines } from '../src/core/thread-lines';
import type { Chat, Message, Source, SourceEvent } from '../src/core/types';
import { visible, visibilityOf } from '../src/core/visibility';
import { emptyConfig, migrate } from '../src/config';
import { DemoWorld } from '../src/dev/demo-world';
import { LensApp } from '../src/lens/app';

const g = (x: 'up' | 'down' | 'tap' | 'double' | 'hold'): Action => ({ t: 'gesture', g: x });

/** Open the actions list and pick the item by id. */
function pickAction(w: DemoWorld, s: State, id: string): State {
  const opened = w.step(s, g('tap'));
  const items = opened.actions?.items ?? [];
  const i = items.indexOf(id as never);
  if (i < 0) throw new Error(`no ${id} in ${items.join(',')}`);
  return w.steps(opened, [...Array(i).fill(g('down')), g('tap')]);
}

const marcoPhotos = (w: DemoWorld): Message[] => w.messages('marco').filter((m) => m.kind === 'photo');

describe('gallery mode', () => {
  it('the actions list offers Gallery only when the chat has photos', () => {
    const w = new DemoWorld();
    const marco = w.steps(w.base(), [g('tap'), g('tap')]);
    expect(marco.actions?.items).toContain('gallery');
    const priya = w.steps(w.base(), [g('down'), g('tap'), g('tap')]);
    expect(priya.thread?.chatId).toBe('priya');
    expect(priya.actions?.items).not.toContain('gallery');
  });

  it('opens on the photo in the current view', () => {
    const w = new DemoWorld();
    const s = pickAction(w, w.steps(w.base(), [g('tap')]), 'gallery');
    expect(s.screen).toBe('gallery');
    // The newest view holds the captionless photo from 30 minutes ago.
    expect(s.gallery?.messageId).toBe(marcoPhotos(w).at(-1)!.id);
  });

  it('opens on the nearest photo when none is in view, and the thread stays where it was after double tap', () => {
    const w = new DemoWorld();
    const opened = w.steps(w.base(), [g('tap')]);
    const at = opened.now - 3_600_000;
    const msg = (i: number, kind: Message['kind'] = 'text'): Message => ({ id: `n${i}`, chatId: 'marco', sender: 'Marco', mine: false, at: at + i * 1000, text: `line ${i}`, kind });
    // Two photos far above the newest view; the later one is nearer.
    const messages = [msg(0, 'photo'), msg(1), msg(2, 'photo'), ...Array.from({ length: 20 }, (_, i) => msg(i + 3))];
    const s0 = w.step(opened, { t: 'thread', chatId: 'marco', messages });
    const lines = threadLines(s0);
    const win = threadWindow(lines.length, s0.thread!.back);
    expect(lines.slice(win.top, win.top + 7).join('\n')).not.toContain('[photo]');
    const s1 = w.step(s0, g('up'));
    const s = pickAction(w, s1, 'gallery');
    expect(s.gallery?.messageId).toBe('n2');
    const back = w.step(s, g('double'));
    expect(back.screen).toBe('thread');
    expect(back.thread?.back).toBe(s1.thread?.back);
  });

  it('swipe up goes to the older photo, swipe down to the newer, each loading its tiles', () => {
    const w = new DemoWorld();
    const open = pickAction(w, w.steps(w.base(), [g('tap')]), 'gallery');
    const photos = marcoPhotos(w);
    const [up, fx] = reduce(open, g('up'));
    expect(up.gallery?.messageId).toBe(photos.at(-2)!.id);
    expect(fx).toContainEqual({ t: 'photo', chatId: 'marco', messageId: photos.at(-2)!.id });
    const down = w.step(up, g('down'));
    expect(down.gallery?.messageId).toBe(photos.at(-1)!.id);
    // At the newest photo, down stays.
    expect(w.step(down, g('down')).gallery?.messageId).toBe(photos.at(-1)!.id);
  });

  it('past the oldest loaded photo, swipe up loads an older page and lands on its newest photo', () => {
    const w = new DemoWorld();
    let s = pickAction(w, w.steps(w.base(), [g('tap')]), 'gallery');
    s = { ...s, thread: { ...s.thread!, complete: false, loading: false }, gallery: { ...s.gallery!, messageId: marcoPhotos(w)[0]!.id } };
    const [seeking, fx] = reduce(s, g('up'));
    expect(fx[0]).toMatchObject({ t: 'loadOlder', chatId: 'marco' });
    expect(seeking.gallery?.seeking).toBe(true);
    expect(layout(seeking).boxes.find((b) => b.name === 'hdr')!.text).toContain('older');
    const old: Message[] = [
      { id: 'old-1', chatId: 'marco', sender: 'Marco', mine: false, at: s.thread!.messages[0]!.at - 9e6, text: 'Old photo', kind: 'photo' },
      { id: 'old-2', chatId: 'marco', sender: 'Marco', mine: false, at: s.thread!.messages[0]!.at - 8e6, text: 'hi', kind: 'text' },
    ];
    const [landed, fx2] = reduce(seeking, { t: 'thread', chatId: 'marco', messages: old, older: true });
    expect(landed.gallery).toMatchObject({ messageId: 'old-1', seeking: false });
    expect(fx2).toContainEqual({ t: 'photo', chatId: 'marco', messageId: 'old-1' });
  });

  it('a chat whose first page has no photo fetches older pages to find one, then offers Gallery', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [g('down'), g('tap')]); // Priya: no photos
    expect(s.thread?.chatId).toBe('priya');
    s = { ...s, thread: { ...s.thread!, complete: false, loading: true, messages: [] } };
    const page: Message[] = w.messages('priya');
    const [probing, fx] = reduce(s, { t: 'thread', chatId: 'priya', messages: page });
    expect(fx).toEqual([{ t: 'loadOlder', chatId: 'priya', before: page[0]!.id }]);
    const older: Message = { id: 'p-old', chatId: 'priya', sender: 'Priya', mine: false, at: page[0]!.at - 1e7, text: 'Venue', kind: 'photo' };
    const [found, fx2] = reduce(probing, { t: 'thread', chatId: 'priya', messages: [older], older: true });
    expect(fx2).toEqual([]);
    expect(actionItems(found, selectedMessage(found)!)).toContain('gallery');
  });

  it('stops probing after a few pages', () => {
    const w = new DemoWorld();
    let s = w.steps(w.base(), [g('down'), g('tap')]);
    s = { ...s, thread: { ...s.thread!, complete: false, loading: true, messages: [] } };
    let [n, fx] = reduce(s, { t: 'thread', chatId: 'priya', messages: w.messages('priya') });
    let fetches = 0;
    while (fx.some((f) => f.t === 'loadOlder') && fetches < 10) {
      fetches++;
      const first = n.thread!.messages[0]!;
      [n, fx] = reduce(n, { t: 'thread', chatId: 'priya', older: true, messages: [{ ...first, id: `t-${fetches}`, at: first.at - 1000, kind: 'text' }] });
    }
    expect(fetches).toBe(3);
  });

  it('lays out the photo on the left half and who, when and the caption beside it', () => {
    const w = new DemoWorld();
    const s = pickAction(w, w.steps(w.base(), [g('tap'), ...Array(5).fill(g('up'))]), 'gallery');
    const m = galleryPhotos(s).photos[galleryPhotos(s).index]!;
    const p = layout(s);
    expect(p.images).toEqual([
      { id: 10, name: 'tile0', x: 0, y: 0, w: 288, h: 144 },
      { id: 11, name: 'tile1', x: 0, y: 144, w: 288, h: 144 },
    ]);
    expect(GALLERY_PHOTO).toEqual({ w: 288, h: 288 });
    const text = (n: string) => p.boxes.find((b) => b.name === n)!.text;
    expect(text('who')).toBe('Marco');
    expect(text('when')).toMatch(/\d\d:\d\d$/);
    if (m.text) expect(text('caption')).toContain(m.text.split(' ')[0]);
    for (const b of p.boxes) expect(b.x + b.w <= 288 || b.x >= 288 || b.name === 'input').toBe(true);
    expect(text('hdr')).toMatch(/GALLERY .*\d\/\d/);
  });

  it('a photo that fails to load drops the tiles and says so', () => {
    const w = new DemoWorld();
    const s = pickAction(w, w.steps(w.base(), [g('tap')]), 'gallery');
    const failed = reduce(s, { t: 'photo', messageId: s.gallery!.messageId, ok: false })[0];
    const p = layout(failed);
    expect(p.images).toEqual([]);
    expect(p.boxes.find((b) => b.name === 'caption')!.text).toContain('Could not load');
  });
  it('while a photo loads: no image tiles (the last photo never sits under the new caption), a placeholder and loading… in the header', () => {
    // Jordan, 2026-11-27: "how can we have a loading indicator for images?"
    const w = new DemoWorld();
    const opened = pickAction(w, w.steps(w.base(), [g('tap')]), 'gallery');
    // The demo world answers the photo fetch at once; on the glasses it takes seconds.
    const s: State = { ...opened, gallery: { ...opened.gallery!, status: 'loading' } };
    const loading = layout(s);
    expect(loading.images).toEqual([]);
    expect(loading.boxes.find((b) => b.name === 'loading')!.text).toContain('Loading photo');
    expect(loading.boxes.find((b) => b.name === 'hdr')!.text).toContain('loading');
    const shown = layout(reduce(s, { t: 'photo', messageId: s.gallery!.messageId, ok: true })[0]);
    expect(shown.images).toHaveLength(2);
    expect(shown.boxes.find((b) => b.name === 'loading')).toBeUndefined();
  });
});

describe('Messages vs Groups', () => {
  it('Messages holds DMs and close groups; Groups holds every other group and channel', () => {
    const w = new DemoWorld();
    const s = w.base();
    const ids = inboxChats(s).map((c) => c.id);
    expect(ids).toContain('marco');
    expect(ids).toContain('crew'); // marked close
    expect(ids).not.toContain('climb');
    expect(ids).not.toContain('nomads');
    const groups = w.step(s, { t: 'menu', id: MENU.groups });
    const gids = inboxChats(groups).map((c) => c.id);
    expect(gids).toEqual(expect.arrayContaining(['climb', 'nomads', 'founders', 'flat', 'ch-even']));
    expect(gids).not.toContain('marco');
    expect(gids).not.toContain('crew');
    expect(layout(groups).boxes[0]!.text).toMatch(/^GROUPS/);
  });

  it('the glasses menu switches between the two lists, and double tap still exits from either', () => {
    const w = new DemoWorld();
    const s = w.base();
    expect(menuItems(s).map((m) => m.label)).toContain('Groups');
    const groups = w.step(w.steps(s, [g('down'), g('down')]), { t: 'menu', id: MENU.groups });
    expect(groups.inboxCursor).toBe(0);
    expect(menuItems(groups).map((m) => m.label)).toContain('Messages');
    expect(menuItems(groups).map((m) => m.label)).not.toContain('Groups');
    expect(reduce(groups, g('double'))[1]).toEqual([{ t: 'exit' }]);
    const back = w.step(groups, { t: 'menu', id: MENU.messages });
    expect(back.list).toBe('messages');
    expect(inboxChats(back).map((c) => c.id)).toContain('marco');
  });

  it('switching lists from a thread lands on the inbox of that list', () => {
    const w = new DemoWorld();
    const s = w.step(w.steps(w.base(), [g('tap')]), { t: 'menu', id: MENU.groups });
    expect(s.screen).toBe('inbox');
    expect(s.thread).toBeUndefined();
    expect(s.list).toBe('groups');
  });
});

describe('per-network visibility', () => {
  const chat = (network: string, kind: Chat['kind']) => ({ network, kind });
  it('DMs and groups, DMs only, or nothing; Discord defaults to nothing', () => {
    expect(visible(chat('WhatsApp', 'group'), {})).toBe(true);
    expect(visible(chat('WhatsApp', 'group'), { WhatsApp: 'dms' })).toBe(false);
    expect(visible(chat('WhatsApp', 'channel'), { WhatsApp: 'dms' })).toBe(false);
    expect(visible(chat('WhatsApp', 'dm'), { WhatsApp: 'dms' })).toBe(true);
    expect(visible(chat('Signal', 'dm'), { Signal: 'none' })).toBe(false);
    expect(visibilityOf('Discord', undefined)).toBe('none');
    expect(visible(chat('Discord', 'dm'), {})).toBe(false);
    expect(visible(chat('Discord', 'dm'), { Discord: 'all' })).toBe(true);
  });

  it('a config saved by 0.3.x gains the defaults: no close groups, Discord hidden', () => {
    const old = { keys: {}, chosen: ['a'], source: 'beeper' as const, beeper: { url: 'wss://x', token: 't' } };
    const c = migrate(old);
    expect(c.close).toEqual([]);
    expect(c.networks).toEqual({ Discord: 'none' });
    expect(c.chosen).toEqual(['a']);
    expect(migrate({ ...old, networks: { Discord: 'all', Signal: 'dms' } }).networks).toEqual({ Discord: 'all', Signal: 'dms' });
    expect(emptyConfig().networks.Discord).toBe('none');
  });

  it('the lens drops hidden chats from the list and never pops a banner for them', async () => {
    const chats: Chat[] = [
      { id: 'd1', title: 'Gaming server', network: 'Discord', unread: 1, lastAt: 1, lastText: '', kind: 'group' },
      { id: 'w1', title: 'Big WhatsApp group', network: 'WhatsApp', unread: 1, lastAt: 2, lastText: '', kind: 'group' },
      { id: 'w2', title: 'Ana', network: 'WhatsApp', unread: 0, lastAt: 3, lastText: '', kind: 'dm' },
      { id: 't1', title: 'Siblings demo', network: 'Telegram', unread: 0, lastAt: 4, lastText: '', kind: 'group' },
    ];
    let emit: (e: SourceEvent) => void = () => {};
    const src: Source = {
      kind: 'beeper', start: async () => {}, stop: async () => {}, chats: async () => chats, messages: async () => [],
      send: async () => { throw new Error('no'); }, react: async () => {}, markRead: async () => {},
      on: (cb) => { emit = cb; return () => {}; },
    };
    const ok = async () => true;
    const bridge = { createStartUpPageContainer: ok, rebuildPageContainer: ok, textContainerUpgrade: ok, updateImageRawData: ok } as never;
    const app = new LensApp(bridge, { source: null });
    await app.connect({ source: src, networks: { Discord: 'none', WhatsApp: 'dms' }, close: ['t1'] });
    expect(app.state.chats.map((c) => c.id).sort()).toEqual(['t1', 'w2']);
    expect(app.state.chats.find((c) => c.id === 't1')?.close).toBe(true);
    expect([...app.networksSeen].sort()).toEqual(['Discord', 'Telegram', 'WhatsApp']);
    app.dispatch({ t: 'menu', id: MENU.standby });
    const msg = (chatId: string): Message => ({ id: `m-${chatId}`, chatId, sender: 'X', mine: false, at: Date.now(), text: 'hey', kind: 'text' });
    emit({ t: 'message', chat: chats[0]!, message: msg('d1') });
    emit({ t: 'message', chat: chats[1]!, message: msg('w1') });
    expect(app.state.screen).toBe('standby');
    emit({ t: 'message', chat: chats[2]!, message: msg('w2') });
    expect(app.state.screen).toBe('banner');
    app.stop();
  });
});
