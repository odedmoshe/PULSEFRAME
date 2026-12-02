/**
 * TEST ONLY — LABELLED STAND-INS for W1's parts of «הצעות סאונד», used by the server tests while W1's planner and op body are not in this
 * branch (SOUND_DESIGN_PLAN_BUILT / SOUND_DESIGN_OPS_BUILT false). Never imported by the product. They are NOT the planner's rules: the
 * stand-in planner offers one 'title' cue per text clip (the decisive moment = the clip start) and applies the contract's booth filter,
 * served/removed-by-hand rule and level rule only, so the server's own checks (revision, keys, replace, level step, heard, bad, the hash
 * check, one commit, the open-warning row, undo) can be exercised through the real routes. When W1 lands, the tests use the real parts
 * (`useStandIns()` answers false) and these files stay unused.
 */
import * as T from '@pulseframe/time';
import {
  CUE_ALTERNATIVES, getOp, OpError, SOUND_DESIGN_METHOD, SOUND_DESIGN_OP, SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_PLAN_BUILT, SOUND_DESIGN_RECIPE_ID, SOUND_DESIGN_VERSION,
  soundDesignRunOf, soundDesignSound, soundLevel, type ApplySoundSuggestionsArgs, type ProjectDocument, type SoundDesignSfxId, type SoundPlan, type SoundPlanInput, type SoundSuggestion,
} from '@pulseframe/core';

export const STAND_IN_LABEL = 'LABELLED TEST STAND-IN (W1 not merged): not the sound-suggestion rules';
export const planStandInNeeded = (): boolean => !SOUND_DESIGN_PLAN_BUILT;
export const opStandInNeeded = (): boolean => !SOUND_DESIGN_OPS_BUILT;

/** LABELLED STAND-IN planner: one title cue per text clip of the sequence's text tracks, sound sfx.thud. */
export function standInPlanner(doc: ProjectDocument, input: SoundPlanInput): SoundPlan {
  const sequenceId = input.sequenceId ?? doc.mainSequenceId;
  const seq = doc.sequences[sequenceId]!;
  const run = soundDesignRunOf(doc, sequenceId);
  const live = new Set(seq.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const suggestions: SoundSuggestion[] = [];
  let droppedBad = 0;
  for (const t of seq.tracks) {
    if (t.kind !== 'text') continue;
    for (const c of t.clips) {
      const key = `title:${c.id}`;
      if (run && Object.hasOwn(run.params.cues, key)) continue; // served (live or removed by hand)
      const heard = (id: SoundDesignSfxId) => input.heard?.[id] ?? 'unheard';
      const sfxId = CUE_ALTERNATIVES.title.find((id) => heard(id) !== 'bad');
      if (!sfxId) { droppedBad++; continue; }
      const unheard = heard(sfxId) !== 'ok';
      if (unheard && !input.unheardAllowed) continue; // as W1's planner: guarded, nothing unheard is offered
      const peak = input.peaks?.[sfxId];
      suggestions.push({
        key, kind: 'title', anchorClipId: c.id, cueAt: { ...c.start }, sfxId, start: T.isNegative(T.sub(c.start, soundDesignSound(sfxId).peakAt)) ? T.ZERO : T.sub(c.start, soundDesignSound(sfxId).peakAt),
        gainDb: peak === undefined ? null : soundLevel(sfxId, peak).gainDb, default: 'on', reasons: unheard ? ['unheard'] : [],
        alternatives: CUE_ALTERNATIVES.title.filter((id) => id !== sfxId && (!input.ownerView || heard(id) !== 'bad')),
      });
    }
  }
  const removedByHand = run ? Object.entries(run.params.cues).filter(([, r]) => !live.has(r.clipId)).map(([key, r]) => ({ key, kind: r.kind, anchorClipId: r.anchorClipId, sfxId: r.sfxId })) : [];
  return {
    sequenceId, suggestions, removedByHand, kept: [], skipped: [], speechSources: [], speechLeftOut: [], trackId: run?.params.trackId ?? null, runId: run?.run.id ?? null,
    limiterMissing: !doc.settings.limiter, ...(input.ownerView ? { droppedBad } : {}), method: SOUND_DESIGN_METHOD,
  };
}

/**
 * LABELLED STAND-IN op body for apply_sound_suggestions (installed on the registered op while W1's body is not built; returns the restore
 * function). Dedupe by contentHash (affected only when new), own track id always passed to add_clip, gain through set_clip_gain, one run
 * per sequence with every placed key recorded; `served` refused unless the key is in args.again and its recorded clip is gone.
 */
export function installStandInOp(): () => void {
  const def = getOp(SOUND_DESIGN_OP)!;
  const original = def.apply;
  def.apply = ((d: ProjectDocument, a: ApplySoundSuggestionsArgs, ctx: Parameters<typeof original>[2]) => {
    const sequenceId = a.sequenceId ?? d.mainSequenceId;
    const seq = d.sequences[sequenceId]!;
    const affected: string[] = [];
    const assetIds: Partial<Record<SoundDesignSfxId, string>> = {};
    const deduplicated: SoundDesignSfxId[] = [];
    for (const x of a.assets) {
      const existing = Object.values(d.assets).find((y) => y.contentHash === x.asset.contentHash);
      const id = existing?.id ?? ctx.newId('ast');
      if (!existing) { d.assets[id] = { id, ...x.asset }; affected.push(id); } else deduplicated.push(x.sfxId);
      assetIds[x.sfxId] = id;
    }
    const run = soundDesignRunOf(d, sequenceId);
    let trackId: string;
    if ('trackId' in a.track) trackId = a.track.trackId;
    else { const r = getOp('add_track')!.apply(d, { sequenceId, kind: 'audio', name: a.track.name }, ctx); trackId = r.output!.trackId as string; affected.push(...r.affectedIds); }
    const live = (cid: string) => seq.tracks.some((t) => t.clips.some((c) => c.id === cid));
    const cues = { ...(run?.params.cues ?? {}) };
    const clipIds: Record<string, string> = {};
    for (const p of a.placements) {
      const rec = cues[p.key];
      if (rec && !(a.again?.includes(p.key) && !live(rec.clipId))) throw new OpError('invalid_args', `the suggestion ${p.key} was already placed by sound suggestions`, { reason: 'sound_already_served' });
      const r = getOp('add_clip')!.apply(d, { sequenceId, assetId: assetIds[p.sfxId]!, trackId, start: p.start, withLinkedAudio: false }, ctx);
      const clipId = r.output!.clipId as string;
      affected.push(...r.affectedIds);
      getOp('set_clip_gain')!.apply(d, { clipId, gain: p.gain }, ctx);
      clipIds[p.key] = clipId;
      cues[p.key] = { clipId, kind: p.kind, anchorClipId: p.anchorClipId, cueAt: p.cueAt, start: p.start, sfxId: p.sfxId };
    }
    const runId = run?.run.id ?? ctx.newId('run');
    const createdIds = [...new Set([...(run?.run.createdIds ?? []), ...Object.values(clipIds)])].filter(live);
    d.recipeRuns[runId] = { id: runId, recipeId: SOUND_DESIGN_RECIPE_ID, params: { version: SOUND_DESIGN_VERSION, sequenceId, trackId, cues }, createdIds, fingerprints: {}, steps: a.steps };
    affected.push(runId);
    return { affectedIds: affected, summary: `${STAND_IN_LABEL}: placed ${a.placements.length}`, output: { runId, trackId, clipIds, assetIds, deduplicated } };
  }) as typeof original;
  return () => { def.apply = original; };
}
