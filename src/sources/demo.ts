// Staged chats with made-up people (and real CC0 photos), for the simulator, the glasses gate and demo recordings.
// Behaves like a real source: sends append, reactions stick, and `inject` delivers a new message.
import type { Chat, Message, Source, SourceEvent } from '../core/types';
import dogUrl from '../dev/photos/dog.jpg';
import fishUrl from '../dev/photos/fish.jpg';
import riverUrl from '../dev/photos/river.jpg';
import skylineUrl from '../dev/photos/skyline.jpg';

/** Real photographs for the staged photos (CC0, see src/dev/photos/SOURCES.md), by message id. */
const PHOTOS: Record<string, string> = { 'marco-dog': dogUrl, 'marco-fish': fishUrl, 'marco-river': riverUrl, 'marco-skyline': skylineUrl };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

interface Seed {
  id: string;
  title: string;
  network: string;
  kind: Chat['kind'];
  unread: number;
  ago: number;
  chosen?: boolean;
  /** Marked close on the phone: listed under Messages. */
  close?: boolean;
  messages: [string, string, number, Partial<Message>?][]; // sender ("me" = mine), text, ago ms, extra
}

const SEEDS: Seed[] = [
  {
    id: 'marco', title: 'Marco', network: 'WhatsApp', kind: 'dm', unread: 2, ago: 2 * MIN, chosen: true,
    messages: [
      ['Marco', 'Did you land ok?', 2 * DAY + 5 * HOUR],
      ['me', 'Yes, just got to the hotel. The airport was chaos', 2 * DAY + 4.9 * HOUR],
      ['Marco', 'Classic. Dinner tomorrow?', 2 * DAY + 4.5 * HOUR],
      ['me', 'Sure, somewhere near the river?', 2 * DAY + 4.4 * HOUR],
      ['Marco', 'There is a place with grilled fish everyone talks about', 2 * DAY + 4.3 * HOUR],
      ['Marco', 'This one, right on the river', 2 * DAY + 4.25 * HOUR, { kind: 'photo', id: 'marco-river' }],
      ['Marco', 'I will book for 7', 2 * DAY + 4.2 * HOUR],
      ['me', 'Perfect', 2 * DAY + 4.1 * HOUR, { reactions: ['👍'] }],
      ['Marco', 'Running 10 min late, order the squid for me', DAY + 3 * HOUR],
      ['me', 'Done. They only had two left', DAY + 2.9 * HOUR],
      ['Marco', 'You are a hero', DAY + 2.8 * HOUR],
      ['Marco', 'Photo from last night', DAY + 1 * HOUR, { kind: 'photo', id: 'marco-fish' }],
      ['me', 'Best fish I have had all year', DAY + 0.9 * HOUR],
      ['Marco', 'Told you', DAY + 0.8 * HOUR, { reactions: ['😂'] }],
      ['Marco', 'Are you coming to the demo tonight?', 3 * HOUR],
      ['me', 'Yes, leaving in 10', 2.9 * HOUR, { reactions: ['❤'] }],
      ['Marco', '', 30 * MIN, { kind: 'photo', id: 'marco-skyline' }],
      ['Marco', 'bring the glasses, I want to try them', 20 * MIN, { kind: 'voice', duration: 14 }],
      ['Marco', 'Look who is coming too', 8 * MIN, { kind: 'photo', id: 'marco-dog' }],
      ['Marco', 'The venue is the rooftop on the third floor', 2 * MIN],
    ],
  },
  {
    id: 'priya', title: 'Priya', network: 'Telegram', kind: 'dm', unread: 1, ago: 14 * MIN, chosen: true,
    messages: [
      ['Priya', 'Booked the room for Friday', 3 * HOUR],
      ['me', 'Thank you!', 2.5 * HOUR],
      ['Priya', 'Can you send me the slides before noon?', 14 * MIN],
    ],
  },
  {
    id: 'crew', title: 'Hackathon crew', network: 'Telegram', kind: 'group', unread: 23, ago: 1 * HOUR, close: true,
    messages: [
      ['Dev', 'Build is green', 5 * HOUR],
      ['Lena', 'Can someone review the demo video tonight?', 4 * HOUR],
      ['Priya', 'Room is booked for Friday', 3 * HOUR],
      ['Dev', 'Shipped 0.4 to the beta group', 1 * HOUR],
    ],
  },
  {
    id: 'lena', title: 'Lena', network: 'LINE', kind: 'dm', unread: 0, ago: 3 * HOUR,
    messages: [
      ['Lena', 'Thanks for the intro yesterday', 4 * HOUR],
      ['me', 'Any time, he is great', 3 * HOUR],
    ],
  },
  {
    id: 'dev', title: 'Dev', network: 'Signal', kind: 'dm', unread: 0, ago: DAY,
    messages: [
      ['Dev', 'Pushed the fix', DAY + HOUR],
      ['me', 'Nice, testing now', DAY],
    ],
  },
  { id: 'sofia', title: 'Sofia', network: 'Instagram', kind: 'dm', unread: 0, ago: DAY + 2 * HOUR, messages: [['Sofia', 'That cafe was amazing', DAY + 2 * HOUR]] },
  { id: 'climb', title: 'Climbing Tuesday', network: 'WhatsApp', kind: 'group', unread: 0, ago: 2 * DAY, messages: [['Tom', 'Same time next week?', 2 * DAY]] },
  {
    id: 'nomads', title: 'Riverside Nomads', network: 'WhatsApp', kind: 'group', unread: 48, ago: 25 * MIN,
    messages: [['Jules', 'Anyone know a good dentist?', 3 * HOUR], ['Ravi', 'Coworking day at the beach cafe tomorrow', 25 * MIN]],
  },
  {
    id: 'founders', title: 'Founders Thursday', network: 'Telegram', kind: 'group', unread: 12, ago: 4 * HOUR,
    messages: [['Mai', 'Slides from last week are in the drive', 4 * HOUR]],
  },
  { id: 'kenji', title: 'Kenji', network: 'Telegram', kind: 'dm', unread: 0, ago: 2 * DAY + HOUR, messages: [['me', 'See you in Osaka', 2 * DAY + HOUR]] },
  { id: 'mom', title: 'Mum', network: 'iMessage', kind: 'dm', unread: 0, ago: 3 * DAY, messages: [['Mum', 'Call me when you can', 3 * DAY]] },
  { id: 'nina', title: 'Nina', network: 'Messenger', kind: 'dm', unread: 0, ago: 4 * DAY, messages: [['Nina', 'Happy birthday!!', 4 * DAY]] },
  { id: 'flat', title: 'Flat 4B', network: 'WhatsApp', kind: 'group', unread: 0, ago: 5 * DAY, messages: [['Ana', 'Who took my oat milk', 5 * DAY]] },
  { id: 'omar', title: 'Omar', network: 'SMS', kind: 'dm', unread: 0, ago: 6 * DAY, messages: [['Omar', 'Your package is at the front desk', 6 * DAY]] },
  { id: 'ch-even', title: 'Even Dev', network: 'Telegram', kind: 'channel', unread: 4, ago: 2 * HOUR, messages: [['Even Dev', 'SDK 0.9.6 adds image streaming and faster page rebuilds', 2 * HOUR]] },
  { id: 'ch-city', title: 'Da Nang Expats', network: 'Telegram', kind: 'channel', unread: 12, ago: 5 * HOUR, messages: [['Da Nang Expats', 'Power cut in Son Tra tonight from 8 to 11', 5 * HOUR]] },
  { id: 'ch-hn', title: 'Hacker News Daily', network: 'Telegram', kind: 'channel', unread: 30, ago: 9 * HOUR, messages: [['HN', 'Top today: local-first sync without a server', 9 * HOUR]] },
];

export class DemoSource implements Source {
  readonly kind = 'demo' as const;
  private store = new Map<string, { chat: Chat; messages: Message[] }>();
  private subs = new Set<(e: SourceEvent) => void>();
  private seq = 1000;

  constructor(private now: () => number = () => Date.now(), network?: string) {
    const t = this.now();
    for (const s of SEEDS) {
      const messages: Message[] = s.messages.map(([sender, text, ago, extra], i) => ({
        id: `${s.id}-${i}`, chatId: s.id, sender: sender === 'me' ? 'You' : sender, mine: sender === 'me',
        at: t - ago, text, kind: 'text', ...extra,
      }));
      const last = messages[messages.length - 1];
      this.store.set(s.id, {
        chat: {
          id: s.id, title: s.title, network: network ?? s.network, kind: s.kind, unread: s.unread, lastAt: t - s.ago,
          lastText: last?.text ?? '', chosen: s.chosen, close: s.close,
        },
        messages,
      });
    }
  }

  async start(): Promise<void> {}
  async stop(): Promise<void> {}

  async chats(limit: number): Promise<Chat[]> {
    return [...this.store.values()].map((x) => x.chat).sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
  }

  async messages(chatId: string, limit: number, before?: string): Promise<Message[]> {
    const all = this.store.get(chatId)?.messages ?? [];
    const end = before ? all.findIndex((m) => m.id === before) : all.length;
    return all.slice(Math.max(0, (end < 0 ? all.length : end) - limit), end < 0 ? all.length : end);
  }

  async send(chatId: string, text: string): Promise<Message> {
    const entry = this.store.get(chatId);
    const m: Message = { id: `sent-${this.seq++}`, chatId, sender: 'You', mine: true, at: this.now(), text, kind: 'text' };
    if (entry) {
      entry.messages.push(m);
      entry.chat = { ...entry.chat, lastAt: m.at, lastText: text, unread: 0 };
    }
    return m;
  }

  async react(chatId: string, messageId: string, emoji: string): Promise<void> {
    const m = this.store.get(chatId)?.messages.find((x) => x.id === messageId);
    if (m) m.reactions = [...(m.reactions ?? []), emoji];
  }

  async markRead(chatId: string): Promise<void> {
    const e = this.store.get(chatId);
    if (e) e.chat = { ...e.chat, unread: 0 };
  }

  /** The staged photo: a real CC0 photograph when the message has one, else a drawn scene; null outside a browser. */
  async media(chatId: string, messageId: string): Promise<Blob | null> {
    const m = this.store.get(chatId)?.messages.find((x) => x.id === messageId);
    if (!m || m.kind !== 'photo' || typeof document === 'undefined') return null;
    const url = PHOTOS[messageId];
    if (url) {
      const r = await fetch(url).catch(() => null);
      if (r?.ok) return r.blob();
    }
    return demoPhoto(Number(messageId.split('-').pop()) || 0);
  }

  on(cb: (e: SourceEvent) => void): () => void {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }

  /** Synchronous views for the gallery. */
  chatsNow(): Chat[] {
    return [...this.store.values()].map((x) => x.chat);
  }

  messagesNow(chatId: string): Message[] {
    return this.store.get(chatId)?.messages ?? [];
  }

  /** Deliver a new incoming message, as if someone just wrote. */
  inject(chatId: string, sender: string, text: string): Message | null {
    const e = this.store.get(chatId);
    if (!e) return null;
    const m: Message = { id: `in-${this.seq++}`, chatId, sender, mine: false, at: this.now(), text, kind: 'text' };
    e.messages.push(m);
    e.chat = { ...e.chat, lastAt: m.at, lastText: text, unread: e.chat.unread + 1 };
    for (const cb of this.subs) cb({ t: 'message', message: m, chat: e.chat });
    return m;
  }
}

/** A simple drawn scene (sky, sun, hills, a few buildings) that differs per seed, as a PNG. */
export function demoPhoto(seed: number): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 360;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 360);
  sky.addColorStop(0, '#0b1d3a');
  sky.addColorStop(1, seed % 2 ? '#f0a35e' : '#6fa8dc');
  g.fillStyle = sky;
  g.fillRect(0, 0, 480, 360);
  g.fillStyle = '#fff6d5';
  g.beginPath();
  g.arc(120 + ((seed * 70) % 260), 90, 34, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2d3b2f';
  g.beginPath();
  g.moveTo(0, 260);
  for (let x = 0; x <= 480; x += 40) g.lineTo(x, 230 - 40 * Math.sin((x + seed * 37) / 70));
  g.lineTo(480, 360);
  g.lineTo(0, 360);
  g.fill();
  g.fillStyle = '#111';
  for (let i = 0; i < 6; i++) {
    const h = 60 + ((seed * 13 + i * 29) % 90);
    g.fillRect(30 + i * 75, 360 - h, 48, h);
  }
  g.fillStyle = '#f5d76e';
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) if ((i + j + seed) % 3) g.fillRect(40 + i * 75 + j * 12, 320 - j * 18, 6, 8);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
