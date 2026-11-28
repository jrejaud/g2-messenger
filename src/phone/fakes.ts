// Fake services for the ?phone dev route: drive the whole page in a desktop browser, no network.
// Code 12345 is right, 00000 is wrong, 77777 asks for the cloud password (which is "hunter2").
import type { Chat } from '../core/types';
import type { PhoneDeps } from './deps';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const fakeDeps = (): PhoneDeps => ({
  builtinApp: () => ({ apiId: 1, apiHash: 'fake' }),
  telegram: () => {
    let needPw = false;
    return {
      async sendCode(phone) {
        await sleep(300);
        if (phone.replace(/\D/g, '').length < 7) throw { errorMessage: 'PHONE_NUMBER_INVALID' };
        return 'app';
      },
      async code(code) {
        await sleep(300);
        if (code === '77777') return (needPw = true), 'password';
        if (code !== '12345') throw { errorMessage: 'PHONE_CODE_INVALID' };
        return { session: 'fake-session' };
      },
      async password(pw) {
        await sleep(300);
        if (!needPw || pw !== 'hunter2') throw { errorMessage: 'PASSWORD_HASH_INVALID' };
        return { session: 'fake-session' };
      },
      close: async () => {},
    };
  },
  async testRelay(url, token) {
    await sleep(300);
    if (!/^wss?:\/\//.test(url)) throw new Error('relay unreachable: bad url');
    if (token !== 'good') throw new Error('relay unreachable: unauthorized');
  },
});

const NAMES: [string, string][] = [
  ['Marco', 'Telegram'], ['Priya', 'WhatsApp'], ['Hackathon crew', 'Telegram'], ['Lena', 'Signal'],
  ['Mom', 'iMessage'], ['Design team', 'WhatsApp'], ['Ken', 'LINE'], ['Sam', 'Instagram'],
];
export const fakeChats = (): Chat[] =>
  NAMES.map(([title, network], i) => ({ id: `c${i}`, title, network, unread: i % 3, lastAt: Date.now() - i * 60_000, lastText: '', kind: i === 2 || i === 5 ? 'group' : 'dm' }));
