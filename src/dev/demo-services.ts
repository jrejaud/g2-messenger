// Scripted speech and AI for demo mode only (the simulator has no microphone and recordings must not call a
// real model). Each hold "hears" the next scripted phrase word by word; the AI returns staged drafts.
import type { Message } from '../core/types';
import type { Ai, Voice } from '../lens/app';

/** Speaks the next phrase of `phrases` on each hold, one word every `wordMs`; the release finishes it. */
export function scriptedVoice(phrases: string[], wordMs = 260): Voice {
  let turn = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let done: ((text: string) => void) | undefined;
  let phrase = '';
  return {
    async start(onPartial, onDone) {
      phrase = phrases[Math.min(turn++, phrases.length - 1)] ?? '';
      done = onDone;
      const words = phrase.split(/\s+/).filter(Boolean);
      let n = 0;
      clearInterval(timer);
      timer = setInterval(() => {
        n = Math.min(n + 1, words.length);
        // Settled words, then the newest one still "interim" like a live recognizer.
        onPartial(words.slice(0, Math.max(0, n - 1)).join(' '), words[n - 1] ?? '');
        if (n >= words.length) clearInterval(timer);
      }, wordMs);
    },
    push() {},
    stop(cancel) {
      clearInterval(timer);
      const cb = done;
      done = undefined;
      if (!cancel && cb) setTimeout(() => cb(phrase), 150);
    },
  };
}

const DRAFTS: Record<string, string[]> = {
  marco: ['On my way, save me a seat', 'Running 5 min late, start without me', 'Which entrance is the rooftop?'],
  priya: ['Sending them in 10 minutes', 'Done, check your inbox', 'Can I send them by 1 instead?'],
};

/** Staged AI: three drafts per chat, the said text back as the written reply, short canned lines elsewhere. */
export function stagedAi(delayMs = 700): Ai {
  const wait = <T>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), delayMs));
  return {
    drafts: (_title, history: Message[]) => wait(DRAFTS[history[0]?.chatId ?? ''] ?? ['Sounds good', 'On my way', 'Can we talk later?']),
    write: (_title, _history, said) => wait(said.charAt(0).toUpperCase() + said.slice(1)),
    catchup: () => wait('Lena wants a demo video review tonight; Dev shipped 0.4 to the beta group.'),
    digest: (channels) => wait(channels.map((c) => ({ chatId: c.chatId, title: c.title, line: c.posts[c.posts.length - 1]?.text ?? '' }))),
    translate: (text) => wait(text),
    emoji: async () => null,
  };
}
