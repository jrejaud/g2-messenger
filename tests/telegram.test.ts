import { describe, expect, it } from 'vitest';
import { TG_REACTION, webSession } from '../src/sources/telegram';
import { REACTIONS } from '../src/core/state';

const fake = (dcId: number, serverAddress: string) => ({
  dcId, serverAddress, port: 443,
  setDC(dc: number, addr: string, port: number) { this.dcId = dc; this.serverAddress = addr; this.port = port; },
});

describe('webSession', () => {
  it('maps a Node session saved with a raw DC IP onto the web hostname of the same DC', () => {
    expect(webSession(fake(4, '149.154.167.91')).serverAddress).toBe('vesta.web.telegram.org');
    expect(webSession(fake(2, '2001:67c:4e8:f002::a')).serverAddress).toBe('venus.web.telegram.org');
  });
  it('leaves a browser session alone', () => {
    expect(webSession(fake(5, 'flora.web.telegram.org')).serverAddress).toBe('flora.web.telegram.org');
  });
});

describe('reactions', () => {
  it('every lens reaction has a Telegram-accepted emoji (😂 is not in Telegram’s set)', () => {
    for (const r of REACTIONS) expect(TG_REACTION[r.emoji]).toBeTruthy();
    expect(TG_REACTION['😂']).toBe('🤣');
  });
});
