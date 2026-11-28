// Per-network visibility, like Beeper's mobile app (Jordan, 2026-11-27): each network shows DMs and groups, DMs
// only, or nothing. A hidden chat never reaches the lens: not in a list, not as a banner.
import type { Chat } from './types';

export type Visibility = 'all' | 'dms' | 'none';

export const VISIBILITY_LABELS: Record<Visibility, string> = { all: 'DMs and groups', dms: 'DMs only', none: 'Nothing' };

/** Networks hidden unless the wearer turns them on (Discord servers are mostly noise on the lens). */
export const DEFAULT_NETWORKS: Readonly<Record<string, Visibility>> = { Discord: 'none' };

export const visibilityOf = (network: string, networks: Record<string, Visibility> | undefined): Visibility =>
  networks?.[network] ?? DEFAULT_NETWORKS[network] ?? 'all';

export function visible(chat: Pick<Chat, 'network' | 'kind'>, networks: Record<string, Visibility> | undefined): boolean {
  const v = visibilityOf(chat.network, networks);
  return v === 'all' || (v === 'dms' && chat.kind === 'dm');
}
