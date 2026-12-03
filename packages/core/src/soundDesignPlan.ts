/**
 * «הצעות סאונד» — the pure planner (wave 8 `sounddesign`). BUILDER W1 owns this file after the pre-pass; the lead fixed the signatures
 * and the contract (soundDesignContract.ts).
 *
 * What it does (plan §3.2–3.3 as corrected by verify C5, C8, C9, C10; ramp cues and moves are cut):
 *  1. collect cues of the chosen sequence's unhidden video/text tracks (SOUND_FOR_TRANSITION, titles that are not credits, not captions
 *     and not drawn; the ending rule; freeze clips; element pictures; reveal from isKnownGrid beat analyses mapped through sourceIn and
 *     speed exactly); key them (cueKey); place by peakAt on the decisive frame `switchFrame(n, beatSwitchFrame(...))` (never ⌊n/2⌋
 *     again), start floored to the frame grid once, clamped ≥ 0;
 *  2. drop keys the run already served (live OR removed by hand: removedByHand, C10);
 *  3. existing-sound (C9): any audio clip whose asset is procedural (any procedural.id), a library or stock `sound`, starting within
 *     minGap — camera audio and music (library music/loop, built-in, fitted, stock music) never count. Clips on the effects track that
 *     the run did not place (template sounds) are NOT ours (C2a): they count here and as track-busy, and are never listed as kept;
 *  4. booth filter, BEFORE the greedy pass so a cue that cannot be offered never takes a slot: bad → first CUE_ALTERNATIVES entry not
 *     bad, else dropped (droppedBad for the owner view); unheard → offered only when input.unheardAllowed, with reason 'unheard';
 *  5. greedy acceptance by CUE_PRIORITY, start, key (`<`), with minGap, window/perWindow, film cap and track-busy (checked in this order;
 *     the first that fails is the skip reason);
 *  6. speech: speechSourceTracks (C5) and 'speech' default off when the sound's span overlaps a transcript phrase of a source track;
 *  7. kept: live run clips whose anchor is gone ('cue-gone') or that differ from their recorded fingerprint ('edited').
 * Determinism: only rational arithmetic and `<` string order; the gain comes from soundLevel with the server's peak (one float, given).
 * Everything here is a fixed editing rule, not listening («כללי עריכה קבועים, לא האזנה לסרט»).
 */
import * as T from '@pulseframe/time';
import type { Asset, Clip, MediaClip, ProjectDocument, Sequence, Track } from './schema.ts';
import {
  CUE_ALTERNATIVES, CUE_PRIORITY, cueKey, isShortTransition, SOUND_DESIGN_LIMITS, SOUND_DESIGN_METHOD, SOUND_FOR_CUE, soundDesignRunOf, soundDesignSound,
  soundForTransition, soundLevel,
  type CueKind, type SoundDesignSfxId, type SoundKept, type SoundPlan, type SoundPlanInput, type SoundRemovedByHand, type SoundSkipWhy, type SoundSuggestion,
} from './soundDesignContract.ts';
import { beatSwitchFrame, switchFrame } from './transitionTiming.ts';
import { isKnownGrid, isBuiltinMusic } from './musicStyles.ts';
import { ELEMENT_IDS } from './elements.ts';
import { isRamped, isReverse, timelineOfSource, sourceEnd, timelineAt } from './speed.ts';
import { clipEnd, sequenceDuration } from './validate.ts';
import { fingerprint } from './entities.ts';

/** True once W1 has built this file (tests, the routes and the proof read it). */
export const SOUND_DESIGN_PLAN_BUILT: boolean = true;

const ELEMENTS = new Set<string>(ELEMENT_IDS);
const own = <V>(o: Readonly<Record<string, V>> | undefined, k: string): V | undefined => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const byStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const floorToFrame = (t: T.RationalTime, rate: T.Rate) => T.frameTime(T.frameIndexAt(t, rate), rate);

function seqOf(doc: ProjectDocument, sequenceId?: string): Sequence {
  const id = sequenceId ?? doc.mainSequenceId;
  const seq = own(doc.sequences, id);
  if (!seq) throw new RangeError(`sequence ${id} not found`);
  return seq;
}
const findInSeq = (seq: Sequence, clipId: string): { track: Track; clip: Clip } | undefined => {
  for (const track of seq.tracks) for (const clip of track.clips) if (clip.id === clipId) return { track, clip };
  return undefined;
};

/** The timeline length of a placed sound: whole frames of its file, as add_clip's default duration gives it. */
export function soundClipDuration(sfxId: SoundDesignSfxId, rate: T.Rate): T.RationalTime {
  return T.frameTime(T.frameCount(soundDesignSound(sfxId).seconds, rate), rate);
}
/** Where a sound of `sfxId` whose peak marks `cueAt` starts: floor((cueAt − peakAt) to the frame grid), clamped ≥ 0 (one rounding). */
export function soundStart(sfxId: SoundDesignSfxId, cueAt: T.RationalTime, rate: T.Rate): T.RationalTime {
  const s = floorToFrame(T.sub(cueAt, soundDesignSound(sfxId).peakAt), rate);
  return T.isNegative(s) ? T.ZERO : s;
}

/** Library music or a loop, built-in, fitted or stock music: never "an existing sound" and never a speech clip (C9, C13 of audiences). */
function isMusicAsset(a: Asset | undefined): boolean {
  const p = a?.provenance;
  if (!p) return false;
  return p.library?.kind === 'music' || p.library?.kind === 'loop' || (p.source as { kind?: string } | undefined)?.kind === 'music' || isBuiltinMusic(a) || !!p.fitted;
}
/** C9: a sound effect already in the film — procedural (any id but built-in music), a library sound or a stock sound. */
function isSoundEffectAsset(a: Asset | undefined): boolean {
  if (!a || a.kind !== 'audio' || isMusicAsset(a)) return false;
  const p = a.provenance;
  return !!p.procedural || p.library?.kind === 'sound' || (p.source as { kind?: string } | undefined)?.kind === 'sound';
}

/**
 * C5: audio tracks of the sequence on which EVERY clip with sound has a transcript (any transcript, not only word-timed) are speech
 * sources; a track with some clips without one is left out and named. A track with no clip with sound, or with no transcribed clip at
 * all (music, sound effects), is neither. Muted tracks are neither (nothing is heard there).
 */
export function speechSourceTracks(doc: ProjectDocument, sequenceId?: string): { sources: string[]; leftOut: { trackId: string; name: string }[] } {
  const seq = seqOf(doc, sequenceId);
  const sources: string[] = [], leftOut: { trackId: string; name: string }[] = [];
  for (const t of seq.tracks) {
    if (t.kind !== 'audio' || t.muted) continue;
    let withSound = 0, transcribed = 0;
    for (const c of t.clips) {
      if (c.type !== 'media') continue;
      const a = own(doc.assets, c.assetId);
      if (!a?.audio) continue;
      withSound++;
      if (own(doc.transcripts, c.assetId)) transcribed++;
    }
    if (!withSound || !transcribed) continue;
    if (transcribed === withSound) sources.push(t.id); else leftOut.push({ trackId: t.id, name: t.name });
  }
  return { sources, leftOut };
}

/** C8: the sequence time of a transition's decisive frame: clip.start + switchFrame(frames, beatSwitchFrame(doc, clip, sequenceId)) frames. */
export function transitionCueAt(doc: ProjectDocument, clip: MediaClip, sequenceId?: string): T.RationalTime {
  const n = clip.transition?.frames ?? 0;
  const k = switchFrame(n, beatSwitchFrame(doc, clip, sequenceId ?? doc.mainSequenceId));
  return T.add(clip.start, T.frameTime(k, doc.settings.frameRate));
}

interface Cue { key: string; kind: CueKind; anchorClipId: string; cueAt: T.RationalTime; sfxId: SoundDesignSfxId }

/** Step 1: every cue of the sequence, in a fixed order (the greedy pass sorts them again). */
function collectCues(doc: ProjectDocument, seq: Sequence): Cue[] {
  const rate = doc.settings.frameRate;
  const cues: Cue[] = [];
  const titles: { clip: Clip }[] = [];
  for (const t of seq.tracks) {
    if (t.kind === 'video' && !t.hidden) {
      for (const c of t.clips) {
        if (c.type !== 'media') continue;
        if (c.transition) {
          const cls = soundForTransition(c.transition.type);
          if (cls === 'move') cues.push({ key: cueKey('transition-move', c.id), kind: 'transition-move', anchorClipId: c.id, cueAt: transitionCueAt(doc, c, seq.id), sfxId: isShortTransition(c.transition.frames, rate) ? 'sfx.whoosh-short' : 'sfx.whoosh' });
          else if (cls === 'flash') cues.push({ key: cueKey('transition-flash', c.id), kind: 'transition-flash', anchorClipId: c.id, cueAt: transitionCueAt(doc, c, seq.id), sfxId: SOUND_FOR_CUE['transition-flash'][0] });
        }
        if (c.freeze) cues.push({ key: cueKey('freeze', c.id), kind: 'freeze', anchorClipId: c.id, cueAt: c.start, sfxId: SOUND_FOR_CUE.freeze[0] });
        const a = own(doc.assets, c.assetId);
        const pid = a?.provenance.procedural?.id;
        const lib = a?.provenance.library?.kind;
        if (a?.kind === 'image' && ((pid !== undefined && ELEMENTS.has(pid)) || lib === 'sticker' || lib === 'icon' || lib === 'illustration'))
          cues.push({ key: cueKey('element', c.id), kind: 'element', anchorClipId: c.id, cueAt: c.start, sfxId: SOUND_FOR_CUE.element[0] });
      }
    } else if (t.kind === 'text' && !t.hidden) {
      for (const c of t.clips) if (c.type === 'text' && c.role !== 'credits') titles.push({ clip: c });
    } else if (t.kind === 'audio' && !t.muted) {
      for (const c of t.clips) {
        if (c.type !== 'media' || isRamped(c) || isReverse(c)) continue;
        const beats = own(doc.analyses, c.assetId)?.beats;
        if (!beats || !isKnownGrid(beats)) continue;
        const end = sourceEnd(c);
        (beats.sections ?? []).forEach((s, i) => {
          if (s.kind !== 'peak' || T.lt(s.start, c.sourceIn) || !T.lt(s.start, end)) return;
          cues.push({ key: cueKey('reveal', c.id, i), kind: 'reveal', anchorClipId: c.id, cueAt: timelineAt(c, s.start), sfxId: SOUND_FOR_CUE.reveal[0] });
        });
      }
    }
  }
  // the ending: the LAST title (by start, then id) whose start is at or after endingFrom of the film or within its last endingLastSeconds
  const duration = sequenceDuration(doc, seq.id);
  const { endingFrom, endingLastSeconds } = SOUND_DESIGN_LIMITS;
  const isLate = (s: T.RationalTime) => {
    // s ≥ duration · num/den ⇔ s.value · den · dur.ts ≥ dur.value · num · s.ts (exact, BigInt)
    const a = BigInt(s.value) * BigInt(endingFrom.den) * BigInt(duration.timescale), b = BigInt(duration.value) * BigInt(endingFrom.num) * BigInt(s.timescale);
    return a >= b || T.lte(T.sub(duration, T.rt(endingLastSeconds, 1)), s);
  };
  titles.sort((x, y) => T.cmp(x.clip.start, y.clip.start) || byStr(x.clip.id, y.clip.id));
  let ending: string | null = null;
  for (const { clip } of titles) if (isLate(clip.start)) ending = clip.id;
  for (const { clip } of titles) {
    const kind: CueKind = clip.id === ending ? 'ending' : 'title';
    cues.push({ key: cueKey(kind, clip.id), kind, anchorClipId: clip.id, cueAt: clip.start, sfxId: SOUND_FOR_CUE[kind][0] });
  }
  // reveal: the full riser when the 1.5 s before the section hold no cue of higher priority, else the short one
  for (const c of cues) {
    if (c.kind !== 'reveal') continue;
    const from = T.sub(c.cueAt, SOUND_DESIGN_LIMITS.minGap);
    const crowded = cues.some((o) => CUE_PRIORITY[o.kind] < CUE_PRIORITY.reveal && T.lte(from, o.cueAt) && T.lt(o.cueAt, c.cueAt));
    c.sfxId = crowded ? SOUND_FOR_CUE.reveal[1]! : SOUND_FOR_CUE.reveal[0];
  }
  return cues;
}

/** Transcript phrases of the speech source tracks on the sequence clock, as [start, end) spans. */
function speechSpans(doc: ProjectDocument, seq: Sequence, sources: readonly string[]): { start: T.RationalTime; end: T.RationalTime }[] {
  const spans: { start: T.RationalTime; end: T.RationalTime }[] = [];
  for (const t of seq.tracks) {
    if (!sources.includes(t.id)) continue;
    for (const c of t.clips) {
      if (c.type !== 'media') continue;
      const tr = own(doc.transcripts, c.assetId);
      if (!tr) continue;
      if (isRamped(c)) { spans.push({ start: c.start, end: clipEnd(c) }); continue; } // a ramp maps only approximately: the whole clip counts
      const sIn = c.sourceIn, sOut = sourceEnd(c);
      for (const seg of tr.segments) {
        const a = T.max(seg.start, sIn), b = T.min(T.add(seg.start, seg.duration), sOut);
        if (!T.lt(a, b)) continue;
        const x = timelineOfSource(c, a), y = timelineOfSource(c, b);
        spans.push(T.lt(x, y) ? { start: x, end: y } : { start: y, end: x });
      }
    }
  }
  return spans;
}
const overlapsSpan = (s: T.RationalTime, e: T.RationalTime, x: T.RationalTime, y: T.RationalTime) => T.lt(s, y) && T.lt(x, e);
const absDiff = (a: T.RationalTime, b: T.RationalTime) => (T.lt(a, b) ? T.sub(b, a) : T.sub(a, b));

/** The plan for one sequence of `doc` (default the main one). Pure: no DOM, no Node; Node and Chromium give deep-equal plans (D9). */
export function planSoundSuggestions(doc: ProjectDocument, input: SoundPlanInput): SoundPlan {
  const seq = seqOf(doc, input.sequenceId);
  const rate = doc.settings.frameRate;
  const L = SOUND_DESIGN_LIMITS;
  const runOf = soundDesignRunOf(doc, seq.id);
  const runTrack = runOf ? seq.tracks.find((t) => t.id === runOf.params.trackId && t.kind === 'audio') : undefined;
  // 2/7. what the run served: live clips (kept when edited or their anchor is gone) and keys whose clip is gone (removed by hand)
  const removedByHand: SoundRemovedByHand[] = [], kept: SoundKept[] = [];
  const served = new Set<string>();
  if (runOf) {
    for (const [key, rec] of Object.entries(runOf.params.cues).sort(([a], [b]) => byStr(a, b))) {
      served.add(key);
      const live = findInSeq(seq, rec.clipId);
      if (!live) { removedByHand.push({ key, kind: rec.kind, anchorClipId: rec.anchorClipId, sfxId: rec.sfxId }); continue; }
      if (!findInSeq(seq, rec.anchorClipId)) kept.push({ clipId: rec.clipId, key, why: 'cue-gone' });
      else {
        const recorded = own(runOf.run.fingerprints, rec.clipId);
        if (recorded !== undefined && recorded !== fingerprint(live.clip)) kept.push({ clipId: rec.clipId, key, why: 'edited' });
      }
    }
  }
  const skipped: { key: string; why: SoundSkipWhy }[] = [];
  // 1, 2. cues not served before
  const cues = collectCues(doc, seq).filter((c) => !served.has(c.key));
  // 3. existing-sound (C9): sound-effect clips on any audio track of the sequence (ours included: a served sound blocks a new one nearby)
  const effectStarts: T.RationalTime[] = [];
  for (const t of seq.tracks) if (t.kind === 'audio') for (const c of t.clips) if (c.type === 'media' && isSoundEffectAsset(own(doc.assets, c.assetId))) effectStarts.push(c.start);
  // 4. booth filter: the sound each cue would get, or none
  const heard = input.heard;
  const state = (id: SoundDesignSfxId): 'ok' | 'bad' | 'unheard' => (heard ? own(heard, id) ?? 'unheard' : 'unheard');
  let droppedBad = 0;
  interface Cand extends Cue { start: T.RationalTime; end: T.RationalTime; unheard: boolean }
  const cands: Cand[] = [];
  for (const c of cues) {
    let sfxId: SoundDesignSfxId | undefined = c.sfxId;
    if (state(sfxId) === 'bad') sfxId = CUE_ALTERNATIVES[c.kind].find((x) => state(x) !== 'bad');
    if (!sfxId) { droppedBad++; continue; }
    const unheard = state(sfxId) !== 'ok';
    if (unheard && !input.unheardAllowed) continue; // guarded: not offered (and not listed: the reason is a booth answer)
    const start = soundStart(sfxId, c.cueAt, rate);
    cands.push({ ...c, sfxId, start, end: T.add(start, soundClipDuration(sfxId, rate)), unheard });
  }
  // 3 (on the chosen sound's start)
  const afterExisting = cands.filter((c) => {
    const hit = effectStarts.some((s) => T.lt(absDiff(s, c.start), L.minGap));
    if (hit) skipped.push({ key: c.key, why: 'existing-sound' });
    return !hit;
  });
  // 5. greedy acceptance
  afterExisting.sort((a, b) => CUE_PRIORITY[a.kind] - CUE_PRIORITY[b.kind] || T.cmp(a.start, b.start) || byStr(a.key, b.key));
  const duration = sequenceDuration(doc, seq.id);
  const perFilm = Number((BigInt(duration.value) + BigInt(L.filmSecondsPerSound * duration.timescale) - 1n) / BigInt(L.filmSecondsPerSound * duration.timescale));
  const cap = Math.min(L.filmMax, Math.max(0, perFilm));
  const busy = (runTrack?.clips ?? []).map((c) => ({ start: c.start, end: clipEnd(c) }));
  const taken: Cand[] = [];
  for (const c of afterExisting) {
    let why: SoundSkipWhy | null = null;
    if (taken.length >= cap) why = 'film-cap';
    else if (taken.some((t) => T.lt(absDiff(t.start, c.start), L.minGap))) why = 'gap';
    else {
      const starts = [...taken.map((t) => t.start), c.start].sort(T.cmp);
      for (let i = 0; i + L.perWindow < starts.length && !why; i++) if (T.lt(T.sub(starts[i + L.perWindow]!, starts[i]!), L.window)) why = 'window';
      if (!why && (taken.some((t) => overlapsSpan(c.start, c.end, t.start, t.end)) || busy.some((b) => overlapsSpan(c.start, c.end, b.start, b.end)))) why = 'track-busy';
    }
    if (why) skipped.push({ key: c.key, why }); else taken.push(c);
  }
  // 6. speech
  const speech = speechSourceTracks(doc, seq.id);
  const spans = speechSpans(doc, seq, speech.sources);
  const suggestions: SoundSuggestion[] = taken
    .sort((a, b) => T.cmp(a.start, b.start) || byStr(a.key, b.key))
    .map((c) => {
      const underSpeech = spans.some((s) => overlapsSpan(c.start, c.end, s.start, s.end));
      const peak = input.peaks ? own(input.peaks, c.sfxId) : undefined;
      const reasons: SoundSuggestion['reasons'] = [];
      if (underSpeech) reasons.push('speech');
      if (c.unheard) reasons.push('unheard');
      const alternatives = CUE_ALTERNATIVES[c.kind].filter((x) => x !== c.sfxId && (!input.ownerView || state(x) !== 'bad'));
      return { key: c.key, kind: c.kind, anchorClipId: c.anchorClipId, cueAt: c.cueAt, sfxId: c.sfxId, start: c.start, gainDb: peak === undefined ? null : soundLevel(c.sfxId, peak).gainDb, default: underSpeech ? 'off' : 'on', reasons, alternatives };
    });
  skipped.sort((a, b) => byStr(a.key, b.key));
  return {
    sequenceId: seq.id,
    suggestions,
    removedByHand,
    kept,
    skipped,
    speechSources: speech.sources,
    speechLeftOut: speech.leftOut,
    trackId: runTrack?.id ?? null,
    runId: runOf?.run.id ?? null,
    limiterMissing: !doc.settings.limiter,
    ...(input.ownerView ? { droppedBad } : {}),
    method: SOUND_DESIGN_METHOD,
  };
}
