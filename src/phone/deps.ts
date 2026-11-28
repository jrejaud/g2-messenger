// Injectable services of the phone page: tests and the ?phone dev route pass fakes, the real app uses these.
import { builtinTelegramApp } from '../config';

export interface LoginLike {
  sendCode(phone: string): Promise<'app' | 'sms'>;
  code(code: string): Promise<{ session: string } | 'password'>;
  password(pw: string): Promise<{ session: string }>;
  close(): Promise<void>;
}

export interface PhoneDeps {
  /** A fresh Telegram login for this app id. */
  telegram(apiId: number, apiHash: string): LoginLike;
  /** Resolves when the relay answers and accepts the token; rejects with a readable reason. */
  testRelay(url: string, token: string): Promise<void>;
  /** The built-in Telegram app (null when this build has none). */
  builtinApp(): { apiId: number; apiHash: string } | null;
}

export const defaultDeps = (): PhoneDeps => ({
  telegram(apiId, apiHash) {
    // gramjs is large: load it on the first call, not with the page.
    let real: Promise<LoginLike> | undefined;
    const get = (): Promise<LoginLike> => (real ??= import('../sources/telegram').then((m) => new m.TelegramLogin(apiId, apiHash)));
    return {
      sendCode: async (p) => (await get()).sendCode(p),
      code: async (c) => (await get()).code(c),
      password: async (p) => (await get()).password(p),
      close: async () => (real ? (await real).close() : undefined),
    };
  },
  async testRelay(url, token) {
    const { BeeperSource } = await import('../sources/beeper');
    const src = new BeeperSource({ url, token, timeoutMs: 10_000 });
    try {
      await src.start();
    } finally {
      await src.stop();
    }
  },
  builtinApp: builtinTelegramApp,
});

/** Turns a gramjs / relay error into a sentence the user can act on. */
export function explain(e: unknown): string {
  const raw = String((e as { errorMessage?: string })?.errorMessage ?? (e as Error)?.message ?? e);
  if (/PHONE_NUMBER_INVALID/.test(raw)) return 'Telegram does not accept that number. Use the international format, like +1 555 010 0199.';
  if (/PHONE_CODE_INVALID/.test(raw)) return 'That code is wrong. Check the Telegram app and try again.';
  if (/PHONE_CODE_EXPIRED/.test(raw)) return 'That code expired. Tap Send again for a new one.';
  if (/PASSWORD_HASH_INVALID/.test(raw)) return 'Wrong password. Try again.';
  if (/FLOOD|too many/i.test(raw)) return 'Too many tries. Wait a few minutes, then try again.';
  if (/unauthorized/.test(raw)) return 'The relay rejected the token. Copy it again from Beeper Desktop.';
  if (/unreachable|timeout|closed|connection lost|bad url/i.test(raw)) return 'Cannot reach the relay. Check the address and that the relay is running.';
  return raw.replace(/^Error:\s*/, '') || 'Something went wrong. Try again.';
}
