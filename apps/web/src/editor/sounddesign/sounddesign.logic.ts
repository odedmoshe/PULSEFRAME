/**
 * Pure logic of the «הצעות סאונד» card (wave 8 sounddesign, builder W3): the rows in time order, the ticks and what a row may do in each
 * mode, the apply body (with the optional `again` flag), the ghost of listening in place, the per-viewer «לא כאן» list and the counts.
 * No DOM and no network: sounddesign.logic.test.ts runs it in Node.
 */
import * as T from '@pulseframe/time';
import {
  ApplySoundSuggestionsArgsSchema, CUE_ALTERNATIVES, SOUND_DESIGN_LIMITS, SOUND_DESIGN_OP, SOUND_DESIGN_TRACK_NAME, TRANSITIONS, applyTransaction, findClip,
  isSoundDesignSfx, soundDesignSound, soundLevel,
  type OpCall, type ProjectDocument, type SoundDesignApplyBody, type SoundDesignLevelStep, type SoundDesignSfxId, type SoundDesignSoundRow,
  type SoundPlan, type SoundSuggestion,
} from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';

/**
 * The apply body plus the optional flag the lead's decision of 2026-12-02 gives «הציעו שוב»: `again: true` asks the server to plan with
 * the keys the owner removed by hand allowed again. The core contract (SoundDesignApplyBodySchema, strict) and the api client do not
 * carry it yet; W2 owns the server side. This is the one typed addition the card builds against (see the report).
 */
export type ApplyBodyWithAgain = SoundDesignApplyBody & { again?: true };

export type Mode = 'open' | 'guarded';

// ------------------------------------------------------------------------------------------------------------------ time
const fpsOf = (rate: T.Rate): number => Math.max(1, Math.round(rate.num / rate.den));
/** m:ss.ff of a sequence time (frame index floored once; ff in frames). */
export function timecodeOf(at: T.RationalTime, rate: T.Rate): string {
  const n = Math.max(0, T.frameIndexAt(at, rate)), fps = fpsOf(rate);
  const s = Math.floor(n / fps), f = n % fps;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(f).padStart(2, '0')}`;
}
/** The frame a click on a row seeks to. */
export const frameOf = (at: T.RationalTime, rate: T.Rate): number => Math.max(0, T.frameIndexAt(at, rate));
/** Where a sound of `sfxId` whose peak marks `cueAt` starts: floor to the frame grid, clamped at 0 (the planner's rule, one rounding). */
export function startFor(sfxId: SoundDesignSfxId, cueAt: T.RationalTime, rate: T.Rate): T.RationalTime {
  const s = T.frameTime(T.frameIndexAt(T.sub(cueAt, soundDesignSound(sfxId).peakAt), rate), rate);
  return T.isNegative(s) ? T.ZERO : s;
}
/** Listening in place plays from cueAt − 2 s (not before 0) for 4 s. */
export function listenFrom(cueAt: T.RationalTime, rate: T.Rate): number {
  const from = T.sub(cueAt, SOUND_DESIGN_LIMITS.listenBefore);
  return T.isNegative(from) ? 0 : frameOf(from, rate);
}
export const LISTEN_MS = Math.round(T.toSeconds(SOUND_DESIGN_LIMITS.listenFor) * 1000);

// ------------------------------------------------------------------------------------------------------------------ rows
export interface Row {
  s: SoundSuggestion;
  /** the sound now chosen (the suggested one unless replaced) */
  sfxId: SoundDesignSfxId;
  step: SoundDesignLevelStep;
  ticked: boolean;
  /** the sound is not marked good on this machine (open mode: tickable and marked «לא הושמע»; guarded: not tickable) */
  unheard: boolean;
  /** tickable: guarded mode never ticks an unheard row */
  tickable: boolean;
  underSpeech: boolean;
}
export interface Choices { ticked: Record<string, boolean>; replace: Record<string, SoundDesignSfxId>; level: Record<string, SoundDesignLevelStep> }
export const emptyChoices = (): Choices => ({ ticked: {}, replace: {}, level: {} });

const byTime = (a: SoundSuggestion, b: SoundSuggestion): number => T.cmp(a.cueAt, b.cueAt) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** A sound is "heard" for the owner when the sounds route says `ok`; a credential without the field is treated as unknown (not unheard). */
export function isUnheard(sfxId: SoundDesignSfxId, sounds: readonly SoundDesignSoundRow[], reasons: readonly string[]): boolean {
  const row = sounds.find((x) => x.sfxId === sfxId);
  return row?.heard !== undefined ? row.heard !== 'ok' : reasons.includes('unheard');
}

/** The rows in time order, with the viewer's choices applied and the «לא כאן» keys left out. */
export function buildRows(plan: SoundPlan, sounds: readonly SoundDesignSoundRow[], mode: Mode, choices: Choices, hidden: ReadonlySet<string>): Row[] {
  return plan.suggestions.filter((s) => !hidden.has(s.key)).slice().sort(byTime).map((s) => {
    const sfxId = choices.replace[s.key] ?? s.sfxId;
    const unheard = isUnheard(sfxId, sounds, s.reasons);
    const tickable = mode === 'open' || !unheard;
    const underSpeech = s.reasons.includes('speech');
    const ticked = tickable && (choices.ticked[s.key] ?? s.default === 'on');
    return { s, sfxId, step: choices.level[s.key] ?? 0, ticked, unheard, tickable, underSpeech };
  });
}
export const tickedCount = (rows: readonly Row[]): number => rows.filter((r) => r.ticked).length;

/** What «החליפו» lists for a row: the suggestion's alternatives (never library sounds, C4) plus the suggested sound itself, in the cue kind's order. */
export function replaceChoices(s: SoundSuggestion): SoundDesignSfxId[] {
  const all = new Set<SoundDesignSfxId>([s.sfxId, ...s.alternatives]);
  return CUE_ALTERNATIVES[s.kind].filter((id) => all.has(id));
}
/** A sound is answerable in a row only when it is not ok: ▶ with «טוב»/«לא טוב» in the row, so choosing it never ends in 409 sound_not_heard (C4). */
export const needsAnswer = (sfxId: SoundDesignSfxId, sounds: readonly SoundDesignSoundRow[]): boolean => sounds.find((x) => x.sfxId === sfxId)?.heard === 'unheard';
export const isBad = (sfxId: SoundDesignSfxId, sounds: readonly SoundDesignSoundRow[]): boolean => sounds.find((x) => x.sfxId === sfxId)?.heard === 'bad';

// ------------------------------------------------------------------------------------------------------------------ the body
/** The apply body: ticked keys, the replacements that differ from the suggestion, and the −6 dB steps. */
export function applyBody(plan: SoundPlan, revision: number, rows: readonly Row[], sequenceId: string | undefined): SoundDesignApplyBody {
  const ticked = rows.filter((r) => r.ticked);
  const replace: Record<string, SoundDesignSfxId> = {}, levelStep: Record<string, -6> = {};
  for (const r of ticked) { if (r.sfxId !== r.s.sfxId) replace[r.s.key] = r.sfxId; if (r.step === -6) levelStep[r.s.key] = -6; }
  return {
    expectedRevision: revision, ...(sequenceId ? { sequenceId } : {}), keys: ticked.map((r) => r.s.key),
    ...(Object.keys(replace).length ? { replace } : {}), ...(Object.keys(levelStep).length ? { levelStep } : {}),
  };
}
/** «הציעו שוב» for one removed key: the same apply, `again: true`, that key alone. */
export const againBody = (revision: number, key: string, sequenceId: string | undefined): ApplyBodyWithAgain => ({ expectedRevision: revision, ...(sequenceId ? { sequenceId } : {}), keys: [key], again: true });

// ------------------------------------------------------------------------------------------------------------------ the ghost
const GHOST_ACTOR = 'user:local';
export type GhostApply = (doc: ProjectDocument, ops: OpCall[]) => ProjectDocument;
/** The real path: the document with the internal op applied (never committed, never stored). */
export const applyGhost: GhostApply = (doc, ops) => applyTransaction(doc, ops, { idSeed: 'sdghost', actor: GHOST_ACTOR, allowInternal: true }).doc;

/** The asset record the ghost needs for one sound, from the sounds route's row (the server's own measured hash); null when the server could not make it. */
export function ghostAsset(row: SoundDesignSoundRow): Omit<import('@pulseframe/core').Asset, 'id'> | null {
  if (!row.contentSha256 || !/^sha256:[0-9a-f]{64}$/.test(row.contentSha256)) return null;
  return {
    kind: 'audio', name: `${row.name.en}.wav`, contentHash: row.contentSha256, byteSize: 0, container: 'wav', mimeType: 'audio/wav', duration: row.seconds,
    audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' },
    provenance: { origin: 'generated', importedAt: new Date(0).toISOString(), importedBy: GHOST_ACTOR, procedural: { id: row.sfxId, version: 1, generator: 'listening in place' } },
  } as never;
}

export type GhostBuilt = { ok: true; doc: ProjectDocument } | { ok: false; why: 'noSound' | 'apply'; detail?: string };
/** The document with ONE row's sound placed, for listening in place. */
export function buildGhost(doc: ProjectDocument, plan: SoundPlan, row: Row, sounds: readonly SoundDesignSoundRow[], lang: Lang, apply: GhostApply = applyGhost): GhostBuilt {
  const srow = sounds.find((x) => x.sfxId === row.sfxId);
  const asset = srow ? ghostAsset(srow) : null;
  if (!srow || !asset) return { ok: false, why: 'noSound' };
  const rate = doc.settings.frameRate;
  const args = {
    sequenceId: plan.sequenceId,
    ...(plan.runId ? { runId: plan.runId } : {}),
    assets: [{ sfxId: row.sfxId, asset, peakDbfs: srow.peakDbfs }],
    track: plan.trackId ? { trackId: plan.trackId } : { create: true as const, name: SOUND_DESIGN_TRACK_NAME[lang] },
    duck: null,
    placements: [{
      key: row.s.key, kind: row.s.kind, anchorClipId: row.s.anchorClipId, cueAt: row.s.cueAt, sfxId: row.sfxId,
      start: row.sfxId === row.s.sfxId ? row.s.start : startFor(row.sfxId, row.s.cueAt, rate), gain: soundLevel(row.sfxId, srow.peakDbfs, row.step).gain,
    }],
    steps: [],
  };
  if (!ApplySoundSuggestionsArgsSchema.safeParse(args).success) return { ok: false, why: 'apply', detail: 'arguments' };
  try { return { ok: true, doc: apply(doc, [{ op: SOUND_DESIGN_OP, args }]) }; } catch (e) { return { ok: false, why: 'apply', detail: e instanceof Error ? e.message : String(e) }; }
}

// ------------------------------------------------------------------------------------------------------------------ words of a row
/** The transition's name for «מעבר {name}», from the anchor clip's own transition; '' when it has none (the row then says only «מעבר»). */
export function transitionNameOf(doc: ProjectDocument | null, anchorClipId: string, lang: Lang): string {
  const found = doc ? findClip(doc, anchorClipId) : undefined;
  const type = found?.clip.type === 'media' ? found.clip.transition?.type : undefined;
  return (type && TRANSITIONS.find((x) => x.id === type)?.name[lang]) || '';
}
export const soundName = (sfxId: SoundDesignSfxId, sounds: readonly SoundDesignSoundRow[], lang: Lang): string => sounds.find((x) => x.sfxId === sfxId)?.name[lang] ?? sfxId.replace(/^sfx\./, '');

// ------------------------------------------------------------------------------------------------------------------ «לא כאן» (per viewer)
export const notHereKey = (projectId: string, sequenceId: string): string => `pf.sounddesign.nothere.${projectId}.${sequenceId}`;
export function readNotHere(projectId: string, sequenceId: string): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(notHereKey(projectId, sequenceId)) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 400) : []);
  } catch { return new Set(); }
}
export function writeNotHere(projectId: string, sequenceId: string, keys: ReadonlySet<string>): void {
  try { localStorage.setItem(notHereKey(projectId, sequenceId), JSON.stringify([...keys].slice(0, 400))); } catch { /* private window or blocked storage: lasts for this visit only */ }
}

// ------------------------------------------------------------------------------------------------------------------ small facts
export const isKnownSfx = isSoundDesignSfx;
/** Sounds of the ten in the strip's order, those not ok first only when the strip is shown (it shows while any is not ok). */
export const stripVisible = (sounds: readonly SoundDesignSoundRow[]): boolean => sounds.some((x) => x.heard !== 'ok');
/** The «אין מגביל» line, the no-transcript line and the like read the plan only. */
export const noTranscriptLine = (plan: SoundPlan): boolean => plan.suggestions.length > 0 && plan.speechSources.length === 0 && plan.speechLeftOut.length === 0;
