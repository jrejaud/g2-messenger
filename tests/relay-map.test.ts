import { describe, expect, it } from 'vitest';
import { chatKind, mapChat, mapMessage, messageKind, networkName, previewText } from '../relay/src/map.ts';
import { pickImage, sortMessages } from '../relay/src/beeper.ts';

const base = { id: 'm1', chatID: '!c:beeper.com', timestamp: '2026-11-20T10:00:00.000Z' };

describe('networkName', () => {
  it('maps Beeper network names to display names', () => {
    expect(networkName('Google Messages')).toBe('SMS');
    expect(networkName('Twitter')).toBe('X');
    expect(networkName('Facebook Messenger')).toBe('Messenger');
    expect(networkName('WhatsApp')).toBe('WhatsApp');
    expect(networkName('iMessage')).toBe('iMessage');
    expect(networkName('Telegram')).toBe('Telegram');
    expect(networkName('Instagram')).toBe('Instagram');
    expect(networkName('LINE')).toBe('LINE');
    expect(networkName('Google Chat')).toBe('Google Chat');
  });
  it('falls back to the account id, then passes unknown names through', () => {
    expect(networkName(undefined, 'local-whatsapp_ba_abc')).toBe('WhatsApp');
    expect(networkName(undefined, 'discordgo')).toBe('Discord');
    expect(networkName('Matrix')).toBe('Matrix');
    expect(networkName(undefined, undefined)).toBe('Beeper');
  });
});

describe('mapMessage', () => {
  it('maps a plain incoming text', () => {
    const m = mapMessage({ ...base, senderID: '@x:y', senderName: 'Ana', type: 'TEXT', text: 'hi', isSender: false });
    expect(m).toEqual({ id: 'm1', chatId: '!c:beeper.com', sender: 'Ana', mine: false, at: Date.parse(base.timestamp), text: 'hi', kind: 'text' });
  });
  it('marks own messages and names them You', () => {
    const m = mapMessage({ ...base, senderName: 'Me', text: 'yo', isSender: true });
    expect(m.mine).toBe(true);
    expect(m.sender).toBe('You');
  });
  it('falls back to the sender id when there is no name', () => {
    expect(mapMessage({ ...base, senderID: '@bob:x' }).sender).toBe('@bob:x');
  });
  it('maps voice with a rounded duration', () => {
    const m = mapMessage({ ...base, type: 'VOICE', attachments: [{ type: 'audio', isVoiceNote: true, duration: 13.6 }] });
    expect(m.kind).toBe('voice');
    expect(m.duration).toBe(14);
  });
  it('maps media kinds', () => {
    expect(messageKind({ ...base, type: 'IMAGE', attachments: [{ type: 'img' }] })).toBe('photo');
    expect(messageKind({ ...base, type: 'IMAGE', attachments: [{ type: 'img', isSticker: true }] })).toBe('sticker');
    expect(messageKind({ ...base, type: 'VIDEO', attachments: [{ type: 'video', duration: 3 }] })).toBe('video');
    expect(messageKind({ ...base, type: 'STICKER' })).toBe('sticker');
    expect(messageKind({ ...base, type: 'FILE' })).toBe('file');
    expect(messageKind({ ...base, type: 'AUDIO', attachments: [{ type: 'audio' }] })).toBe('file');
    expect(messageKind({ ...base, type: 'LOCATION' })).toBe('other');
    expect(messageKind({ ...base, type: 'TEXT', attachments: [{ type: 'img' }] })).toBe('photo');
    expect(messageKind({ ...base, type: 'TEXT', text: 'caption', attachments: [{ type: 'img' }] })).toBe('text');
  });
  it('collects reaction keys and omits an empty list', () => {
    expect(mapMessage({ ...base, reactions: [{ reactionKey: '👍' }, { reactionKey: '❤️' }] }).reactions).toEqual(['👍', '❤️']);
    expect(mapMessage({ ...base, reactions: [] }).reactions).toBeUndefined();
  });
  it('ignores a bad timestamp', () => {
    expect(mapMessage({ ...base, timestamp: 'nope' }).at).toBe(0);
  });
});

describe('mapChat', () => {
  const chat = { id: '!c:x', network: 'Google Messages', title: 'Omar', type: 'single', lastActivity: '2026-11-20T09:00:00.000Z', unreadCount: 3, isMuted: true };
  it('maps a dm', () => {
    expect(mapChat({ ...chat, preview: { ...base, text: 'package   at\nthe desk' } })).toEqual({
      id: '!c:x', title: 'Omar', network: 'SMS', unread: 3, lastAt: Date.parse('2026-11-20T09:00:00.000Z'),
      lastText: 'package at the desk', kind: 'dm', muted: true,
    });
  });
  it('distinguishes group and channel', () => {
    expect(chatKind({ id: 'a', type: 'group' })).toBe('group');
    expect(chatKind({ id: 'a', type: 'group', isReadOnly: true })).toBe('channel');
    expect(chatKind({ id: 'a', type: 'single', isReadOnly: true })).toBe('dm');
  });
  it('counts a manually marked-unread chat as 1 unread', () => {
    expect(mapChat({ id: 'a', type: 'single', unreadCount: 0, isMarkedUnread: true }).unread).toBe(1);
  });
  it('uses a placeholder preview for media and the other participant as title', () => {
    expect(previewText({ ...base, type: 'VOICE' })).toBe('Voice message');
    expect(previewText({ ...base, type: 'IMAGE', attachments: [{ type: 'img' }] })).toBe('Photo');
    const c = mapChat({ id: 'a', type: 'single', participants: { items: [{ fullName: 'Me', isSelf: true }, { fullName: 'Kenji' }] } });
    expect(c.title).toBe('Kenji');
    expect(c.muted).toBeUndefined();
  });
});

describe('helpers', () => {
  it('sorts messages oldest first, ties by sortKey', () => {
    const out = sortMessages([
      { ...base, id: 'b', timestamp: '2026-11-20T10:00:05.000Z', sortKey: '2' },
      { ...base, id: 'a', timestamp: '2026-11-20T10:00:00.000Z', sortKey: '1' },
      { ...base, id: 'c', timestamp: '2026-11-20T10:00:05.000Z', sortKey: '3' },
    ]);
    expect(out.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });
  it('picks an image, or a video poster', () => {
    expect(pickImage([{ type: 'audio' }, { type: 'img', id: 'i' }])?.id).toBe('i');
    expect(pickImage([{ type: 'video', posterImg: 'p', id: 'v' }])?.id).toBe('v');
    expect(pickImage([{ type: 'video' }])).toBeUndefined();
  });
});
