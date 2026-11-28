// The data model every source maps into. The lens never knows which source a chat came from,
// beyond the network label it shows ("WhatsApp", "Telegram").

export type SourceKind = 'telegram' | 'beeper' | 'demo';

export interface Chat {
  id: string;
  title: string;
  /** Display name of the network: "Telegram", "WhatsApp", "Signal"... */
  network: string;
  unread: number;
  /** ms epoch of the newest message. */
  lastAt: number;
  lastText: string;
  kind: 'dm' | 'group' | 'channel';
  muted?: boolean;
  /** Tagged by the user on the phone: "Notify me only for these chats". */
  chosen?: boolean;
  /** A group the user marked close on the phone: listed under Messages with the DMs, not under Groups. */
  close?: boolean;
}

export type MessageKind = 'text' | 'photo' | 'voice' | 'video' | 'sticker' | 'file' | 'other';

export interface Message {
  id: string;
  chatId: string;
  sender: string;
  mine: boolean;
  /** ms epoch. */
  at: number;
  text: string;
  kind: MessageKind;
  /** Voice/video length in seconds. */
  duration?: number;
  /** Reactions on the message, as emoji or words. */
  reactions?: string[];
}

export type SourceEvent =
  | { t: 'message'; message: Message; chat: Chat }
  | { t: 'chat'; chat: Chat }
  | { t: 'status'; online: boolean; detail?: string };

/** One chat backend. Telegram runs in the phone WebView; Beeper goes through the relay. */
export interface Source {
  readonly kind: SourceKind;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Newest first. */
  chats(limit: number): Promise<Chat[]>;
  /** Oldest first, ending at the newest (or before `before`). */
  messages(chatId: string, limit: number, before?: string): Promise<Message[]>;
  send(chatId: string, text: string): Promise<Message>;
  react(chatId: string, messageId: string, emoji: string): Promise<void>;
  markRead(chatId: string): Promise<void>;
  /** Photo bytes for the viewer (any browser-decodable image). */
  media?(chatId: string, messageId: string): Promise<Blob | null>;
  on(cb: (e: SourceEvent) => void): () => void;
}
