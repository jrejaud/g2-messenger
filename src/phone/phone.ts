// Phone setup page (P1-P6): plain DOM in <main id="phone">. A step machine, persisted so leaving mid-setup resumes.
import { isComplete, type Config } from '../config';
import type { Chat } from '../core/types';
import { VISIBILITY_LABELS, visibilityOf, type Visibility } from '../core/visibility';
import { defaultDeps, explain, type LoginLike, type PhoneDeps } from './deps';

export interface PhoneHost {
  config(): Config;
  save(c: Config): Promise<void>;
  chats(): Chat[];
  /** Every network the source listed, hidden ones included (the lens drops hidden chats from chats()). */
  networks?(): string[];
  /** The glasses as the SDK last reported them (battery %, charging), when known. */
  glasses?(): { battery?: number; charging?: boolean } | null;
}

export type Step = 'pick' | 'tg-phone' | 'tg-code' | 'tg-2fa' | 'beeper' | 'keys' | 'settings' | 'picker' | 'close-picker';
export const STATE_KEY = 'messenger.phone.state.v1';

interface State {
  step: Step;
  stack: Step[];
  choice: 'beeper' | 'telegram';
  phone: string;
}

const BEEPER_NETWORKS = 'WhatsApp, Telegram, Signal, Instagram, Messenger, iMessage, SMS, LinkedIn, X, LINE, Google Chat, Bluesky';
const LANGS: [string, string][] = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['vi', 'Vietnamese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']];
const STEPS: Step[] = ['pick', 'tg-phone', 'tg-code', 'tg-2fa', 'beeper', 'keys', 'settings', 'picker', 'close-picker'];

type Kid = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | undefined> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids) if (k) el.append(k);
  return el;
}

export function mountPhone(root: HTMLElement, host: PhoneHost, deps: PhoneDeps = defaultDeps()): { openPicker(): void; refresh(): void } {
  const load = (): State => {
    const fallback: State = { step: isComplete(host.config()) ? 'settings' : 'pick', stack: [], choice: 'beeper', phone: '' };
    try {
      const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? '') as Partial<State>;
      if (s.step && STEPS.includes(s.step)) return { ...fallback, ...s, stack: (s.stack ?? []).filter((x) => STEPS.includes(x)) };
    } catch { /* first run */ }
    return fallback;
  };
  const st = load();
  const persist = (): void => {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch { /* private mode: resume is best effort */ }
  };

  let busy = false;
  let error = '';
  let notice = '';
  let login: LoginLike | null = null;
  let draft: Partial<{ phone: string; apiId: string; apiHash: string; code: string; pw: string; url: string; token: string; soniox: string; anthropic: string; chosen: Set<string>; close: Set<string>; lang: Set<string> }> = {};

  const go = (step: Step, push = true): void => {
    if (push && st.step !== step) st.stack.push(st.step);
    st.step = step;
    error = notice = '';
    busy = false;
    persist();
    render();
  };
  const back = (): void => {
    const prev = st.stack.pop();
    if (!prev) return;
    st.step = prev;
    error = notice = '';
    persist();
    render();
  };
  const reset = (step: Step): void => {
    st.stack = [];
    go(step, false);
  };

  /** Runs an async action with a busy state; an error shows inline. */
  const run = async (fn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    error = notice = '';
    render();
    try {
      await fn();
    } catch (e) {
      error = explain(e);
    }
    if (busy) {
      busy = false;
      render();
    }
  };

  const tgApp = (): { apiId: number; apiHash: string } | null => {
    const id = Number(draft.apiId ?? '');
    if (id && draft.apiHash) return { apiId: id, apiHash: draft.apiHash.trim() };
    return deps.builtinApp();
  };

  async function sendCode(): Promise<void> {
    const phone = (draft.phone ?? st.phone).trim();
    if (!phone) throw new Error('Enter your phone number first.');
    const app = tgApp();
    if (!app) throw new Error('This build has no Telegram app id. Open "Advanced" and add your own api_id and api_hash.');
    await login?.close().catch(() => {});
    login = deps.telegram(app.apiId, app.apiHash);
    await login.sendCode(phone);
    st.phone = phone;
    draft.code = '';
    go('tg-code');
  }

  async function finishTelegram(session: string): Promise<void> {
    const own = Number(draft.apiId ?? '') && draft.apiHash ? { apiId: Number(draft.apiId), apiHash: draft.apiHash.trim() } : {};
    await host.save({ ...host.config(), source: 'telegram', beeper: undefined, telegram: { session, ...own } });
    await login?.close().catch(() => {});
    login = null;
    draft = { ...draft, pw: '', code: '' };
    go('keys');
  }

  async function submitCode(): Promise<void> {
    const code = (draft.code ?? '').replace(/\D/g, '');
    if (code.length < 5) throw new Error('Enter the code from your Telegram app.');
    if (!login) {
      // Resumed after a reload: the old login is gone. Send a fresh code.
      await sendCode();
      notice = 'That login had ended, so we sent a new code. Enter it here.';
      render();
      return;
    }
    const r = await login.code(code);
    if (r === 'password') return go('tg-2fa');
    await finishTelegram(r.session);
  }

  async function submitPassword(): Promise<void> {
    if (!login) throw new Error('That login ended. Go back and send a new code.');
    if (!draft.pw) throw new Error('Enter your Telegram cloud password.');
    await finishTelegram((await login.password(draft.pw)).session);
  }

  async function connectBeeper(): Promise<void> {
    const url = (draft.url ?? host.config().beeper?.url ?? '').trim();
    const token = (draft.token ?? host.config().beeper?.token ?? '').trim();
    if (!/^wss?:\/\/\S+/.test(url)) throw new Error('The relay address starts with wss:// (or ws:// on your own network).');
    if (!token) throw new Error('Paste the Beeper access token.');
    await deps.testRelay(url, token);
    await host.save({ ...host.config(), source: 'beeper', telegram: undefined, beeper: { url, token } });
    go('keys');
  }

  async function saveKeys(skipAi: boolean): Promise<void> {
    const cur = host.config();
    const keys = { ...cur.keys };
    const soniox = (draft.soniox ?? cur.keys.soniox ?? '').trim();
    const anthropic = (draft.anthropic ?? cur.keys.anthropic ?? '').trim();
    if (soniox) keys.soniox = soniox; else delete keys.soniox;
    if (skipAi) delete keys.anthropic; else if (anthropic) keys.anthropic = anthropic; else delete keys.anthropic;
    await host.save({ ...cur, keys });
    draft.soniox = draft.anthropic = undefined;
    reset('settings');
  }

  async function saveChosen(): Promise<void> {
    await host.save({ ...host.config(), chosen: [...(draft.chosen ?? new Set(host.config().chosen))] });
    draft.chosen = undefined;
    back();
  }

  async function saveClose(): Promise<void> {
    await host.save({ ...host.config(), close: [...(draft.close ?? new Set(host.config().close))] });
    draft.close = undefined;
    back();
  }

  async function saveNetwork(network: string, v: Visibility): Promise<void> {
    const c = host.config();
    await host.save({ ...c, networks: { ...c.networks, [network]: v } });
    notice = 'Saved.';
  }

  async function saveLang(): Promise<void> {
    const lang = [...(draft.lang ?? new Set(host.config().lang ?? ['en']))];
    await host.save({ ...host.config(), lang: lang.length ? lang : ['en'] });
    notice = 'Saved.';
  }

  // ---- view helpers
  const field = (id: string, label: string, opts: { value?: string; type?: string; placeholder?: string; inputmode?: string; autocomplete?: string; hint?: string; key: keyof typeof draft; mono?: boolean }): HTMLElement => {
    const input = h('input', {
      id, type: opts.type ?? 'text', value: opts.value ?? '', placeholder: opts.placeholder, inputmode: opts.inputmode,
      autocomplete: opts.autocomplete ?? 'off', autocapitalize: 'off', spellcheck: 'false', class: opts.mono ? 'mono' : undefined,
      'aria-describedby': error ? 'err' : opts.hint ? `${id}-hint` : undefined, 'aria-invalid': error ? 'true' : undefined,
    });
    input.addEventListener('input', () => { (draft as Record<string, unknown>)[opts.key] = input.value; });
    return h('div', { class: 'field' }, h('label', { for: id }, label), input, opts.hint && h('p', { id: `${id}-hint`, class: 'hint' }, opts.hint));
  };
  const btn = (label: string, act: string, cls: string, onClick: () => void, opts: { busyLabel?: string; disabled?: boolean } = {}): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: `btn ${cls}${busy ? ' is-busy' : ''}`, 'data-act': act, disabled: busy || opts.disabled, 'aria-busy': busy ? 'true' : undefined }, busy && opts.busyLabel ? opts.busyLabel : label);
    b.addEventListener('click', onClick);
    return b;
  };
  const link = (label: string, act: string, onClick: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'linkbtn', 'data-act': act, disabled: busy }, label);
    b.addEventListener('click', onClick);
    return b;
  };
  const header = (title: string, sub: string, badge?: Node | string): HTMLElement =>
    h('header', { class: 'head' }, h('div', {}, h('h1', { id: 'title', tabindex: '-1' }, title), h('p', { class: 'sub' }, sub)), badge && h('span', { class: badge === 'Connected' ? 'badge ok' : 'badge' }, badge));
  const errorBox = (): HTMLElement =>
    h('div', { id: 'err', class: 'msg', 'data-error-ok': true, role: 'alert', 'aria-live': 'assertive' }, error && h('p', { class: 'error' }, error), notice && h('p', { class: 'note' }, notice));
  const stepNo = (n: number): string => `Step ${n} of 3`;
  const backLink = (): HTMLElement | null => (st.stack.length ? (() => { const b = link('Back', 'back', back); b.classList.add('back'); return b; })() : null);
  const actions = (...b: Kid[]): HTMLElement => h('div', { class: 'actions' }, ...b);
  const screen = (name: string, ...kids: Kid[]): HTMLElement => h('section', { class: 'screen', 'data-step': name }, ...kids);
  const chatTitle = (id: string): string => host.chats().find((c) => c.id === id)?.title ?? id;

  // ---- screens
  function viewPick(): HTMLElement {
    const opt = (v: 'beeper' | 'telegram', title: string, body: string): HTMLElement => {
      const l = h('label', { class: `opt${st.choice === v ? ' on' : ''}` });
      const r = h('input', { type: 'radio', name: 'source', value: v, checked: st.choice === v });
      r.addEventListener('change', () => { st.choice = v; persist(); render(); });
      l.append(r, h('span', { class: 'opt-title' }, title), h('span', { class: 'opt-body' }, body));
      return l;
    };
    return screen('pick',
      header('Messenger', 'Your chats on the glasses', stepNo(1)),
      h('fieldset', { class: 'opts' },
        h('legend', {}, 'Where are your chats?'),
        opt('beeper', BEEPER_NETWORKS, 'via Beeper · needs Beeper Desktop on a computer'),
        opt('telegram', 'Telegram', 'straight from this phone, nothing to install')),
      actions(btn('Continue', 'continue', 'primary', () => go(st.choice === 'telegram' ? 'tg-phone' : 'beeper')), backLink()));
  }

  function viewTgPhone(): HTMLElement {
    const own = deps.builtinApp() === null;
    const adv = h('details', { class: 'adv', open: own }, h('summary', {}, 'Advanced: use your own api_id/api_hash'),
      h('div', { class: 'adv-body' },
        field('api-id', 'api_id', { key: 'apiId', value: draft.apiId, inputmode: 'numeric', hint: 'From my.telegram.org, API development tools.' }),
        field('api-hash', 'api_hash', { key: 'apiHash', value: draft.apiHash, mono: true })));
    return screen('tg-phone',
      header('Sign in to Telegram', 'Your own account, read and reply', stepNo(2)),
      field('phone-number', 'Phone number', { key: 'phone', value: draft.phone ?? st.phone, type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '+1 555 010 0199', hint: 'Telegram sends the code to your Telegram app on another device, not by SMS. Telegram runs straight from the phone. No server.' }),
      adv, errorBox(),
      actions(btn('Send code', 'send-code', 'primary', () => void run(sendCode), { busyLabel: 'Sending…' }), backLink()));
  }

  function viewTgCode(): HTMLElement {
    return screen('tg-code',
      header('Enter the code', 'Sent to your Telegram app', stepNo(2)),
      field('code', 'Login code', { key: 'code', value: draft.code, inputmode: 'numeric', autocomplete: 'one-time-code', mono: true, placeholder: '12345' }),
      h('p', { class: 'hint' }, "Didn't get it? ", link('Send again', 'resend', () => void run(async () => { await sendCode(); notice = 'A new code is on its way.'; render(); }))),
      errorBox(),
      actions(btn('Sign in', 'sign-in', 'primary', () => void run(submitCode), { busyLabel: 'Signing in…' }), backLink()));
  }

  function viewTg2fa(): HTMLElement {
    return screen('tg-2fa',
      header('Cloud password', 'This account has two-step verification', stepNo(2)),
      field('pw', 'Telegram password', { key: 'pw', type: 'password', value: draft.pw, autocomplete: 'current-password' }),
      errorBox(),
      actions(btn('Sign in', 'sign-in-pw', 'primary', () => void run(submitPassword), { busyLabel: 'Signing in…' }), backLink()));
  }

  function viewBeeper(): HTMLElement {
    const cur = host.config().beeper;
    return screen('beeper',
      header('Connect Beeper', 'Every network Beeper bridges', stepNo(2)),
      h('ol', { class: 'card steps' },
        h('li', {}, 'On the computer running Beeper Desktop, start the Messenger relay (one command, see the README). It prints an address.'),
        h('li', {}, 'In Beeper Desktop: Settings → Developers → turn on the API and create an access token.')),
      field('relay', 'Relay address', { key: 'url', value: draft.url ?? cur?.url, type: 'url', inputmode: 'url', placeholder: 'wss://my-computer.local:8787' }),
      field('token', 'Beeper access token', { key: 'token', value: draft.token ?? cur?.token, type: 'password', placeholder: 'Paste token', mono: true }),
      errorBox(),
      actions(btn('Connect Beeper', 'connect', 'primary', () => void run(connectBeeper), { busyLabel: 'Testing relay…' }), backLink()));
  }

  function viewKeys(): HTMLElement {
    const k = host.config().keys;
    return screen('keys',
      header('Keys', 'Saved on this phone only', stepNo(3)),
      h('div', { class: 'card' }, h('h2', {}, 'Speech to text'),
        field('soniox', 'Soniox API key', { key: 'soniox', value: draft.soniox ?? k.soniox, type: 'password', mono: true, hint: 'For replying by voice. Without it, hold-to-talk is off.' })),
      h('div', { class: 'card' }, h('h2', {}, 'AI'),
        field('anthropic', 'Anthropic API key', { key: 'anthropic', value: draft.anthropic ?? k.anthropic, type: 'password', mono: true, hint: 'Quick replies, writing a reply from what you say, translate, catch-up and channel digests. Without it, the AI rows are hidden.' })),
      errorBox(),
      actions(btn('Save', 'save-keys', 'primary', () => void run(() => saveKeys(false)), { busyLabel: 'Saving…' }), btn('Skip AI for now', 'skip-ai', 'ghost', () => void run(() => saveKeys(true))), backLink()));
  }

  function viewSettings(): HTMLElement {
    const c = host.config();
    const chosen = c.chosen.map((id) => h('li', { class: 'chip on' }, chatTitle(id)));
    const close = c.close.map((id) => h('li', { class: 'chip on' }, chatTitle(id)));
    const lang = new Set(draft.lang ?? c.lang ?? ['en']);
    const langBox = h('div', { class: 'chips' }, ...LANGS.map(([code, name]) => {
      const cb = h('input', { type: 'checkbox', value: code, checked: lang.has(code) });
      cb.addEventListener('change', () => { cb.checked ? lang.add(code) : lang.delete(code); draft.lang = lang; void run(saveLang); });
      return h('label', { class: 'chip pick' }, cb, h('span', {}, name));
    }));
    const sourceName = c.source === 'telegram' ? 'Telegram' : c.source === 'beeper' ? 'Beeper' : 'Not connected';
    const count = host.chats().length;
    return screen('settings',
      header("Messenger", glassesLine(), isComplete(c) ? "Connected" : "Not connected"),
      h('div', { class: 'card' }, h('h2', {}, `${sourceName}${count ? ` · ${count} chats` : ''}`),
        link('Change source', 'change-source', () => { st.choice = c.source ?? 'beeper'; go('pick'); })),
      h('div', { class: 'card' }, h('h2', {}, 'Notify me only for these chats'),
        h('p', { class: 'hint' }, 'Only messages from these chats pop up on the glasses. Everything else still lands in the inbox, quietly.'),
        chosen.length ? h('ul', { class: 'chips' }, ...chosen) : h('p', { class: 'hint' }, 'No chats picked: every chat can notify.'),
        btn(chosen.length ? 'Edit chats' : 'Choose chats', 'open-picker', 'ghost', () => openPicker())),
      h('div', { class: 'card' }, h('h2', {}, 'Groups in Messages'),
        h('p', { class: 'hint' }, 'Groups where you know everyone, listed with your DMs under Messages. Every other group sits under Groups on the glasses (glasses menu → Groups).'),
        close.length ? h('ul', { class: 'chips' }, ...close) : h('p', { class: 'hint' }, 'None yet: Messages shows DMs only.'),
        btn(close.length ? 'Edit groups' : 'Choose groups', 'open-close-picker', 'ghost', () => openClosePicker())),
      networksCard(c),
      h('div', { class: 'card' }, h('h2', {}, 'Speech languages'), langBox),
      errorBox(),
      actions(btn('Keys', 'open-keys', 'ghost', () => go('keys'))));
  }

  function viewPicker(): HTMLElement {
    const sel = (draft.chosen ??= new Set(host.config().chosen));
    const chats = host.chats();
    const list = h('ul', { class: 'list' }, ...chats.map((ch, i) => {
      const cb = h('input', { type: 'checkbox', id: `chat-${i}`, value: ch.id, checked: sel.has(ch.id) });
      cb.addEventListener('change', () => { cb.checked ? sel.add(ch.id) : sel.delete(ch.id); });
      return h('li', {}, h('label', { class: 'row', for: `chat-${i}` }, cb, h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, ch.title), h('span', { class: 'row-sub' }, ch.network))));
    }));
    return screen('picker',
      header('Choose chats', 'Only these chats pop up on the glasses'),
      chats.length ? list : h('p', { class: 'hint' }, 'No chats yet. Open Messenger on your glasses once, then come back.'),
      errorBox(),
      actions(btn('Save', 'save-chosen', 'primary', () => void run(saveChosen), { busyLabel: 'Saving…' }), btn('Cancel', 'cancel-picker', 'ghost', () => { draft.chosen = undefined; back(); })));
  }

  /** Per network, like Beeper's mobile app: DMs and groups, DMs only, or nothing on the glasses. Saves on change. */
  function networksCard(c: Config): HTMLElement {
    const names = [...new Set([...(host.networks?.() ?? []), ...host.chats().map((ch) => ch.network), ...Object.keys(c.networks)])].filter(Boolean).sort();
    const rows = names.map((name, i) => {
      const sel = h('select', { id: `net-${i}`, 'data-network': name });
      for (const [v, label] of Object.entries(VISIBILITY_LABELS) as [Visibility, string][]) {
        sel.append(h('option', { value: v, selected: visibilityOf(name, c.networks) === v }, label));
      }
      sel.value = visibilityOf(name, c.networks);
      sel.addEventListener('change', () => void run(() => saveNetwork(name, sel.value as Visibility)));
      return h('li', { class: 'net' }, h('label', { for: `net-${i}` }, name), sel);
    });
    return h('div', { class: 'card' }, h('h2', {}, 'Networks'),
      h('p', { class: 'hint' }, 'What each network shows on the glasses. Hidden chats never pop up.'),
      rows.length ? h('ul', { class: 'nets' }, ...rows) : h('p', { class: 'hint' }, 'No networks yet. Open Messenger on your glasses once, then come back.'));
  }

  function viewClosePicker(): HTMLElement {
    const sel = (draft.close ??= new Set(host.config().close));
    const groups = host.chats().filter((ch) => ch.kind === 'group');
    const list = h('ul', { class: 'list' }, ...groups.map((ch, i) => {
      const cb = h('input', { type: 'checkbox', id: `group-${i}`, value: ch.id, checked: sel.has(ch.id) });
      cb.addEventListener('change', () => { cb.checked ? sel.add(ch.id) : sel.delete(ch.id); });
      return h('li', {}, h('label', { class: 'row', for: `group-${i}` }, cb, h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, ch.title), h('span', { class: 'row-sub' }, ch.network))));
    }));
    return screen('close-picker',
      header('Groups in Messages', 'These list with your DMs on the glasses'),
      groups.length ? list : h('p', { class: 'hint' }, 'No groups yet. Open Messenger on your glasses once, then come back.'),
      errorBox(),
      actions(btn('Save', 'save-close', 'primary', () => void run(saveClose), { busyLabel: 'Saving…' }), btn('Cancel', 'cancel-close', 'ghost', () => { draft.close = undefined; back(); })));
  }

  const VIEWS: Record<Step, () => HTMLElement> = {
    pick: viewPick, 'tg-phone': viewTgPhone, 'tg-code': viewTgCode, 'tg-2fa': viewTg2fa, beeper: viewBeeper, keys: viewKeys, settings: viewSettings, picker: viewPicker,
    'close-picker': viewClosePicker,
  };

  function glassesLine(): string {
    const g = host.glasses?.();
    if (!g || g.battery === undefined) return "Open it on your glasses";
    return `Glasses battery ${g.battery}%${g.charging ? ", charging" : ""}`;
  }

  function render(): void {
    const active = document.activeElement;
    const refocus = active && root.contains(active) && (active as HTMLElement).id ? (active as HTMLElement).id : '';
    root.replaceChildren(VIEWS[st.step]());
    root.dataset.step = st.step;
    const target = (refocus && root.querySelector<HTMLElement>(`#${refocus}`)) || root.querySelector<HTMLElement>('input:not([type=radio]):not([type=checkbox])') || root.querySelector<HTMLElement>('#title');
    if (lastRendered !== st.step) target?.focus({ preventScroll: true });
    else if (refocus) target?.focus({ preventScroll: true });
    lastRendered = st.step;
  }
  let lastRendered: Step | null = null;

  function openPicker(): void {
    draft.chosen = undefined;
    go('picker');
  }

  function openClosePicker(): void {
    draft.close = undefined;
    go('close-picker');
  }

  render();
  // A new battery reading redraws only the settings home, never a step where the user is typing.
  const refresh = (): void => { if (st.step === "settings") render(); };
  return { openPicker, refresh };
}
