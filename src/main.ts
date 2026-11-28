// Entry: the same WebView draws the phone page (DOM) and drives the lens (SDK bridge).
import './shims/polyfill';
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { LensApp } from './lens/app';
import { DemoSource } from './sources/demo';
import { MENU } from './core/state';

const params = new URLSearchParams(location.search);

async function main(): Promise<void> {
  if (params.has('phone')) {
    // Dev route: the phone page alone, in-memory host and fake services, drivable in a desktop browser.
    const [{ mountPhone }, { fakeDeps, fakeChats }, { emptyConfig }] = await Promise.all([import('./phone/phone'), import('./phone/fakes'), import('./config')]);
    let config = emptyConfig();
    mountPhone(document.getElementById('phone')!, { config: () => config, save: async (c) => void (config = c), chats: fakeChats }, fakeDeps());
    return;
  }
  const bridge = await waitForEvenAppBridge();
  if (import.meta.env.VITE_UI_GALLERY) {
    const { runGate } = await import('./dev/gate-app');
    if (await runGate(bridge)) return;
  }
  if (params.has('demo')) {
    const src = new DemoSource();
    // Recording switches (demo media, staged chats only; the simulator has no mic and recordings never call a
    // real model): say=<phrase>|<phrase> scripts what each hold hears, ai turns on staged drafts, photoMs
    // delays each photo so the loading state shows.
    const { scriptedVoice, stagedAi } = await import('./dev/demo-services');
    const say = params.get('say');
    const photoMs = Number(params.get('photoMs')) || 0;
    if (photoMs > 0) {
      const media = src.media.bind(src);
      src.media = async (c, m) => (await new Promise((r) => setTimeout(r, photoMs)), media(c, m));
    }
    const app = new LensApp(bridge, {
      source: src,
      sourceKind: 'beeper',
      chosen: ['marco', 'priya'], // the staged "chosen chats" (DemoSource marks the same two)
      voice: say ? scriptedVoice(say.split('|')) : undefined,
      ai: params.has('ai') ? stagedAi() : undefined,
      photoTiles: async (blob, size) => (await import('./lens/tiles')).tiles(blob, size),
    });
    bridge.onEvenHubEvent((e) => app.onEvent(e));
    (window as unknown as { messenger: unknown }).messenger = { app, src };
    await app.start();
    // open in Standby; banner=<ms>[,<ms>…] delivers staged Marco messages (bannerText=<t>|<t> overrides the text).
    // Standby only once the first chats have landed: dispatched earlier, the inbox load drew over it.
    for (let i = 0; i < 100 && app.state.screen !== 'inbox'; i++) await new Promise((r) => setTimeout(r, 50));
    if (params.has('standby')) app.dispatch({ t: 'menu', id: MENU.standby });
    const texts = (params.get('bannerText') ?? 'Rooftop is packed, come up the side stairs').split('|');
    (params.get('banner') ?? '').split(',').map(Number).filter((ms) => ms > 0)
      .forEach((ms, i) => setTimeout(() => src.inject('marco', 'Marco', texts[Math.min(i, texts.length - 1)]!), ms));
    return;
  }
  const { boot } = await import('./boot');
  await boot(bridge);
}

void main();
