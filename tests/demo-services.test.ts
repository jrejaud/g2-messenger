// Demo-mode stand-ins for speech and AI (recordings only): the scripted voice must stream words and finish on
// release, one phrase per hold; the staged AI must return three drafts.
import { describe, expect, it, vi } from 'vitest';
import { scriptedVoice, stagedAi } from '../src/dev/demo-services';

describe('demo services', () => {
  it('streams the phrase word by word and hands it over on release, next phrase on the next hold', async () => {
    vi.useFakeTimers();
    const v = scriptedVoice(['on my way now', 'thumbs up'], 100);
    const partials: string[] = [];
    const done: string[] = [];
    await v.start((f, i) => partials.push(`${f}|${i}`), (t) => done.push(t), () => {});
    vi.advanceTimersByTime(450);
    expect(partials).toEqual(['|on', 'on|my', 'on my|way', 'on my way|now']);
    v.stop(false);
    vi.advanceTimersByTime(200);
    expect(done).toEqual(['on my way now']);
    await v.start(() => {}, (t) => done.push(t), () => {});
    v.stop(false);
    vi.advanceTimersByTime(200);
    expect(done[1]).toBe('thumbs up');
    await v.start(() => {}, (t) => done.push(t), () => {});
    v.stop(true);
    vi.advanceTimersByTime(200);
    expect(done).toHaveLength(2);
    vi.useRealTimers();
  });

  it('staged AI drafts three replies per chat', async () => {
    const d = await stagedAi(0).drafts('Marco', [{ id: 'm', chatId: 'marco', sender: 'Marco', mine: false, at: 0, text: 'hi', kind: 'text' }]);
    expect(d).toHaveLength(3);
  });
});
