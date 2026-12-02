import type { SaveState } from './store.ts';

/** The top bar's save word; a tab whose session is lost (store.ts streamLost) says so instead of "offline, changes waiting". */
export function saveWordOf(S: { saved: string; saving: string; offline: string; conflict: string; sessionLost: string }, save: SaveState, sessionLost: boolean): string {
  if (sessionLost) return S.sessionLost;
  return save === 'save.offline' ? S.offline : save === 'save.conflict' ? S.conflict : save === 'save.saving' ? S.saving : S.saved;
}
