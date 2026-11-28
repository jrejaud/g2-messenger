// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyConfig, type Config } from '../src/config';
import { mountPhone, STATE_KEY, type PhoneHost } from '../src/phone/phone';
import { fakeChats, fakeDeps } from '../src/phone/fakes';
import type { PhoneDeps } from '../src/phone/deps';

const tick = () => new Promise((r) => setTimeout(r, 400));
const settle = async () => { await tick(); };

function setup(config: Config = emptyConfig(), deps: PhoneDeps = fakeDeps()) {
  const root = document.createElement('main');
  document.body.replaceChildren(root);
  const saved: Config[] = [];
  const host: PhoneHost = { config: () => config, save: async (c) => { config = c; saved.push(c); }, chats: fakeChats };
  const api = mountPhone(root, host, deps);
  const step = () => root.dataset.step;
  const click = (act: string) => (root.querySelector(`[data-act="${act}"]`) as HTMLButtonElement).click();
  const type = (id: string, v: string) => {
    const i = root.querySelector<HTMLInputElement>(`#${id}`)!;
    i.value = v;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const err = () => root.querySelector('#err')?.textContent ?? '';
  return { root, host, api, saved, step, click, type, err, cfg: () => config };
}

beforeEach(() => localStorage.clear());

describe('phone step machine', () => {
  it('starts at pick and lists every Beeper network, no Slack or Discord', () => {
    const p = setup();
    expect(p.step()).toBe('pick');
    const t = p.root.textContent ?? '';
    expect(t).toContain('WhatsApp, Telegram, Signal, Instagram, Messenger, iMessage, SMS, LinkedIn, X, LINE, Google Chat, Bluesky');
    expect(t).not.toMatch(/Slack|Discord|V2/);
  });

  it('walks pick -> telegram -> code -> password -> keys -> settings', async () => {
    const p = setup();
    p.root.querySelector<HTMLInputElement>('input[value=telegram]')!.click();
    p.root.querySelector<HTMLInputElement>('input[value=telegram]')!.dispatchEvent(new Event('change'));
    p.click('continue');
    expect(p.step()).toBe('tg-phone');
    expect(p.root.textContent).toContain('Telegram runs straight from the phone. No server.');
    p.type('phone-number', '+1 555 010 0199');
    p.click('send-code');
    await settle();
    expect(p.step()).toBe('tg-code');
    p.type('code', '77777');
    p.click('sign-in');
    await settle();
    expect(p.step()).toBe('tg-2fa');
    p.type('pw', 'hunter2');
    p.click('sign-in-pw');
    await settle();
    expect(p.step()).toBe('keys');
    expect(p.cfg()).toMatchObject({ source: 'telegram', telegram: { session: 'fake-session' } });
    p.type('soniox', 'sx-fake');
    p.type('anthropic', 'an-fake');
    p.click('save-keys');
    await settle();
    expect(p.step()).toBe('settings');
    expect(p.cfg().keys).toEqual({ soniox: 'sx-fake', anthropic: 'an-fake' });
  });

  it('goes straight to keys when there is no 2FA', async () => {
    const p = setup();
    p.root.querySelector<HTMLInputElement>('input[value=telegram]')!.dispatchEvent(new Event('change'));
    p.click('continue');
    p.type('phone-number', '+15550100199');
    p.click('send-code');
    await settle();
    p.type('code', '12345');
    p.click('sign-in');
    await settle();
    expect(p.step()).toBe('keys');
  });

  it('shows inline errors: invalid number, wrong code, wrong password', async () => {
    const p = setup();
    p.root.querySelector<HTMLInputElement>('input[value=telegram]')!.dispatchEvent(new Event('change'));
    p.click('continue');
    p.type('phone-number', '12');
    p.click('send-code');
    await settle();
    expect(p.step()).toBe('tg-phone');
    expect(p.err()).toMatch(/does not accept that number/);
    p.type('phone-number', '+15550100199');
    p.click('send-code');
    await settle();
    p.type('code', '00000');
    p.click('sign-in');
    await settle();
    expect(p.step()).toBe('tg-code');
    expect(p.err()).toMatch(/code is wrong/);
    p.type('code', '77777');
    p.click('sign-in');
    await settle();
    p.type('pw', 'nope');
    p.click('sign-in-pw');
    await settle();
    expect(p.step()).toBe('tg-2fa');
    expect(p.err()).toMatch(/Wrong password/);
  });

  it('a failed Beeper test keeps you on the relay screen and saves nothing', async () => {
    const p = setup();
    p.click('continue'); // beeper is the default choice
    expect(p.step()).toBe('beeper');
    p.type('relay', 'wss://my-computer.local:8787');
    p.type('token', 'bad');
    p.click('connect');
    await settle();
    expect(p.step()).toBe('beeper');
    expect(p.err()).toMatch(/rejected the token/);
    expect(p.saved).toHaveLength(0);
    p.type('token', 'good');
    p.click('connect');
    await settle();
    expect(p.step()).toBe('keys');
    expect(p.cfg().beeper).toEqual({ url: 'wss://my-computer.local:8787', token: 'good' });
  });

  it('back returns one step', async () => {
    const p = setup();
    p.click('continue');
    expect(p.step()).toBe('beeper');
    p.click('back');
    expect(p.step()).toBe('pick');
  });

  it('resumes at the same step after a remount', async () => {
    const a = setup();
    a.click('continue');
    a.type('relay', 'wss://x');
    expect(JSON.parse(localStorage.getItem(STATE_KEY)!).step).toBe('beeper');
    const b = setup();
    expect(b.step()).toBe('beeper');
    b.click('back');
    expect(b.step()).toBe('pick');
  });

  it('opens at settings when already connected, and saves chosen chats from the picker', async () => {
    const p = setup({ ...emptyConfig(), source: 'beeper', beeper: { url: 'wss://x', token: 't' } });
    expect(p.step()).toBe('settings');
    p.click('open-picker');
    expect(p.step()).toBe('picker');
    const boxes = p.root.querySelectorAll<HTMLInputElement>('.list input[type=checkbox]');
    expect(boxes).toHaveLength(fakeChats().length);
    boxes[0]!.checked = true;
    boxes[0]!.dispatchEvent(new Event('change'));
    boxes[3]!.checked = true;
    boxes[3]!.dispatchEvent(new Event('change'));
    p.click('save-chosen');
    await settle();
    expect(p.step()).toBe('settings');
    expect(p.cfg().chosen).toEqual(['c0', 'c3']);
    expect(p.root.textContent).toContain('Marco');
  });

  it('openPicker() jumps to the picker', () => {
    const p = setup({ ...emptyConfig(), source: 'beeper', beeper: { url: 'wss://x', token: 't' } });
    p.api.openPicker();
    expect(p.step()).toBe('picker');
  });

  it('skipping AI drops the Anthropic key but keeps the speech key', async () => {
    const p = setup({ ...emptyConfig(), source: 'beeper', beeper: { url: 'wss://x', token: 't' }, keys: { anthropic: 'old' } });
    p.click('open-keys');
    p.type('soniox', 'sx');
    p.click('skip-ai');
    await settle();
    expect(p.cfg().keys).toEqual({ soniox: 'sx' });
    expect(p.step()).toBe('settings');
  });
});

describe('0.4.0 settings: groups in Messages and per-network visibility (Jordan, 2026-11-27)', () => {
  const connected = (): Config => ({ ...emptyConfig(), source: 'beeper', beeper: { url: 'wss://x', token: 't' } });

  it('the close-groups picker lists only groups and saves them to config.close', async () => {
    const p = setup(connected());
    p.click('open-close-picker');
    expect(p.step()).toBe('close-picker');
    const rows = [...p.root.querySelectorAll<HTMLInputElement>('.list input[type=checkbox]')];
    const groups = fakeChats().filter((c) => c.kind === 'group');
    expect(rows.map((r) => r.value)).toEqual(groups.map((c) => c.id));
    rows[0]!.checked = true;
    rows[0]!.dispatchEvent(new Event('change'));
    p.click('save-close');
    await settle();
    expect(p.step()).toBe('settings');
    expect(p.cfg().close).toEqual([groups[0]!.id]);
    expect(p.root.textContent).toContain(groups[0]!.title);
  });

  it('shows every network present, Discord at Nothing by default, and saves a change at once', async () => {
    const root = document.createElement('main');
    document.body.replaceChildren(root);
    let config = connected();
    const host: PhoneHost = { config: () => config, save: async (c) => { config = c; }, chats: fakeChats, networks: () => ['Discord', 'WhatsApp'] };
    mountPhone(root, host, fakeDeps());
    const sels = [...root.querySelectorAll<HTMLSelectElement>('select[data-network]')];
    const names = sels.map((s) => s.dataset.network);
    expect(names).toEqual([...new Set([...fakeChats().map((c) => c.network), 'Discord'])].sort());
    const discord = sels.find((s) => s.dataset.network === 'Discord')!;
    expect(discord.value).toBe('none');
    expect(sels.find((s) => s.dataset.network === 'Signal')!.value).toBe('all');
    const wa = sels.find((s) => s.dataset.network === 'WhatsApp')!;
    wa.value = 'dms';
    wa.dispatchEvent(new Event('change'));
    await settle();
    expect(config.networks).toEqual({ Discord: 'none', WhatsApp: 'dms' });
  });
});
