/**
 * Sound suggestions in this browser (wave 8 sounddesign; proof check D9, browser half): window.__pfSoundDesign gives the proof
 *  - plan(doc, input): core planSoundSuggestions as JSON, which must deep-equal the server's plan (the same function in Node);
 *  - soundClips(doc, sequenceId?): the audio plan's clips whose asset is one of the ten built-in sounds, as {hash, at, gain} sorted by
 *    start sample then hash (ids are left out: the ghost and a committed apply use different id seeds, verify C11);
 *  - ghostClips(doc, plan, key, sounds, lang): the same list for the ghost document the card builds for that row.
 * Until the planner and the op are built these throw SoundDesignNotBuilt / a refusal, so the proof reports the check as blocked.
 * IMPORT LINE for apps/web/src/selftest.ts (a frozen shared file; the integrator adds it): import './editor/sounddesign/sounddesign.selftest.ts';
 */
import { audioPlan } from '@pulseframe/engine';
import { isSoundDesignSfx, planSoundSuggestions, type ProjectDocument, type SoundDesignSoundRow, type SoundPlan, type SoundPlanInput } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { buildGhost, buildRows, emptyChoices } from './sounddesign.logic.ts';

export interface SoundClipFact { hash: string; at: number; gain: number }

export function soundClips(doc: ProjectDocument, sequenceId?: string): SoundClipFact[] {
  return audioPlan(doc, sequenceId ?? doc.mainSequenceId).clips
    .flatMap((c) => { const a = doc.assets[c.assetId]; const id = a?.provenance.procedural?.id; return a && id && isSoundDesignSfx(id) ? [{ hash: a.contentHash, at: c.at, gain: c.gain }] : []; })
    .sort((x, y) => x.at - y.at || (x.hash < y.hash ? -1 : x.hash > y.hash ? 1 : 0));
}
export function ghostClips(doc: ProjectDocument, plan: SoundPlan, key: string, sounds: SoundDesignSoundRow[], lang: Lang): SoundClipFact[] {
  const row = buildRows(plan, sounds, 'open', emptyChoices(), new Set()).find((r) => r.s.key === key);
  if (!row) throw new Error(`no row ${key}`);
  const g = buildGhost(doc, plan, row, sounds, lang);
  if (!g.ok) throw new Error(`ghost: ${g.why} ${g.detail ?? ''}`);
  return soundClips(g.doc, plan.sequenceId);
}
const hook = { plan: (doc: ProjectDocument, input: SoundPlanInput): string => JSON.stringify(planSoundSuggestions(doc, input)), soundClips, ghostClips };
export type PfSoundDesignHook = typeof hook;
if (typeof window !== 'undefined') (window as unknown as { __pfSoundDesign: PfSoundDesignHook }).__pfSoundDesign = hook;
