/**
 * «הצעות סאונד» — the server runtime (wave 8 `sounddesign`, builder W2). The contract (contract.ts) and the checks (routes.ts) are
 * lead-owned and frozen; routes.ts calls this runtime only after scope, project, propose-mode and guarded-mode checks.
 *
 *  - sounds(): the ten rendered through sfx.ts renderSfx on the preview lane (sounds.ts, cached per process): sample peak (stereo
 *    48 kHz s16, max over both channels) and contentSha256; for ctx.ownerView the booth item's recipe and heard = heardOf(item, answer,
 *    contentHash) from readOwnerReview(dataDir) and boothRegistry(). An ffmpeg failure fills `unavailable` from sfx.ts's own refusal.
 *  - plan(): planSoundSuggestions on the reader document (store.getProject) with peaks, the heard map (ownerView only), unheardAllowed.
 *  - apply(): revision check (409 stale_revision) → re-plan on the document as it is (heard always: only a credential that acts as the
 *    owner reaches apply) → keys / replace / levelStep checked against the plan (SOUND_DESIGN_API refusals) → bad never placed (409
 *    sound_marked_bad), unheard placed only in open mode (guarded: 409 sound_not_heard) → makeSfx each sound (lane 'add', storage
 *    ceiling) and its contentHash CHECKED equal to the one measured (else 500, nothing committed) → ONE gov.commitAs of
 *    apply_sound_suggestions with allowInternal, as the caller (templates.ts applyTemplateFor pattern), the run's track or { create } →
 *    open mode with unheard placed: openWarning('sound_unheard') in the answer and ONE succeeded job row SOUND_DESIGN_RECORD_JOB_TYPE
 *    whose input holds openWarnings (GET /api/v1/open-warnings lists it).
 *  - «הציעו שוב» (body.again, decisions 2026-12-02): keys the run served whose clip was removed by hand are planned again on a copy of
 *    the document whose run record forgets just those keys, and the op is told (args.again) to place them although they were served.
 */
import {
  CUE_ALTERNATIVES, planSoundSuggestions, SOUND_DESIGN_METHOD, SOUND_DESIGN_OP, SOUND_DESIGN_RECIPE_ID, SOUND_DESIGN_TRACK_NAME,
  SoundDesignNotBuilt, soundDesignRunOf, soundDesignSound, soundLevel, soundStart,
  type ApplySoundSuggestionsArgs, type ApplySoundSuggestionsOutput, type BoothItem, type ProjectDocument, type SoundDesignApplyAnswer, type SoundDesignApplyBody,
  type SoundDesignPlanView, type SoundDesignSfxId, type SoundDesignSoundRow, type SoundDesignSoundsView, type SoundPlan, type SoundPlanInput,
} from '@pulseframe/core';
import { SOUND_DESIGN_EN } from '../../../../packages/i18n/src/soundDesign.ts';
import { openWarning, type OpenWarning } from '../autonomy-mode.ts';
import { BOOTH_BUILT } from '../booth/contract.ts';
import { boothRegistry } from '../booth/registry.ts';
import { readOwnerReview } from '../booth/store.ts';
import type { Principal } from '../governance.ts';
import { makeSfx, type Synth } from '../sfx.ts';
import { ApiError } from '../store.ts';
import { heardOf, notBuiltSoundDesignRuntime, SOUND_DESIGN_RECORD_JOB_TYPE, soundDesignError, type SoundDesignCallCtx, type SoundDesignDeps, type SoundDesignRuntime } from './contract.ts';
import { createSoundMeasurer, type MeasuredSound } from './sounds.ts';

/** True once W2 has built this runtime (the proof reads it). */
export const SOUND_DESIGN_RUNTIME_BUILT: boolean = true;

type Heard = 'ok' | 'bad' | 'unheard';
/**
 * Optional seams. EVERY field is a TEST stand-in, never set by index.ts: `planner` replaces core planSoundSuggestions while W1's planner
 * is not built (a LABELLED stand-in in soundDesignRuntime.test.ts); `synth` replaces the ffmpeg queue (a runner that fails to start, to
 * prove `unavailable`); `booth` replaces boothRegistry().
 */
export interface SoundDesignRuntimeTestSeams {
  planner?: (doc: ProjectDocument, input: SoundPlanInput) => SoundPlan;
  synth?: Synth;
  booth?: () => Promise<BoothItem[]>;
}

const NOTE = `${SOUND_DESIGN_EN['sounddesign.method']} (${SOUND_DESIGN_METHOD}): a fixed table of editing rules, not listening to the film. Nothing was changed; apply chosen keys to place them as one undoable step.`;
const NOTE_READER = `${NOTE} The owner's own choices of sounds apply when the suggestions are applied, so what is placed may differ from this list.`;
/** a guarded-mode reader: the cue list as numbers and ids, nothing offered (W1: offering depends on the owner's own choices) */
const NOTE_GUARDED_READER = `${NOTE} In guarded mode sound suggestions are offered and applied in the owner's own editor only, so this credential is offered none; the cues are listed as numbers and ids (note: guarded_reader).`;

export function createSoundDesignRuntime(deps: SoundDesignDeps, seams: SoundDesignRuntimeTestSeams = {}): SoundDesignRuntime {
  if (!SOUND_DESIGN_RUNTIME_BUILT) return notBuiltSoundDesignRuntime;
  const { store, gov, dataDir } = deps;
  const measurer = createSoundMeasurer(() => store.tmpDir, seams.synth);
  const booth = seams.booth ?? boothRegistry;
  const planner = seams.planner ?? planSoundSuggestions;

  /** The ten measured here, plus (when asked) the booth's view of each. */
  async function measureAll(withBooth: boolean) {
    const measures = await measurer.all();
    let items: Map<string, BoothItem> | null = null;
    let answers: Map<string, ReturnType<typeof readOwnerReview>['answers'][number]> | null = null;
    if (withBooth) {
      try { items = new Map((await booth()).map((i) => [i.id, i])); } catch { items = new Map(); } // no registry → every sound unheard, never ok
      answers = new Map(readOwnerReview(dataDir).answers.map((a) => [a.id, a]));
    }
    const heard: Partial<Record<SoundDesignSfxId, Heard>> = {};
    const peaks: Partial<Record<SoundDesignSfxId, number | null>> = {};
    const measured: Partial<Record<SoundDesignSfxId, MeasuredSound>> = {};
    const rows: SoundDesignSoundRow[] = [];
    let unavailable: SoundDesignSoundsView['unavailable'] = null;
    for (const m of measures) {
      const s = soundDesignSound(m.sfxId);
      const boothItemId = `sfx:${m.sfxId}`;
      const item = items?.get(boothItemId);
      const sha = m.ok ? m.sound.contentSha256 : null;
      if (m.ok) { peaks[m.sfxId] = m.sound.peakDbfs; measured[m.sfxId] = m.sound; } else unavailable ??= m.error;
      if (withBooth) heard[m.sfxId] = heardOf(item, answers!.get(boothItemId) ?? null, sha);
      rows.push({
        sfxId: m.sfxId, name: m.def ? { ...m.def.name } : { he: m.sfxId, en: m.sfxId }, seconds: { ...s.seconds },
        peakDbfs: m.ok ? m.sound.peakDbfs : null, contentSha256: sha, boothItemId,
        ...(withBooth && item ? { recipe: item.recipe } : {}),
        ...(withBooth ? { heard: heard[m.sfxId]! } : {}),
      });
    }
    return { rows, unavailable, heard, peaks, measured };
  }

  const runPlanner = (doc: ProjectDocument, input: SoundPlanInput): SoundPlan => {
    try { return planner(doc, input); } catch (e) {
      if (e instanceof SoundDesignNotBuilt) throw soundDesignError('notBuilt');
      throw e;
    }
  };
  const sequenceOf = (doc: ProjectDocument, sequenceId: string | undefined): string => {
    const id = sequenceId ?? doc.mainSequenceId;
    if (!Object.hasOwn(doc.sequences, id)) throw new ApiError(404, 'sequence_not_found', `sequence ${id} not found in this project`, { sequenceId: id }, 'Leave sequenceId out for the main sequence, or call get_summary for the sequences.');
    return id;
  };
  const nameOf = (id: SoundDesignSfxId, measured: Partial<Record<SoundDesignSfxId, MeasuredSound>>) => measured[id]?.def.name.en ?? id;

  return {
    async sounds(_p: Principal, ctx: SoundDesignCallCtx): Promise<SoundDesignSoundsView> {
      const m = await measureAll(ctx.ownerView);
      return { sounds: m.rows, unavailable: m.unavailable, boothBuilt: BOOTH_BUILT };
    },

    async plan(_p: Principal, projectId: string, sequenceId: string | undefined, ctx: SoundDesignCallCtx): Promise<SoundDesignPlanView> {
      const { doc, revision } = store.getProject(projectId);
      const seq = sequenceOf(doc, sequenceId);
      const m = await measureAll(ctx.ownerView);
      const planned = runPlanner(doc, { sequenceId: seq, ...(ctx.ownerView ? { heard: m.heard } : {}), peaks: m.peaks, unheardAllowed: ctx.unheardAllowed, ownerView: ctx.ownerView });
      // a reader that does not act as the owner is planned without the booth (every sound "unheard" to the planner): it is not told the
      // booth state either way, so the word is taken off its rows instead of claiming sounds the owner may have heard are unheard
      const plan = ctx.ownerView ? planned : { ...planned, suggestions: planned.suggestions.map((x) => ({ ...x, reasons: x.reasons.filter((r) => r !== 'unheard') })) };
      return { revision, mode: ctx.mode, plan, note: ctx.ownerView ? NOTE : ctx.unheardAllowed ? NOTE_READER : NOTE_GUARDED_READER };
    },

    async apply(p: Principal, projectId: string, body: SoundDesignApplyBody, ctx: SoundDesignCallCtx): Promise<SoundDesignApplyAnswer> {
      const { doc, revision } = store.getProject(projectId);
      // behind only by background commits (an automatic analysis, a finished import) goes ahead as Store.commit accepts it (ADR-0043
      // amendment); the commit below is checked against expectedRevision by the store itself
      if (!store.strictMayProceed(projectId, body.expectedRevision)) throw soundDesignError('staleRevision', { expectedRevision: body.expectedRevision, revision }, body.expectedRevision, revision);
      const seq = sequenceOf(doc, body.sequenceId);
      const keys = [...new Set(body.keys)];
      if (!keys.length) throw soundDesignError('nothingChosen');
      for (const k of [...Object.keys(body.replace ?? {}), ...Object.keys(body.levelStep ?? {})]) if (!keys.includes(k)) throw soundDesignError('unknownSuggestion', { key: k, where: 'replace/levelStep names a key that is not chosen' }, k);
      // Only a credential that acts as the owner reaches here (routes.ts S1), so the booth is read whatever the view.
      const m = await measureAll(true);
      // «הציעו שוב»: the chosen keys that the run served and whose clip is gone, forgotten in a COPY of the run record before planning
      const run = soundDesignRunOf(doc, seq);
      let planDoc = doc;
      const again: string[] = [];
      if (body.again && run) {
        const live = (clipId: string) => Object.values(doc.sequences).some((s) => s.tracks.some((t) => t.clips.some((c) => c.id === clipId)));
        for (const k of keys) { const rec = run.params.cues[k]; if (rec && !live(rec.clipId)) again.push(k); }
        if (again.length) {
          const cues = Object.fromEntries(Object.entries(run.params.cues).filter(([k]) => !again.includes(k)));
          planDoc = { ...doc, recipeRuns: { ...(doc.recipeRuns ?? {}), [run.run.id]: { ...run.run, params: { ...run.params, cues } } } };
        }
      }
      // every sound is planned (unheardAllowed true) so that a guarded unheard choice is refused by name below instead of "unknown"
      const plan = runPlanner(planDoc, { sequenceId: seq, heard: m.heard, peaks: m.peaks, unheardAllowed: true, ownerView: true });
      const byKey = new Map(plan.suggestions.map((s) => [s.key, s]));
      const rate = doc.settings.frameRate;
      const chosen = keys.map((key) => {
        const s = byKey.get(key);
        if (!s) throw soundDesignError('unknownSuggestion', { key }, key);
        const sfxId = body.replace?.[key] ?? s.sfxId;
        if (sfxId !== s.sfxId && !CUE_ALTERNATIVES[s.kind].includes(sfxId)) throw soundDesignError('notAlternative', { key, sfxId }, key, sfxId);
        if (m.heard[sfxId] === 'bad') throw soundDesignError('markedBad', { key, sfxId }, nameOf(sfxId, m.measured));
        if (m.heard[sfxId] !== 'ok' && !ctx.unheardAllowed) throw soundDesignError('notHeard', { key, sfxId }, nameOf(sfxId, m.measured));
        // a replacement peaks at its own moment: the planner's own soundStart (floor((cueAt − peakAt) to the frame grid), clamped ≥ 0)
        const start = sfxId === s.sfxId ? s.start : soundStart(sfxId, s.cueAt, rate);
        const step = body.levelStep?.[key] ?? 0;
        const peak = m.measured[sfxId]?.peakDbfs ?? null;
        return { s, sfxId, start, gain: soundLevel(sfxId, peak, step).gain, heard: m.heard[sfxId] === 'ok' };
      });
      // the sounds, made now and stored (content-addressed): the bytes stored must be the bytes measured and judged
      const used = [...new Set(chosen.map((c) => c.sfxId))];
      const assets: ApplySoundSuggestionsArgs['assets'] = [];
      for (const id of used) {
        const want = m.measured[id];
        const asset = await makeSfx(store, id, p.actor, seams.synth);
        if (!want || asset.contentHash !== want.contentSha256) throw new ApiError(500, 'sound_bytes_changed', `the sound "${nameOf(id, m.measured)}" made for the project is not the one measured (${want?.contentSha256 ?? 'not measured'} vs ${asset.contentHash})`, { sfxId: id, measured: want?.contentSha256 ?? null, made: asset.contentHash }, 'Nothing was changed. Ask for the suggestions again; if it repeats, the ffmpeg on this machine changed while the server ran: restart the server.');
        assets.push({ sfxId: id, asset, peakDbfs: want.peakDbfs });
      }
      // making the sounds took time: the right to act is checked again before anything is written (as templates do)
      gov.assertMayAct(p, projectId, 'edit');
      gov.assertUnrestricted(p, 'apply sound suggestions (they add a track, library sounds and a run record)');
      const args: ApplySoundSuggestionsArgs = {
        sequenceId: seq,
        ...(plan.runId ? { runId: plan.runId } : {}),
        assets,
        track: plan.trackId ? { trackId: plan.trackId } : { create: true, name: SOUND_DESIGN_TRACK_NAME.he },
        duck: !plan.trackId && plan.speechSources.length ? { sourceTrackIds: plan.speechSources.slice(0, 32) } : null,
        placements: chosen.map((c) => ({ key: c.s.key, kind: c.s.kind, anchorClipId: c.s.anchorClipId, cueAt: { ...c.s.cueAt }, sfxId: c.sfxId, start: { ...c.start }, gain: c.gain })),
        steps: [`${SOUND_DESIGN_RECIPE_ID} ${SOUND_DESIGN_METHOD}: ${chosen.length} sound${chosen.length === 1 ? '' : 's'}`],
        ...(again.length ? { again: again.filter((k) => keys.includes(k)) } : {}),
      };
      const r = gov.commitAs(p, {
        projectId, expectedRevision: body.expectedRevision, allowInternal: true,
        label: `Sound suggestions: ${chosen.length} sound${chosen.length === 1 ? '' : 's'}`,
        ops: [{ op: SOUND_DESIGN_OP, args }],
      }) as { revision: number; transactionId: string | null; results?: { output?: Record<string, unknown> }[] };
      const out = (r.results?.[0]?.output ?? {}) as Partial<ApplySoundSuggestionsOutput>;
      const placed = chosen.map((c) => ({ key: c.s.key, clipId: out.clipIds?.[c.s.key] ?? '', sfxId: c.sfxId, gain: c.gain, heard: c.heard }));
      const unheard = placed.filter((x) => !x.heard);
      const openWarnings: OpenWarning[] = [];
      if (unheard.length && ctx.unheardAllowed) {
        const sounds = [...new Set(unheard.map((x) => x.sfxId))].map((id) => nameOf(id, m.measured)).join(', ');
        openWarnings.push(openWarning('sound_unheard', { count: unheard.length, sounds }));
        // ONE succeeded job row, never queued or run: store.openWarningLog reads its input (GET /api/v1/open-warnings)
        const job = store.createJob(projectId, SOUND_DESIGN_RECORD_JOB_TYPE, p.actor, { openWarnings, transactionId: r.transactionId, revision: r.revision, keys: unheard.map((x) => x.key) });
        store.updateJob(job.id, { status: 'succeeded', output: { revision: r.revision, placed: placed.length, unheard: unheard.length } });
      }
      return { revision: r.revision, transactionId: r.transactionId ?? '', runId: out.runId ?? '', trackId: out.trackId ?? '', placed, openWarnings };
    },
  };
}
