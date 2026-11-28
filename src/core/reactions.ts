// Network reaction sets. Telegram accepts only its own list and silently drops anything else (2026-11-26: a 😂
// sent through Beeper never arrived), so ours are mapped onto it, whichever source sends the reaction.

/** Telegram accepts only its own reaction set: map ours onto it. */
export const TG_REACTION: Record<string, string> = { '❤': '❤', '👍': '👍', '😂': '🤣', '😢': '😢', '🙏': '🙏', '🔥': '🔥' };

/** The emoji to send on a network: Telegram's nearest for Telegram, unchanged elsewhere. */
export const reactionFor = (network: string | undefined, emoji: string): string =>
  network?.toLowerCase() === 'telegram' ? (TG_REACTION[emoji] ?? emoji) : emoji;
