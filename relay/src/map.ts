// Pure mapping from Beeper Desktop API objects to the lens's Chat / Message shapes. No I/O here.
import type { Chat, Message, MessageKind } from '../../src/core/types.ts';

export interface BeeperAttachment {
  id?: string;
  type?: string;
  srcURL?: string;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  isGif?: boolean;
  isSticker?: boolean;
  isVoiceNote?: boolean;
  duration?: number;
  posterImg?: string;
}

export interface BeeperReaction {
  reactionKey?: string;
  participantID?: string;
}

export interface BeeperMessage {
  id: string;
  chatID: string;
  senderID?: string;
  senderName?: string;
  timestamp: string;
  sortKey?: string;
  type?: string;
  text?: string;
  isSender?: boolean;
  isDeleted?: boolean;
  attachments?: BeeperAttachment[];
  reactions?: BeeperReaction[];
}

export interface BeeperChat {
  id: string;
  accountID?: string;
  network?: string;
  title?: string;
  type?: 'single' | 'group' | string;
  isReadOnly?: boolean;
  lastActivity?: string;
  unreadCount?: number;
  isMarkedUnread?: boolean;
  isMuted?: boolean;
  participants?: { items?: { fullName?: string; isSelf?: boolean }[]; total?: number };
  preview?: BeeperMessage;
}

const NETWORK_NAMES: Record<string, string> = {
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  signal: 'Signal',
  instagram: 'Instagram',
  'instagram direct': 'Instagram',
  messenger: 'Messenger',
  facebook: 'Messenger',
  'facebook messenger': 'Messenger',
  imessage: 'iMessage',
  'google messages': 'SMS',
  sms: 'SMS',
  linkedin: 'LinkedIn',
  x: 'X',
  twitter: 'X',
  'twitter/x': 'X',
  line: 'LINE',
  'google chat': 'Google Chat',
  'hangouts': 'Google Chat',
  bluesky: 'Bluesky',
  discord: 'Discord',
  slack: 'Slack',
};

/** Display name of the network, e.g. "Google Messages" -> "SMS". Unknown names pass through. */
export function networkName(raw: string | undefined, accountID?: string): string {
  const name = (raw ?? '').trim();
  const hit = NETWORK_NAMES[name.toLowerCase()];
  if (hit) return hit;
  if (name) return name;
  // Fall back to the account id prefix ("local-whatsapp_ba_...", "discordgo", "slackgo.T-U").
  const id = (accountID ?? '').toLowerCase().replace(/^local-/, '');
  for (const key of Object.keys(NETWORK_NAMES)) {
    if (id.startsWith(key.replace(/\s+/g, ''))) return NETWORK_NAMES[key]!;
  }
  return id ? id.split(/[_.]/)[0]! : 'Beeper';
}

export function parseTime(iso: string | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

export function messageKind(m: BeeperMessage): MessageKind {
  const att = m.attachments?.[0];
  switch (m.type) {
    case 'IMAGE': return att?.isSticker ? 'sticker' : 'photo';
    case 'VIDEO': return att?.isGif ? 'photo' : 'video';
    case 'VOICE': return 'voice';
    case 'AUDIO': return att?.isVoiceNote ? 'voice' : 'file';
    case 'STICKER': return 'sticker';
    case 'FILE': return 'file';
    case 'TEXT':
    case 'NOTICE':
    case undefined:
      break;
    default:
      return 'other';
  }
  // Typed as text but carrying an attachment (some bridges do this).
  if (att && !m.text) {
    if (att.isSticker) return 'sticker';
    if (att.isVoiceNote) return 'voice';
    if (att.type === 'img') return 'photo';
    if (att.type === 'video') return 'video';
    if (att.type === 'audio') return 'file';
    return 'file';
  }
  return 'text';
}

export function mapMessage(m: BeeperMessage): Message {
  const kind = messageKind(m);
  const att = m.attachments?.find((a) => a.duration !== undefined) ?? m.attachments?.[0];
  const mine = !!m.isSender;
  const out: Message = {
    id: m.id,
    chatId: m.chatID,
    sender: mine ? 'You' : (m.senderName?.trim() || m.senderID || 'Unknown'),
    mine,
    at: parseTime(m.timestamp),
    text: m.text ?? '',
    kind,
  };
  if ((kind === 'voice' || kind === 'video') && att?.duration !== undefined && Number.isFinite(att.duration)) {
    out.duration = Math.round(att.duration);
  }
  const reactions = (m.reactions ?? []).map((r) => r.reactionKey).filter((k): k is string => !!k);
  if (reactions.length) out.reactions = reactions;
  return out;
}

const PLACEHOLDER: Partial<Record<MessageKind, string>> = {
  photo: 'Photo',
  voice: 'Voice message',
  video: 'Video',
  sticker: 'Sticker',
  file: 'File',
  other: 'Message',
};

/** One-line preview of a message for the chat list. */
export function previewText(m: BeeperMessage | undefined): string {
  if (!m) return '';
  const text = (m.text ?? '').replace(/\s+/g, ' ').trim();
  if (text) return text;
  return PLACEHOLDER[messageKind(m)] ?? '';
}

export function chatKind(c: BeeperChat): Chat['kind'] {
  if (c.type === 'single') return 'dm';
  // A group nobody can post in is a broadcast channel (Telegram channels, WhatsApp channels).
  return c.isReadOnly ? 'channel' : 'group';
}

export function mapChat(c: BeeperChat): Chat {
  const preview = c.preview;
  let unread = c.unreadCount ?? 0;
  if (unread === 0 && c.isMarkedUnread) unread = 1;
  const lastAt = parseTime(c.lastActivity) || parseTime(preview?.timestamp);
  const title = c.title?.trim()
    || c.participants?.items?.find((p) => !p.isSelf)?.fullName
    || 'Unknown chat';
  const out: Chat = {
    id: c.id,
    title,
    network: networkName(c.network, c.accountID),
    unread,
    lastAt,
    lastText: previewText(preview),
    kind: chatKind(c),
  };
  if (c.isMuted) out.muted = true;
  return out;
}
