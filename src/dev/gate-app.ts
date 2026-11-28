// The app under `ui-gate --surface glasses`: gallery fixtures, the real reducer and the real drawer.
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { GALLERY_PHOTO, layout } from '../core/layout';
import { menuItems, type State } from '../core/state';
import { Drawer } from '../lens/draw';
import { toGesture } from '../lens/input';
import { osMenuPick } from '../lens/os-menu';
import { DemoWorld } from './demo-world';
import { frames } from './gallery';
import { runLensGate } from './lens-gate-client';
import { tiles } from '../lens/tiles';

/** The gallery and viewer frames show a drawn stand-in photo, pushed like the real app pushes one. */
async function pushPhoto(drawer: Drawer, world: DemoWorld, s: State): Promise<void> {
  const shot = s.screen === 'gallery' && s.gallery?.status === 'shown' ? s.gallery : s.screen === 'photo' && s.photo?.status === 'shown' ? s.photo : null;
  if (!shot) return;
  const blob = await world.src.media(shot.chatId, shot.messageId);
  if (!blob) return;
  const parts = await tiles(blob, s.screen === 'gallery' ? GALLERY_PHOTO : undefined);
  for (let i = 0; i < parts.length; i++) await drawer.image(10 + i, `tile${i}`, parts[i]!);
}

export async function runGate(bridge: EvenAppBridge): Promise<boolean> {
  const world = new DemoWorld();
  const fx = frames(world);
  let drawer: Drawer | null = null;
  const drawerFor = (b: EvenAppBridge): Drawer => (drawer ??= new Drawer(b, (m) => console.error(m)));
  return runLensGate<State>({
    bridge,
    states: fx.map((f) => ({
      name: f.name, lookingFor: f.lookingFor, root: f.root, blank: f.blank, approval: f.approval,
      menu: menuItems(f.state).length > 0, menuItems: menuItems(f.state), state: f.state,
    })),
    boot: (b) => drawerFor(b).draw(layout(fx[1]!.state)),
    render: async (b, s) => {
      await drawerFor(b).draw(layout(s));
      await pushPhoto(drawerFor(b), world, s);
    },
    onEvent: (s, raw) => {
      const e = raw as Parameters<typeof toGesture>[0];
      const id = osMenuPick(e);
      if (id !== null) return world.step(s, { t: 'menu', id });
      const gst = toGesture(e);
      if (!gst) return null;
      const next = world.step(s, { t: 'gesture', g: gst });
      return next === s ? null : next;
    },
    screenOf: (s) => `${s.screen}:${s.thread?.chatId ?? ''}:${s.dictation?.phase ?? ''}`,
  });
}
