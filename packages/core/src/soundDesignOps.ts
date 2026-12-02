/**
 * «הצעות סאונד» — the internal op apply_sound_suggestions (wave 8 `sounddesign`). The REGISTRATION (name, version, internal, args,
 * description) is lead-built and frozen; the body is BUILDER W1's.
 *
 * What W1 builds (contract header; verify C2, C10):
 *  - every asset: kind audio, origin generated, procedural.id === its sfxId (one of the ten) → else notBuiltin; added to the library
 *    deduplicated by contentHash, pushed to `affected` only when new (packOps.ts add_builtin_music), so undo keeps an asset that was there;
 *  - the track: { trackId } must be the run's track (trackNotOurs) — or { create } makes an audio track named `name` and, with `duck`,
 *    sets ducking through set_ducking's own body (SOUND_DESIGN_LIMITS numbers); EVERY add_clip gets that track id (C2a);
 *  - each placement: its sfxId has an asset in `assets` (assetMissing), gain ≤ soundGainCap(peak) (tooLoud), key unique (duplicateKey)
 *    and not in the run's cues (served), anchor clip in the sequence (anchorMissing); placed through add_clip's own schema and body, then
 *    the gain through set_clip_gain's body; add_clip's own refusals (overlap, locked track) pass through with the step index in details;
 *  - the run: runId given → must be this sequence's sounddesign run (runNotOurs), updated in place; absent → a new run with ctx.newId;
 *    params.cues gains every placed key (SoundDesignCueRecordSchema), createdIds/fingerprints/ranges as templates record them
 *    (runFingerprints), steps from the args; written LAST.
 * Undo: the generic entity restore (asset, track, trackOrder, clip, recipeRun are entities).
 */
import { z } from 'zod';
import { defineOp, findClip, getOp, newTrack, OpError, runFingerprints, type OpContext } from './ops.ts';
import type { ProjectDocument, RunRange } from './schema.ts';
import { clipEnd } from './validate.ts';
import {
  ApplySoundSuggestionsArgsSchema, SOUND_DESIGN_LIMITS, SOUND_DESIGN_OP, SOUND_DESIGN_RECIPE_ID, SOUND_DESIGN_VERSION, soundDesignRefusal, soundDesignRunOf, soundGainCap,
  type ApplySoundSuggestionsOutput, type SoundDesignCueRecord, type SoundDesignSfxId,
} from './soundDesignContract.ts';

/** True once W1 has built the body (the fuzz test, the routes and the proof read it). */
export const SOUND_DESIGN_OPS_BUILT: boolean = true;

/** Run a public op's own schema and body inside this one (add_clip, set_clip_gain, set_ducking), so it places and refuses exactly as it does. */
function viaOp(name: string, d: ProjectDocument, args: Record<string, unknown>, ctx: OpContext, step: number | null) {
  const def = getOp(name)!;
  const parsed = def.args.safeParse(args);
  if (!parsed.success) throw new OpError('invalid_args', `${name}${step === null ? '' : ` (placement ${step})`}: ${z.prettifyError(parsed.error)}`, step === null ? {} : { step });
  try { return def.apply(d, parsed.data, ctx); } catch (e) {
    if (e instanceof OpError && step !== null) e.details = { step, ...e.details };
    throw e;
  }
}

defineOp({
  name: SOUND_DESIGN_OP,
  version: 1,
  internal: true,
  description: 'Place the sound suggestions the server planned, as one step: the editor\'s own built-in sounds (added to the library once, by content) on the sequence\'s sound-effects track, each at its planned start and level, and record which suggestions were placed so they are not offered again.',
  args: ApplySoundSuggestionsArgsSchema,
  apply(d, a, ctx) {
    const seqId = a.sequenceId ?? d.mainSequenceId;
    const seq = Object.hasOwn(d.sequences, seqId) ? d.sequences[seqId]! : undefined;
    if (!seq) throw new OpError('not_found', `sequence ${seqId} not found`, { sequenceId: seqId });
    // the run: one per sequence (C10); given → it must be this sequence's; absent → there must be none yet
    const runOf = soundDesignRunOf(d, seq.id);
    if (a.runId !== undefined ? !runOf || runOf.run.id !== a.runId : !!runOf) throw soundDesignRefusal('runNotOurs', { runId: a.runId ?? null }, a.runId ?? 'none');
    // the track: the run's own, or a new one (C2a: its id goes to every add_clip)
    if ('trackId' in a.track) {
      const t = seq.tracks.find((x) => x.id === (a.track as { trackId: string }).trackId);
      if (!runOf || runOf.params.trackId !== a.track.trackId || !t || t.kind !== 'audio') throw soundDesignRefusal('trackNotOurs', { trackId: a.track.trackId }, a.track.trackId);
    }
    // the sounds: each one of the ten, made by the server (kind audio, origin generated, procedural id = its sfxId)
    const bySfx = new Map<SoundDesignSfxId, (typeof a.assets)[number]>();
    for (const x of a.assets) {
      const m = x.asset, pid = m.provenance.procedural?.id;
      if (m.kind !== 'audio' || !m.audio || m.video || m.image || m.provenance.origin !== 'generated' || pid !== x.sfxId) throw soundDesignRefusal('notBuiltin', { sfxId: x.sfxId, procedural: pid ?? null }, pid ?? x.sfxId);
      if (!bySfx.has(x.sfxId)) bySfx.set(x.sfxId, x);
    }
    // the placements, all checked before anything changes
    const keys = new Set<string>();
    for (const p of a.placements) {
      if (keys.has(p.key)) throw soundDesignRefusal('duplicateKey', { key: p.key }, p.key);
      keys.add(p.key);
      if (runOf && Object.hasOwn(runOf.params.cues, p.key) && !(a.again?.includes(p.key) && !findClip(d, runOf.params.cues[p.key]!.clipId))) throw soundDesignRefusal('served', { key: p.key }, p.key);
      const src = bySfx.get(p.sfxId);
      if (!src) throw soundDesignRefusal('assetMissing', { key: p.key, sfxId: p.sfxId }, p.sfxId);
      if (p.gain > soundGainCap(src.peakDbfs)) throw soundDesignRefusal('tooLoud', { key: p.key, gain: p.gain, cap: soundGainCap(src.peakDbfs) }, p.key);
      if (!seq.tracks.some((t) => t.clips.some((c) => c.id === p.anchorClipId))) throw soundDesignRefusal('anchorMissing', { key: p.key, clipId: p.anchorClipId }, p.anchorClipId);
    }
    const affected: string[] = [];
    // the track
    let trackId: string;
    if ('trackId' in a.track) trackId = a.track.trackId;
    else {
      const t = newTrack(seq, 'audio', ctx, a.track.name);
      trackId = t.id;
      affected.push(t.id);
      if (a.duck) {
        const r = viaOp('set_ducking', d, { sequenceId: seq.id, trackId, sourceTrackIds: a.duck.sourceTrackIds, reductionDb: SOUND_DESIGN_LIMITS.speechDuckDb, attackMs: SOUND_DESIGN_LIMITS.duckAttackMs, releaseMs: SOUND_DESIGN_LIMITS.duckReleaseMs }, ctx, null);
        affected.push(...r.affectedIds);
      }
    }
    // the sounds used, into the library deduplicated by content (affected only when new: undo keeps an asset that was there, C2)
    const assetIds: Partial<Record<SoundDesignSfxId, string>> = {};
    const deduplicated: SoundDesignSfxId[] = [];
    for (const sfxId of [...new Set(a.placements.map((p) => p.sfxId))]) {
      const made = bySfx.get(sfxId)!.asset;
      const existing = Object.values(d.assets).find((x) => x.contentHash === made.contentHash);
      const id = existing?.id ?? ctx.newId('ast');
      if (existing) deduplicated.push(sfxId); else { d.assets[id] = { id, ...made }; affected.push(id); }
      assetIds[sfxId] = id;
    }
    // each placement through add_clip (always with our track id) and set_clip_gain
    const clipIds: Record<string, string> = {};
    const newCues: Record<string, SoundDesignCueRecord> = {};
    a.placements.forEach((p, i) => {
      const placed = viaOp('add_clip', d, { sequenceId: seq.id, assetId: assetIds[p.sfxId]!, trackId, start: p.start, withLinkedAudio: false }, ctx, i);
      const clipId = placed.output?.clipId;
      if (typeof clipId !== 'string') throw new OpError('invalid_result', `placement ${i} (${p.key}) placed no clip`, { step: i, key: p.key });
      affected.push(...placed.affectedIds);
      affected.push(...viaOp('set_clip_gain', d, { clipId, gain: p.gain }, ctx, i).affectedIds);
      clipIds[p.key] = clipId;
      newCues[p.key] = { clipId, kind: p.kind, anchorClipId: p.anchorClipId, cueAt: { ...p.cueAt }, start: { ...p.start }, sfxId: p.sfxId };
    });
    // the run, written last: every key ever served (oldest removed-by-hand keys dropped first beyond maxRecordedCues)
    const prev = runOf?.run;
    const cues: Record<string, SoundDesignCueRecord> = { ...(runOf?.params.cues ?? {}), ...newCues };
    let entries = Object.entries(cues);
    while (entries.length > SOUND_DESIGN_LIMITS.maxRecordedCues) {
      const gone = entries.findIndex(([, r]) => !findClip(d, r.clipId));
      entries.splice(gone >= 0 ? gone : 0, 1);
    }
    const keepIds = prev?.createdIds ?? [];
    const created = [...keepIds, ...('create' in a.track ? [trackId] : []), ...Object.values(clipIds)];
    const { createdIds, fingerprints } = runFingerprints(d, created, keepIds, prev?.fingerprints ?? {});
    const before = prev?.ranges ?? {};
    const ranges: Record<string, RunRange> = {};
    for (const cid of createdIds) {
      const f = findClip(d, cid);
      if (!f) continue;
      const r = keepIds.includes(cid) && Object.hasOwn(before, cid) ? before[cid] : undefined;
      if (keepIds.includes(cid)) { if (r) ranges[cid] = { start: { ...r.start }, end: { ...r.end }, ...(r.trackId !== undefined ? { trackId: r.trackId } : {}) }; }
      else ranges[cid] = { start: { ...f.clip.start }, end: { ...clipEnd(f.clip) }, trackId: f.track.id };
    }
    const runId = prev?.id ?? ctx.newId('run');
    d.recipeRuns[runId] = {
      id: runId, recipeId: SOUND_DESIGN_RECIPE_ID,
      params: { version: SOUND_DESIGN_VERSION, sequenceId: seq.id, trackId, cues: Object.fromEntries(entries) },
      createdIds, fingerprints, steps: [...(prev?.steps ?? []), ...a.steps].slice(-50), ranges,
    };
    affected.push(runId);
    const output: ApplySoundSuggestionsOutput = { runId, trackId, clipIds, assetIds, deduplicated };
    const n = a.placements.length;
    return { affectedIds: [...new Set(affected)], summary: `Placed ${n} sound suggestion${n === 1 ? '' : 's'} on the sound-effects track${deduplicated.length ? ` (${deduplicated.length} sound(s) already in the library)` : ''}`.slice(0, 200), output: output as unknown as Record<string, unknown> };
  },
});
