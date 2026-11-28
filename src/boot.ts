// Real boot: load the phone's saved config, build the services it allows, start the lens, and show the
// phone setup page. Saving on the phone page reconnects the lens without a reload.
import { AudioInputSource, type EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { builtinTelegramApp, isComplete, loadConfig, saveConfig, type Config } from './config';
import { LensApp, type Services } from './lens/app';
import type { Source } from './core/types';

export async function services(bridge: EvenAppBridge, c: Config, persist: (c: Config) => Promise<void>, openSetup: () => void = () => {}): Promise<Services> {
  let source: Source | null = null;
  if (isComplete(c) && c.source === 'telegram' && c.telegram) {
    const app = c.telegram.apiId && c.telegram.apiHash ? { apiId: c.telegram.apiId, apiHash: c.telegram.apiHash } : builtinTelegramApp();
    if (app) {
      const { TelegramSource } = await import('./sources/telegram');
      source = new TelegramSource({ ...app, session: c.telegram.session }, (session) => {
        void persist({ ...c, telegram: { ...c.telegram!, session } });
      });
    }
  } else if (isComplete(c) && c.source === 'beeper' && c.beeper) {
    const { BeeperSource } = await import('./sources/beeper');
    source = new BeeperSource({ url: c.beeper.url, token: c.beeper.token });
  }
  const svc: Services = {
    source,
    sourceKind: c.source,
    chosen: c.chosen,
    close: c.close,
    networks: c.networks,
    openSetup,
    mic: async (on) => {
      await bridge.audioControl(on, AudioInputSource.Glasses);
    },
    exit: () => void bridge.shutDownPageContainer(1),
    photoTiles: async (blob, size) => (await import('./lens/tiles')).tiles(blob, size),
    playVoice: async (chatId, messageId) => {
      const b = await source?.media?.(chatId, messageId);
      if (b) void new Audio(URL.createObjectURL(b)).play().catch(() => {});
    },
  };
  if (c.keys.soniox) {
    const { SonioxVoice } = await import('./voice/soniox');
    svc.voice = new SonioxVoice(c.keys.soniox, c.lang ?? ['en']);
  }
  if (c.keys.anthropic) {
    const { ClaudeAi } = await import('./ai/claude');
    svc.ai = new ClaudeAi(c.keys.anthropic);
  }
  return svc;
}

export async function boot(bridge: EvenAppBridge): Promise<void> {
  let config = await loadConfig(bridge);
  const app = new LensApp(bridge, { source: null });
  bridge.onEvenHubEvent((e) => app.onEvent(e));
  const persist = async (c: Config): Promise<void> => {
    config = c;
    await saveConfig(bridge, c);
  };
  const apply = async (c: Config): Promise<void> => {
    await persist(c);
    await app.connect(await services(bridge, c, persist, () => openPicker()));
  };
  const { mountPhone } = await import("./phone/phone");
  let openPicker = (): void => {};
  let glasses: { battery?: number; charging?: boolean } | null = null;
  const phone = mountPhone(document.getElementById('phone')!, {
    config: () => config,
    save: apply,
    chats: () => app.state.chats,
    networks: () => [...app.networksSeen],
    glasses: () => glasses,
  });
  // Battery from the SDK: the first read, then every change the glasses report.
  const onStatus = (s: { batteryLevel?: number; isCharging?: boolean } | null | undefined): void => {
    if (!s || s.batteryLevel === undefined) return;
    glasses = { battery: s.batteryLevel, charging: !!s.isCharging };
    try {
      localStorage.setItem('messenger.glasses', JSON.stringify({ ...glasses, at: Date.now() }));
    } catch {
      /* best effort */
    }
    phone.refresh();
  };
  void bridge.getDeviceInfo().then((d) => onStatus(d?.status)).catch(() => {});
  bridge.onDeviceStatusChanged((s) => onStatus(s));
  await app.start();
  openPicker = () => phone.openPicker();
  if (isComplete(config)) await app.connect(await services(bridge, config, persist, openPicker));
}
