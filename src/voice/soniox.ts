// Hold-to-talk speech: the glasses' 16 kHz mono s16le PCM streamed straight from the phone to Soniox's
// real-time API. The key is the user's own, typed on the phone setup page and kept on the phone.
//
// Protocol (docs.soniox.com, WebSocket API): one JSON config text frame (a browser cannot set headers, so the
// key rides in it as `api_key`), then binary audio; an EMPTY text frame ends the audio, Soniox sends its last
// tokens and `{finished: true}`. Final tokens arrive once; non-final ones are the current guess for the tail.
import type { Voice } from '../lens/app';

export const SONIOX_URL = 'wss://stt-rt.soniox.com/transcribe-websocket';
export const SONIOX_MODEL = 'stt-rt-v6';
const CHUNK_BYTES = 6400; // 200 ms of 16 kHz s16le
const END_WAIT_MS = 4000;

type Token = { text?: string; is_final?: boolean };
type Resp = { tokens?: Token[]; finished?: boolean; error_code?: number; error_message?: string };

const isMarker = (t: string): boolean => /^<[a-z]+>$/.test(t.trim());

/** Transcript state fed Soniox responses (pure, tested without a socket). */
export function transcript() {
  let final = '';
  let interim = '';
  return {
    apply(r: Resp): boolean {
      const before = final + '\0' + interim;
      let tail = '';
      for (const t of r.tokens ?? []) {
        const s = t.text ?? '';
        if (!s || isMarker(s)) continue;
        if (t.is_final) final += s;
        else tail += s;
      }
      interim = tail;
      return final + '\0' + interim !== before;
    },
    final: () => final.replace(/\s+/g, ' ').trim(),
    interim: () => interim.replace(/\s+/g, ' ').trim(),
  };
}

export class SonioxVoice implements Voice {
  private ws?: WebSocket;
  private buf: Uint8Array[] = [];
  private bufLen = 0;
  private queue: (Uint8Array | string)[] = [];
  private state: 'idle' | 'open' | 'ending' = 'idle';
  private gen = 0;

  constructor(private key: string, private lang: string[] = ['en'], private WS: typeof WebSocket = WebSocket) {}

  async start(onPartial: (final: string, interim: string) => void, onDone: (text: string) => void, onFail: () => void): Promise<void> {
    this.stop(true);
    const gen = ++this.gen;
    const tr = transcript();
    const ws = new this.WS(SONIOX_URL);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.state = 'open';
    let settled = false;
    let opened = false;
    const finish = (ok: boolean): void => {
      if (settled || gen !== this.gen) return;
      settled = true;
      if (ok) onDone(tr.final());
      else onFail();
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    };
    ws.onopen = () => {
      opened = true;
      ws.send(JSON.stringify({ api_key: this.key, model: SONIOX_MODEL, audio_format: 'pcm_s16le', sample_rate: 16000, num_channels: 1, language_hints: this.lang, client_reference_id: 'messenger-g2' }));
      for (const q of this.queue) ws.send(q as string | ArrayBuffer);
      this.queue = [];
    };
    ws.onmessage = (ev) => {
      if (gen !== this.gen) return;
      let r: Resp;
      try {
        r = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer)) as Resp;
      } catch {
        return;
      }
      if (r.error_code) {
        console.warn(`[soniox] ${r.error_code} ${r.error_message ?? ''}`);
        return finish(false);
      }
      if (tr.apply(r)) onPartial(tr.final(), tr.interim());
      if (r.finished) finish(true);
    };
    ws.onerror = () => finish(this.state === 'ending' && opened);
    ws.onclose = () => finish(this.state === 'ending' && opened);
  }

  push(pcm: Uint8Array): void {
    if (this.state !== 'open') return;
    this.buf.push(pcm);
    this.bufLen += pcm.length;
    if (this.bufLen >= CHUNK_BYTES) this.flush();
  }

  private send(x: Uint8Array | string): void {
    const ws = this.ws;
    if (!ws) return;
    if (ws.readyState === 1) ws.send(x as string | ArrayBuffer);
    else if (ws.readyState === 0) this.queue.push(x);
  }

  private flush(): void {
    if (!this.bufLen) return;
    const out = new Uint8Array(this.bufLen);
    let o = 0;
    for (const b of this.buf) {
      out.set(b, o);
      o += b.length;
    }
    this.buf = [];
    this.bufLen = 0;
    this.send(out);
  }

  stop(cancel: boolean): void {
    const ws = this.ws;
    if (!ws || this.state === 'idle') return;
    if (cancel) {
      this.gen++;
      this.state = 'idle';
      this.buf = [];
      this.bufLen = 0;
      this.queue = [];
      try {
        ws.close();
      } catch {
        /* closed */
      }
      return;
    }
    this.flush();
    this.state = 'ending';
    this.send('');
    const gen = this.gen;
    setTimeout(() => {
      if (gen === this.gen && this.ws === ws && ws.readyState <= 1) ws.close();
    }, END_WAIT_MS);
  }
}
