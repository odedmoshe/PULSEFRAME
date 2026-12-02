import type { Ghost } from './store.ts';

/**
 * The name on another participant's playhead marker. The owner's own other tab (same actor, another session) is named as such
 * rather than by the internal actor id (journey audit 2026-12-02: two tabs showed each other as «user:local»).
 */
export function ghostName(g: Pick<Ghost, 'actor' | 'kind'>, self: string | null, t: (key: string) => string): string {
  if (g.kind === 'agent') return t('actor.agent');
  if (self && g.actor === self) return t('actor.otherTab');
  return g.actor;
}
