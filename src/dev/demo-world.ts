// A synchronous demo world for the gallery and the glasses gate: builds states from staged chats and
// resolves effects instantly, so states reached by gestures look like the real app, not "Loading…".
import { initialState, reduce, type Action, type Effect, type State } from '../core/state';
import type { Chat, Message } from '../core/types';
import { DemoSource } from '../sources/demo';

export const DEMO_NOW = new Date('2026-11-27T18:30:00').getTime();

export class DemoWorld {
  readonly src: DemoSource;
  constructor(now = DEMO_NOW) {
    this.src = new DemoSource(() => now);
  }

  chats(): Chat[] {
    return this.src.chatsNow();
  }

  messages(chatId: string): Message[] {
    return this.src.messagesNow(chatId);
  }

  /** Start online with every demo chat, AI and voice on. */
  base(now = DEMO_NOW): State {
    let s = initialState(now);
    s = this.step(s, { t: 'conn', conn: 'online', source: 'beeper', hasAi: true, hasVoice: true });
    s = this.step(s, { t: 'chats', chats: this.chats() });
    return s;
  }

  /** Apply an action and resolve its effects synchronously. */
  step(s: State, a: Action): State {
    const [next, fx] = reduce(s, a);
    let out = next;
    for (const f of fx) {
      const follow = this.resolve(out, f);
      if (follow) out = this.step(out, follow);
    }
    return out;
  }

  steps(s: State, actions: Action[]): State {
    return actions.reduce((acc, a) => this.step(acc, a), s);
  }

  private resolve(s: State, f: Effect): Action | null {
    switch (f.t) {
      case 'loadThread':
        return { t: 'thread', chatId: f.chatId, messages: this.messages(f.chatId) };
      case 'loadOlder':
        return { t: 'thread', chatId: f.chatId, messages: [], older: true };
      case 'drafts':
        return { t: 'drafts', chatId: f.chatId, drafts: ['Yes, bringing them', 'Running 10 min late', "Can't tonight, tomorrow?"] };
      case 'catchup':
        return { t: 'catchup', chatId: f.chatId, summary: 'Dev shipped 0.4 to the beta group. Lena asks if someone can review the demo video tonight. Priya booked the room for Friday.' };
      case 'digest':
        return {
          t: 'digest',
          items: [
            { chatId: 'ch-even', title: 'Even Dev', line: 'SDK 0.9.6 adds image streaming' },
            { chatId: 'ch-city', title: 'Da Nang Expats', line: 'power cut in Son Tra tonight' },
            { chatId: 'ch-hn', title: 'Hacker News Daily', line: '30 posts, top: local-first sync' },
          ],
        };
      case 'send':
        return { t: 'sent', chatId: f.chatId, message: { id: `sent-${f.text.length}`, chatId: f.chatId, sender: 'You', mine: true, at: s.now, text: f.text, kind: 'text' } };
      case 'translate':
        return { t: 'translated', messageId: f.messageId, text: 'Bring the glasses, I want to try them' };
      case 'write':
        return { t: 'written', reqId: f.reqId, text: 'On my way, saving you a seat at the front.' };
      case 'photo':
        return { t: 'photo', messageId: f.messageId, ok: true };
      default:
        return null;
    }
  }
}
