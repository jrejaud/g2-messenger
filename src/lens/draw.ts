// Pages → SDK calls. One serial queue (the SDK never sees concurrent calls), a rebuild only when the
// geometry or the menu changes, otherwise flicker-free text upgrades. The thread glides: when the
// viewport moves inside the same chat it slides one line per frame instead of jumping.
import {
  CreateStartUpPageContainer, ImageContainerProperty, ImageRawDataUpdate, RebuildPageContainer,
  TextContainerProperty, TextContainerUpgrade, type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { clampBytes } from '../core/text';
import { CURSOR, viewportTop, type Box, type Page } from '../core/layout';
import { osMenuKey, osMenuObject } from './os-menu';

export const GLIDE_MS = 80;
/** A jump longer than this snaps most of the way and glides only the last lines. */
export const GLIDE_MAX_STEPS = 4;

type Bridge = Pick<EvenAppBridge, 'createStartUpPageContainer' | 'rebuildPageContainer' | 'textContainerUpgrade' | 'updateImageRawData'>;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function geometryKey(p: Page): string {
  const boxes = p.boxes.map((b) => [b.id, b.name, b.x, b.y, b.w, b.h, b.pad ?? 0, b.border ?? 0, b.borderColor ?? 0, b.radius ?? 0, b.capture ? 1 : 0].join(','));
  const images = p.images.map((i) => [i.id, i.x, i.y, i.w, i.h].join(','));
  return `${boxes.join('|')}#${images.join('|')}#${osMenuKey(p.menu)}`;
}

const textProp = (b: Box): TextContainerProperty =>
  new TextContainerProperty({
    xPosition: b.x, yPosition: b.y, width: b.w, height: b.h,
    borderWidth: b.border ?? 0, borderColor: b.borderColor ?? 0, borderRadius: b.radius ?? 0,
    paddingLength: b.pad ?? 0, containerID: b.id, containerName: b.name,
    isEventCapture: b.capture ? 1 : 0, content: clampBytes(b.text || ' '), textColor: b.color,
  });

export interface DrawStats {
  rebuilds: number;
  upgrades: number;
  rejected: number;
  glideFrames: number;
}

export class Drawer {
  private queue: Promise<void> = Promise.resolve();
  private created = false;
  private geom = '';
  private shown = new Map<number, { text: string; color: number }>();
  private glide?: { key: string; lines: string[]; top: number };
  private gen = 0;
  readonly stats: DrawStats = { rebuilds: 0, upgrades: 0, rejected: 0, glideFrames: 0 };

  constructor(private bridge: Bridge, private onReject: (msg: string) => void = (m) => console.warn(m)) {}

  /** Queue a page. Pages queued while an older glide is running abandon its remaining frames. */
  draw(p: Page): Promise<void> {
    const gen = ++this.gen;
    const task = this.queue.then(() => (gen === this.gen ? this.apply(p, gen) : undefined));
    this.queue = task.catch((e) => this.onReject(`[lens] draw threw: ${String(e)}`));
    return this.queue;
  }

  /** Push one image tile (the caller serialises tiles through this same queue). */
  image(id: number, name: string, data: Uint8Array): Promise<boolean> {
    const task = this.queue.then(async () => {
      const ok = await this.bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: id, containerName: name, imageData: data }));
      return ok as unknown as boolean;
    });
    this.queue = task.then(() => undefined, () => undefined);
    return task;
  }

  private async apply(p: Page, gen: number): Promise<void> {
    const glideFrames = this.planGlide(p);
    const first = glideFrames.length ? glideFrames[0] : undefined;
    const boxes = first !== undefined ? this.withGlideText(p, first) : p.boxes;
    const geom = geometryKey(p);
    if (!this.created || geom !== this.geom) {
      await this.rebuild(p, boxes, geom);
    } else {
      await this.upgrade(boxes);
    }
    for (const top of glideFrames.slice(1)) {
      await sleep(GLIDE_MS);
      if (gen !== this.gen) return;
      this.stats.glideFrames++;
      await this.upgrade(this.withGlideText(p, top));
    }
  }

  /** The viewport tops to show, in order, ending at the target. Updates the remembered glide. */
  private planGlide(p: Page): number[] {
    const g = p.glide;
    if (!g) {
      this.glide = undefined;
      return [];
    }
    let prevTop: number | undefined;
    const old = this.glide;
    if (old && old.key === g.key) {
      if (sameLines(old.lines, g.lines)) prevTop = old.top;
      else if (isPrefix(old.lines, g.lines)) prevTop = old.top; // a new message appended
      else if (isSuffix(old.lines, g.lines)) prevTop = old.top + (g.lines.length - old.lines.length); // older loaded above
    }
    const target = viewportTop(prevTop, g.lines.length, g.rows, g.focus[0], g.focus[1]);
    this.glide = { key: g.key, lines: g.lines, top: target };
    if (prevTop === undefined || prevTop === target) return [target];
    const dir = target > prevTop ? 1 : -1;
    const dist = Math.abs(target - prevTop);
    const startAt = dist > GLIDE_MAX_STEPS ? target - dir * GLIDE_MAX_STEPS : prevTop;
    const frames: number[] = [];
    for (let t = startAt; t !== target; t += dir) frames.push(t);
    frames.push(target);
    return frames;
  }

  private withGlideText(p: Page, top: number): Box[] {
    const g = p.glide;
    if (!g) return p.boxes;
    const text = clampBytes(g.lines.slice(top, top + g.rows).join('\n') || ' ');
    return p.boxes.map((b) => (b.id === g.boxId ? { ...b, text } : b));
  }

  private async rebuild(p: Page, boxes: Box[], geom: string): Promise<void> {
    const cfg = {
      containerTotalNum: boxes.length + p.images.length,
      textObject: boxes.map(textProp),
      imageObject: p.images.length
        ? p.images.map((i) => new ImageContainerProperty({ xPosition: i.x, yPosition: i.y, width: i.w, height: i.h, containerID: i.id, containerName: i.name }))
        : undefined,
      menuObject: osMenuObject(p.menu),
    };
    this.stats.rebuilds++;
    const ok = this.created
      ? await this.bridge.rebuildPageContainer(new RebuildPageContainer(cfg))
      : await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(cfg));
    const wasCreated = this.created;
    this.created = true; // a failed create still consumes the one-shot create
    if (ok === false || (typeof ok === 'number' && ok !== 0)) {
      this.stats.rejected++;
      this.geom = '';
      this.onReject(`[lens] page ${wasCreated ? 'rebuild' : 'create'} rejected for ${p.screen}`);
      return;
    }
    this.geom = geom;
    this.shown = new Map(boxes.map((b) => [b.id, { text: b.text, color: b.color }]));
  }

  private async upgrade(boxes: Box[]): Promise<void> {
    for (const b of boxes) {
      const prev = this.shown.get(b.id);
      if (prev && prev.text === b.text && prev.color === b.color) continue;
      const ok = await this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: b.id, containerName: b.name, contentOffset: 0, contentLength: 0, textColor: b.color, content: clampBytes(b.text || ' ') }),
      );
      this.stats.upgrades++;
      if (ok === false) {
        this.stats.rejected++;
        this.onReject(`[lens] upgrade of ${b.name} rejected`);
        continue;
      }
      this.shown.set(b.id, { text: b.text, color: b.color });
    }
  }
}

// Lines compared without the cursor marker (it sits at the left, or next to right-aligned text) and its padding.
const norm = (l: string): string => l.replace(CURSOR, "").trimStart();
const sameLines = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => norm(x) === norm(b[i] ?? ''));
const isPrefix = (a: string[], b: string[]): boolean => a.length < b.length && a.every((x, i) => norm(x) === norm(b[i] ?? ''));
const isSuffix = (a: string[], b: string[]): boolean => {
  const d = b.length - a.length;
  return d > 0 && a.every((x, i) => norm(x) === norm(b[i + d] ?? ''));
};
