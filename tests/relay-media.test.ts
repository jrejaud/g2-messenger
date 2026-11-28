// The relay's photo fetch against a fake Beeper Desktop (Jordan, 2026-11-27: a 2.25 MB WhatsApp photo
// never loaded in the gallery; the relay refused anything over 2 MB).
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { BeeperApi } from '../relay/src/beeper.ts';

let server: Server | undefined;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

async function fakeBeeper(bytes: number): Promise<string> {
  const body = Buffer.alloc(bytes, 7);
  server = createServer((req, res) => {
    if (req.url?.startsWith('/v1/chats/')) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 'm1', chatID: 'c1', attachments: [{ type: 'img', mimeType: 'image/jpeg', srcURL: 'file:///photo.jpg' }] }));
    } else if (req.url?.startsWith('/v1/assets/serve')) {
      res.setHeader('content-type', 'image/jpeg');
      res.setHeader('content-length', String(body.length));
      res.end(body);
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  const addr = server.address() as { port: number };
  return `http://127.0.0.1:${addr.port}`;
}

describe('relay photo fetch', () => {
  it('serves a full-size phone photo (2.25 MB), which the lens then resizes', async () => {
    const api = new BeeperApi(await fakeBeeper(2_253_394), 'tok');
    const got = await api.media('c1', 'm1');
    expect(got?.contentType).toBe('image/jpeg');
    expect(Buffer.from(got!.base64, 'base64').length).toBe(2_253_394);
  });
  it('still refuses something absurd (over 25 MB)', async () => {
    const api = new BeeperApi(await fakeBeeper(26 * 1024 * 1024), 'tok');
    expect(await api.media('c1', 'm1')).toBeNull();
  });
});
