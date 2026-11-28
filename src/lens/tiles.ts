// A photo for the lens: fit it into `size` (the whole 576x288 lens by default) on black, boost contrast for the green
// monochrome panel, and cut it into the 288x144 PNG tiles the image containers take, row by row (top-left first).
export const TILE = { w: 288, h: 144 } as const;

export async function tiles(blob: Blob, size: { w: number; h: number } = { w: 576, h: 288 }): Promise<Uint8Array[]> {
  const bmp = await createImageBitmap(blob);
  const { w: W, h: H } = size;
  const full = document.createElement('canvas');
  full.width = W;
  full.height = H;
  const g = full.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const s = Math.min(W / bmp.width, H / bmp.height);
  const w = Math.round(bmp.width * s);
  const h = Math.round(bmp.height * s);
  g.filter = 'grayscale(1) contrast(1.25)';
  g.drawImage(bmp, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h);
  bmp.close();
  const cols = Math.ceil(W / TILE.w);
  const rows = Math.ceil(H / TILE.h);
  const out: Uint8Array[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const c = document.createElement('canvas');
    c.width = TILE.w;
    c.height = TILE.h;
    c.getContext('2d')!.drawImage(full, (i % cols) * TILE.w, Math.floor(i / cols) * TILE.h, TILE.w, TILE.h, 0, 0, TILE.w, TILE.h);
    const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    out.push(png ? new Uint8Array(await png.arrayBuffer()) : new Uint8Array());
  }
  return out;
}
