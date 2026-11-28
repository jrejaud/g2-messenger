// What the phone setup page saves and the lens boots from. Kept on the phone only (Even app storage).
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { DEFAULT_NETWORKS, type Visibility } from "./core/visibility";

export interface Config {
  source?: 'telegram' | 'beeper';
  telegram?: { session: string; apiId?: number; apiHash?: string };
  beeper?: { url: string; token: string };
  keys: { anthropic?: string; soniox?: string };
  /** Chat ids for "Notify me only for these chats" (and the demo filter). */
  chosen: string[];
  /** Group ids the wearer counts as close ("Siblings"): listed under Messages with the DMs, not under Groups. */
  close: string[];
  /** Per network (display name, "WhatsApp"): DMs and groups, DMs only, or nothing on the lens. */
  networks: Record<string, Visibility>;
  /** Speech languages, e.g. ["en", "vi"]. */
  lang?: string[];
}

export const CONFIG_KEY = 'messenger.config.v1';
export const emptyConfig = (): Config => ({ keys: {}, chosen: [], close: [], networks: { ...DEFAULT_NETWORKS } });

/** Built-in Telegram app id for this build (from .env.local, never committed); the phone can override it. */
export const builtinTelegramApp = (): { apiId: number; apiHash: string } | null => {
  const id = Number(import.meta.env.VITE_TG_API_ID ?? 0);
  const hash = String(import.meta.env.VITE_TG_API_HASH ?? '');
  return id && hash ? { apiId: id, apiHash: hash } : null;
};

/** A config is complete when its source can connect; keys are optional (features hide without them). */
export const isComplete = (c: Config): boolean =>
  (c.source === 'telegram' && !!c.telegram?.session) || (c.source === 'beeper' && !!c.beeper?.url && !!c.beeper.token);

type Store = Pick<EvenAppBridge, 'getLocalStorage' | 'setLocalStorage'>;

export async function loadConfig(bridge: Store | null): Promise<Config> {
  let raw = '';
  try {
    raw = (bridge ? await bridge.getLocalStorage(CONFIG_KEY) : '') || localStorage.getItem(CONFIG_KEY) || '';
  } catch {
    raw = localStorage.getItem(CONFIG_KEY) ?? '';
  }
  try {
    return migrate(JSON.parse(raw) as Partial<Config>);
  } catch {
    return emptyConfig();
  }
}

export async function saveConfig(bridge: Store | null, c: Config): Promise<void> {
  const raw = JSON.stringify(c);
  try {
    localStorage.setItem(CONFIG_KEY, raw);
  } catch {
    /* quota or private mode: the bridge copy still lands */
  }
  if (bridge) await bridge.setLocalStorage(CONFIG_KEY, raw).catch(() => false);
}

/** A saved config from any earlier build: fields added since (close groups 0.4.0, networks 0.4.0) get their defaults. */
export function migrate(saved: Partial<Config>): Config {
  const base = emptyConfig();
  return {
    ...base,
    ...saved,
    chosen: Array.isArray(saved.chosen) ? saved.chosen : [],
    close: Array.isArray(saved.close) ? saved.close : [],
    networks: { ...base.networks, ...(saved.networks ?? {}) },
  };
}
