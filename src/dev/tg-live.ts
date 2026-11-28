// Dev-only: drives TelegramSource in a real browser engine (read-only checks). Not shipped.
import { TelegramSource } from '../sources/telegram';

(window as unknown as Record<string, unknown>).runTgLive = async (cfg: { apiId: number; apiHash: string; session: string }) => {
  const src = new TelegramSource(cfg);
  const t0 = performance.now();
  await src.start();
  const t1 = performance.now();
  const chats = await src.chats(20);
  const t2 = performance.now();
  const dm = chats.find((c) => c.kind === 'dm');
  const msgs = dm ? await src.messages(dm.id, 30) : [];
  const t3 = performance.now();
  const ch = chats.find((c) => c.kind === 'channel');
  await src.stop();
  return {
    startMs: Math.round(t1 - t0), chatsMs: Math.round(t2 - t1), messagesMs: Math.round(t3 - t2),
    chats: chats.map((c) => ({ kind: c.kind, unread: c.unread, muted: !!c.muted, hasTitle: !!c.title })),
    dmMessages: msgs.map((m) => ({ kind: m.kind, mine: m.mine, hasText: !!m.text, hasSender: !!m.sender, reactions: m.reactions?.length ?? 0 })),
    channelFound: !!ch,
  };
};
