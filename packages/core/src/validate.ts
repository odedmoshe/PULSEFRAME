import { GEN_TASK_KIND } from './generateContract.ts';
import * as T from '@pulseframe/time';
import { animatableParams, findEffect, isTimeEffect, modulatableParams, NOT_ANIMATABLE, paramRange, transitionDef } from './effects.ts';
import { sourceEnd, speedValue } from './speed.ts';
import { findAudioEffect } from './audioEffects.ts';
import { ANIMATABLE, CaptureSchema, LifeEventSchema, MAX_LIFE_EVENTS, MAX_PEOPLE, MAX_SEQUENCES, PersonSchema, TransformSchema, type Clip, type ProjectDocument, type Track } from './schema.ts';
import { personNameKey } from './people.ts';
import { drawnIssues } from './drawn.ts';
import { lifeIssues } from './fields.ts';
import { MAX_MOTION_TRACKS, MAX_PROJECT_TRACK_SAMPLES, TRACK_STATES } from './tracking.ts';
import { momentsProblem } from './momentsContract.ts';
import { type Keyframe } from './keyframe.ts';
import { turnsBack } from './curves.ts';
import { FORMAT_KEY_PROPS, type FormatKeyframes } from './subjectContract.ts';
import { gradeCurvesListIssues } from './gradeCurves.ts';

/**
 * Keyframe curves (ADR-0019). Both rules can fire only on documents that use the new fields (`bezier`, the new easings).
 * - 'keyframe_curve': `bezier` is present exactly when easing is 'bezier'.
 * - 'keyframe_curve_flash': no curve that turns back on a light channel: opacity (an adjustment's too) and every effect
 *   parameter that may not follow the beat (keyframeChannels.ts isLightChannel; effects.ts modulatableParams).
 */
const curveMismatch = (k: Keyframe) => (k.easing === 'bezier') !== (k.bezier !== undefined);
/** The format-keys rules of one override (wave 8 subject; subjectContract.ts): picture clips only, then the master keys' rules per property. */
function formatKeyIssues(doc: ProjectDocument, variantId: string, clipId: string, kf: FormatKeyframes, rate: T.Rate): Issue[] {
  const out: Issue[] = [];
  const at = `variant ${variantId} clip ${clipId}`;
  let host: { clip: Clip; track: Track } | undefined;
  for (const seq of Object.values(doc.sequences)) for (const track of seq.tracks) for (const clip of track.clips) if (clip.id === clipId) host = { clip, track };
  if (host && (host.clip.type !== 'media' || host.track.kind !== 'video')) out.push({ code: 'format_keys_target', message: `${at}: format position keys belong to pictures on picture tracks only`, ids: [variantId, clipId] });
  for (const prop of FORMAT_KEY_PROPS) {
    const keys = kf[prop];
    if (!keys) continue;
    if (keys.length === 0) out.push({ code: 'empty_keyframes', message: `${at} has an empty ${prop} format key list`, ids: [variantId, clipId] });
    keys.forEach((k, i) => {
      if (i > 0 && !T.lt(keys[i - 1]!.time, k.time)) out.push({ code: 'unsorted_keyframes', message: `${at} ${prop} format keys are not strictly increasing in time`, ids: [variantId, clipId] });
      if (!T.isFrameAligned(k.time, rate)) out.push({ code: 'not_frame_aligned', message: `${at} ${prop} format key is not on a frame boundary`, ids: [variantId, clipId] });
      if (!TransformSchema.shape[prop].safeParse(k.value).success) out.push({ code: 'keyframe_out_of_range', message: `${at} ${prop} format key value ${k.value} is out of range`, ids: [variantId, clipId] });
      if (curveMismatch(k)) out.push({ code: 'keyframe_curve', message: `${at} ${prop} format key has the curve "${k.easing}" ${k.bezier ? 'with' : 'without'} handles: handles go exactly with "bezier"`, ids: [variantId, clipId] });
    });
  }
  return out;
}
import { multicamIssues } from './multicamValidate.ts';
import { libraryRecordIssues } from './libraryDuties.ts';
import { sourceRecordIssues } from './sourceDuties.ts';
import { steadyIssues } from './steadyValidate.ts';
import { validateSourceRanges } from './sourceRanges.ts';
import { musicFitIssues } from './musicFitValidate.ts';
import { audienceIssues } from './audienceValidate.ts';
import { livingIssues } from './livingValidate.ts';
import { LIVING_EFFECT, LIVING_ON_ADJUSTMENT } from './livingContract.ts';
import { subjectIssues } from './subjectValidate.ts';
import { instrumentsIssues } from './instrumentsValidate.ts';
import { recordingRecordIssues } from './captureRecord.ts';

export interface Issue { code: string; message: string; ids: string[] }

export const clipEnd = (c: Clip) => T.add(c.start, c.duration);

/** Tracks whose clips may not overlap in time. Audio overlaps are intentional and allowed (SPEC §5). */
export const forbidsOverlap = (t: Track) => t.kind !== 'audio';

export function sequenceDuration(doc: ProjectDocument, sequenceId = doc.mainSequenceId): T.RationalTime {
  let end = T.ZERO;
  for (const tr of doc.sequences[sequenceId]?.tracks ?? []) for (const c of tr.clips) end = T.max(end, clipEnd(c));
  return end;
}

/**
 * Why an effect cannot go on an adjustment clip, or null when it can (ADR-0016). An adjustment has no picture of its own:
 * it acts on the picture already drawn below it.
 */
export function adjustmentRefusal(type: string): string | null {
  if (isTimeEffect(type)) return 'a time effect needs a clip\'s own source; it cannot act on the picture below';
  if (type === 'key.chroma') return 'a chroma key over the whole picture below would cut holes through to the background';
  if (type === 'stylize.shadow') return 'a drop shadow has no visible result on a full-frame picture';
  if (type === LIVING_EFFECT) return LIVING_ON_ADJUSTMENT;
  return null;
}

/** The project's colour tables: library entries of kind 'lut' (imported .cube files). */
export const lutAssets = (doc: ProjectDocument) => Object.values(doc.assets).filter((a) => a.kind === 'lut');
/** The colour table an effect instance names: the asset id of a color.lut effect, or '' when it names none (or is another effect). */
export const lutRef = (fx: { type: string; params: Record<string, unknown> }): string => (fx.type === 'color.lut' && typeof fx.params.lut === 'string' ? fx.params.lut : '');
/** Ids of the clips (in every sequence) that carry a color.lut effect naming this asset, enabled or bypassed. */
export function lutUsers(doc: ProjectDocument, assetId: string): string[] {
  if (!assetId) return [];
  return Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips)).filter((c) => (c.effects ?? []).some((fx) => lutRef(fx) === assetId)).map((c) => c.id);
}

/**
 * Clips (in every sequence, in document order) that carry a link id no other clip carries: a link group of one, which links
 * to nothing.
 *
 * No edit leaves one behind: an edit that removes, divides or detaches clips of a link group clears the link id of a clip it
 * leaves as the only member (ops.ts dissolveLoneLinks). A project saved before that rule may still hold some, and
 * validateProject deliberately does not report them: every transaction is validated as a whole, so an issue here would make
 * such a project impossible to edit at all. They are inert: no other clip moves, trims, splits, reverses or is deleted with
 * such a clip (it has no partner), link_clips and fit_music treat it as unlinked, unlink_clip clears it, and an edit that
 * divides or cuts it clears it on the way. (The editor shows the link control for any clip with a link id.)
 */
export function loneLinkClips(doc: ProjectDocument): string[] {
  const members = new Map<string, string[]>();
  for (const seq of Object.values(doc.sequences))
    for (const tr of seq.tracks)
      for (const c of tr.clips) if (c.type === 'media' && c.linkGroupId) { const list = members.get(c.linkGroupId); if (list) list.push(c.id); else members.set(c.linkGroupId, [c.id]); }
  return [...members.values()].filter((ids) => ids.length === 1).map((ids) => ids[0]!);
}

/**
 * Semantic validation beyond the zod shape: references, bounds, frame alignment, overlap policy, sorted clips, id uniqueness.
 * Not reported, on purpose: a link id that no other clip carries (see loneLinkClips).
 */
export function validateProject(doc: ProjectDocument): Issue[] {
  const issues: Issue[] = [];
  const rate = doc.settings.frameRate;
  const motionTracks = doc.motionTracks ?? {};
  const seen = new Set<string>();
  const uniq = (id: string) => {
    if (seen.has(id)) issues.push({ code: 'duplicate_id', message: `duplicate id ${id}`, ids: [id] });
    seen.add(id);
  };
  if (!doc.sequences[doc.mainSequenceId]) issues.push({ code: 'missing_sequence', message: 'mainSequenceId does not exist', ids: [doc.mainSequenceId] });
  for (const [key, a] of Object.entries(doc.assets)) {
    if (key !== a.id) issues.push({ code: 'key_mismatch', message: `asset key ${key} != id ${a.id}`, ids: [key] });
    uniq(a.id);
    // ADR-0017: the frame mapping of a frame-job result
    const fr = a.provenance.derived?.frames;
    if (fr) {
      if ((fr.mapping === 'interpolated') !== (fr.multiplier !== undefined)) issues.push({ code: 'derived_frames', message: `asset ${a.id}: an interpolated result names its multiplier, and only it does`, ids: [a.id] });
      if (fr.heldFrames.some((f, i) => i > 0 && f <= fr.heldFrames[i - 1]!)) issues.push({ code: 'derived_frames', message: `asset ${a.id}: held frames must be strictly ascending`, ids: [a.id] });
    }
    // «קליפ מקוד» (wave 8 motioncode): a clip made by a page is a generated video whose record matches its file
    const made = a.provenance.made;
    if (made) {
      if (a.provenance.origin !== 'generated' || a.kind !== 'video') issues.push({ code: 'made_provenance', message: `asset ${a.id}: only a generated video records the page that made it`, ids: [a.id] });
      if (a.video && a.video.frameCount !== made.frames) issues.push({ code: 'made_provenance', message: `asset ${a.id}: the made record says ${made.frames} frames, the file has ${a.video.frameCount}`, ids: [a.id] });
      if (a.video && made.checks.alpha !== !!a.video.hasAlpha) issues.push({ code: 'made_provenance', message: `asset ${a.id}: the made record and the file disagree about transparency`, ids: [a.id] });
      const keys = new Set(made.fields.map((f) => f.key));
      for (const k of Object.keys(made.values)) if (!keys.has(k)) issues.push({ code: 'made_provenance', message: `asset ${a.id}: the value ${k} names no field of the page`, ids: [a.id] });
    }
    // «מנועים» (wave 8 engines): an engine result is a generated file whose record names it among its declared outputs and matches it
    const eng = a.provenance.engine;
    if (eng) {
      const bad = (message: string) => issues.push({ code: 'engine_provenance', message: `asset ${a.id}: ${message}`, ids: [a.id] });
      if (a.provenance.origin !== 'generated') bad('only a generated file records the engine run that made it');
      if (a.provenance.made || a.provenance.library || a.provenance.source || a.provenance.upload) bad('an engine result carries no made, library, source or upload record');
      const out = eng.outputs.find((o) => o.name === eng.output);
      if (!out) bad(`the record names output ${eng.output}, which is not one of its declared outputs`);
      else {
        if (out.kind !== a.kind) bad(`the output ${out.name} was declared ${out.kind}, the file is ${a.kind}`);
        if (a.video && out.expect?.frames !== undefined && out.expect.frames !== a.video.frameCount) bad(`the output ${out.name} was expected to have ${out.expect.frames} frames, the file has ${a.video.frameCount}`);
        if (a.video && out.expect?.alpha !== undefined && out.expect.alpha !== !!a.video.hasAlpha) bad(`the output ${out.name} and the file disagree about transparency`);
      }
      if (new Set(eng.outputs.map((o) => o.name)).size !== eng.outputs.length) bad('two declared outputs share a name');
      if ((eng.mode === 'graph' || eng.mode === 'script') && !eng.scriptSha256) bad(`a ${eng.mode} run records its script`);
      if (eng.mode === 'argv' && !eng.argsSha256) bad('an argv run records its argument template');
      if ((eng.scriptSha256 === undefined) !== (eng.scriptBytes === undefined)) bad('the script is recorded with its size, and only with it');
      if ((eng.argsSha256 === undefined) !== (eng.argCount === undefined)) bad('the argument template is recorded with its count, and only with it');
      if (eng.graphInputs && eng.mode !== 'graph') bad('only a graph run records its -i order');
      for (const n of eng.graphInputs ?? []) { const i = eng.inputs[n]; if (!i || !('assetId' in i)) bad(`the -i order names ${n}, which is not a media input`); }
    }
    // ADR-0023: how a file arrived through the import queue. Only uploads carry it; a phone file names its drop code (by id) and
    // only a phone file does; only a folder file has a path inside the folder.
    const up = a.provenance.upload;
    if (up) {
      if (a.provenance.origin !== 'upload') issues.push({ code: 'import_provenance', message: `asset ${a.id}: only an uploaded file records how it was uploaded`, ids: [a.id] });
      if ((up.via === 'phone') !== (up.dropId !== undefined)) issues.push({ code: 'import_provenance', message: `asset ${a.id}: a file from a phone names its drop code, and only such a file does`, ids: [a.id] });
      if (up.relativePath !== undefined && up.via !== 'folder') issues.push({ code: 'import_provenance', message: `asset ${a.id}: only a file from a dropped folder has a path inside it`, ids: [a.id] });
      // «הקלטה» (wave 8 capture; captureRecord.ts recordingRecordIssues, complete): a recording's record agrees with its file
      for (const message of recordingRecordIssues(a)) issues.push({ code: 'recording_provenance', message: `asset ${a.id}: ${message}`, ids: [a.id] });
    }
    // Wave 7 library track: the licence record of a file copied from the owner's library folder. Only an upload carries it, never
    // together with an upload record, a raster only on a picture; the rest (diskOnly / nonCommercial / credit present where the core
    // licence table says so) is libraryDuties.ts libraryRecordIssues.
    const lib = a.provenance.library;
    if (lib) {
      // a song shortened by «התאמה לאורך» (wave 7 musicfit) carries the record of the library file it was made from (origin 'derived')
      if (a.provenance.origin !== 'upload' && !(a.provenance.origin === 'derived' && a.provenance.fitted)) issues.push({ code: 'library_provenance', message: `asset ${a.id}: only a copied file carries a library record`, ids: [a.id] });
      if (a.provenance.upload) issues.push({ code: 'library_provenance', message: `asset ${a.id}: a file from the library has no upload record`, ids: [a.id] });
      if (lib.raster && a.kind !== 'image') issues.push({ code: 'library_provenance', message: `asset ${a.id}: only a picture can be rasterised from the library`, ids: [a.id] });
      for (const message of libraryRecordIssues(lib)) issues.push({ code: 'library_provenance', message: `asset ${a.id}: ${message}`, ids: [a.id] });
    }
    // wave 8 `sources` (sourcesContract.ts SourceRecordSchema; verify C4a, C5, C14): a fetched file's source record. Only an upload
    // carries it (or a song shortened from one, which keeps its one source's record), never beside an upload or a library record; its
    // hash is the bytes exactly as fetched; only a link names how it was fetched; the record is not weaker than its own licence id
    // (sourceDuties.ts sourceRecordIssues: data facts). Nothing about whether a licence is acceptable is refused here.
    const src = a.provenance.source;
    if (src) {
      const fittedCopy = a.provenance.origin === 'derived' && !!a.provenance.fitted;
      if (a.provenance.origin !== 'upload' && !fittedCopy) issues.push({ code: 'source_provenance', message: `asset ${a.id}: only a fetched file (or a song shortened from one) carries a source record`, ids: [a.id] });
      if (a.provenance.upload) issues.push({ code: 'source_provenance', message: `asset ${a.id}: a fetched file has no upload record`, ids: [a.id] });
      if (a.provenance.library) issues.push({ code: 'source_provenance', message: `asset ${a.id}: a file carries a library record or a source record, not both`, ids: [a.id] });
      if (a.provenance.origin === 'upload' && `sha256:${src.sha256}` !== (a.conform?.originalContentHash ?? a.contentHash)) issues.push({ code: 'source_provenance', message: `asset ${a.id}: the source record names other bytes than the file's original`, ids: [a.id] });
      if ((src.provider === 'link') !== (src.link !== undefined)) issues.push({ code: 'source_provenance', message: `asset ${a.id}: a link records how it was fetched, and only a link does`, ids: [a.id] });
      for (const message of sourceRecordIssues(src)) issues.push({ code: 'source_provenance', message: `asset ${a.id}: ${message}`, ids: [a.id] });
    }
    // «יצירה» (wave 8 generate; verify C7): a chosen candidate is a generated file of its task's kind whose record names its original bytes
    const gen = a.provenance.generation;
    if (gen) {
      const bad = (message: string) => issues.push({ code: 'generation_provenance', message: `asset ${a.id}: ${message}`, ids: [a.id] });
      if (a.provenance.origin !== 'generated') bad('only a generated file records the request that made it');
      const p = a.provenance;
      if (p.made || p.engine || p.voice || p.library || p.source || p.upload || p.derived) bad('a generated candidate carries no made, engine, voice, library, source, upload or derived record');
      if (gen.sha256 !== (a.conform?.originalContentHash ?? a.contentHash)) bad('the generation record names other bytes than the file\'s original');
      if (GEN_TASK_KIND[gen.task] !== a.kind) bad(`a ${gen.task} request makes a ${GEN_TASK_KIND[gen.task]} file, this one is ${a.kind}`);
    }
    const rangeStart = a.provenance.derived?.sourceRangeStart;
    if (rangeStart && T.isNegative(rangeStart)) issues.push({ code: 'derived_range', message: `asset ${a.id}: its source range cannot start before 0`, ids: [a.id] });
  }
  // Sequences of one project (ADR-0018): at most MAX_SEQUENCES, and the main one takes its frame from the settings and has no
  // measured origin. Ids inside an origin are informational and deliberately not checked (the file may be removed later).
  const sequenceCount = Object.keys(doc.sequences).length;
  if (sequenceCount > MAX_SEQUENCES) issues.push({ code: 'too_many_sequences', message: `a project holds at most ${MAX_SEQUENCES} sequences; this one holds ${sequenceCount}`, ids: [] });
  for (const [key, seq] of Object.entries(doc.sequences)) {
    if (key !== seq.id) issues.push({ code: 'key_mismatch', message: `sequence key ${key} != id ${seq.id}`, ids: [key] });
    uniq(seq.id);
    if (key === doc.mainSequenceId && (seq.format !== undefined || seq.origin !== undefined)) issues.push({ code: 'main_sequence_format', message: `the main sequence ${seq.id} takes its frame from the project settings and has no format or origin of its own`, ids: [seq.id] });
    for (const tr of seq.tracks) {
      uniq(tr.id);
      if ((tr.kind === 'caption') !== !!tr.caption) issues.push({ code: 'caption_config', message: `track ${tr.id}: caption settings must exist exactly on caption tracks`, ids: [tr.id] });
      if (tr.audio && tr.kind !== 'audio') issues.push({ code: 'audio_config', message: `track ${tr.id}: audio settings belong to audio tracks`, ids: [tr.id] });
      for (const src of tr.audio?.duck?.sourceTrackIds ?? []) {
        const st = seq.tracks.find((t) => t.id === src);
        if (!st || st.kind !== 'audio' || st.id === tr.id) issues.push({ code: 'duck_source', message: `track ${tr.id} ducks under ${src}, which is missing, not an audio track, or itself`, ids: [tr.id] });
      }
      if (tr.caption?.linkedTrackId) {
        const linked = seq.tracks.find((t) => t.id === tr.caption!.linkedTrackId);
        if (!linked || (linked.kind !== 'audio' && linked.kind !== 'video')) issues.push({ code: 'caption_link', message: `caption track ${tr.id} is linked to a missing or non-media track`, ids: [tr.id] });
      }
      let prev: Clip | undefined;
      for (const c of tr.clips) {
        uniq(c.id);
        if (T.isNegative(c.start)) issues.push({ code: 'negative_start', message: `clip ${c.id} starts before 0`, ids: [c.id] });
        if (!T.lt(T.ZERO, c.duration)) issues.push({ code: 'empty_clip', message: `clip ${c.id} has non-positive duration`, ids: [c.id] });
        if (!T.isFrameAligned(c.start, rate) || !T.isFrameAligned(c.duration, rate))
          issues.push({ code: 'not_frame_aligned', message: `clip ${c.id} is not aligned to ${rate.num}/${rate.den} fps frames`, ids: [c.id] });
        if (prev && T.lt(c.start, prev.start)) issues.push({ code: 'unsorted_clips', message: `track ${tr.id} clips are not sorted by start`, ids: [tr.id] });
        if (prev && forbidsOverlap(tr) && T.lt(c.start, clipEnd(prev)))
          issues.push({ code: 'overlap', message: `clips ${prev.id} and ${c.id} overlap on ${tr.kind} track ${tr.id}`, ids: [prev.id, c.id] });
        prev = c;
        for (const prop of ANIMATABLE) {
          const keys = c.keyframes?.[prop];
          if (!keys) continue;
          if (keys.length === 0) issues.push({ code: 'empty_keyframes', message: `clip ${c.id} has an empty ${prop} keyframe list`, ids: [c.id] });
          keys.forEach((k, i) => {
            if (i > 0 && !T.lt(keys[i - 1]!.time, k.time)) issues.push({ code: 'unsorted_keyframes', message: `clip ${c.id} ${prop} keyframes are not strictly increasing in time`, ids: [c.id] });
            if (!T.isFrameAligned(k.time, rate)) issues.push({ code: 'not_frame_aligned', message: `clip ${c.id} ${prop} keyframe is not on a frame boundary`, ids: [c.id] });
            if (!TransformSchema.shape[prop].safeParse(k.value).success) issues.push({ code: 'keyframe_out_of_range', message: `clip ${c.id} ${prop} keyframe value ${k.value} is out of range`, ids: [c.id] });
            if (curveMismatch(k)) issues.push({ code: 'keyframe_curve', message: `clip ${c.id} ${prop} keyframe has the curve "${k.easing}" ${k.bezier ? 'with' : 'without'} handles: handles go exactly with "bezier"`, ids: [c.id] });
            if (prop === 'opacity' && turnsBack(k.easing, k.bezier)) issues.push({ code: 'keyframe_curve_flash', message: `clip ${c.id} opacity keyframe has the curve "${k.easing}", which turns back: a change of brightness that turns back is a flash`, ids: [c.id] });
          });
        }
        const seenFx = new Set<string>();
        // colour curves (wave 8 grade, gradeCurves.ts): only on color.grade, each curve valid; a field only new documents carry
        for (const g of gradeCurvesListIssues(c.effects, `clip ${c.id}`)) issues.push({ ...g, ids: [c.id] });
        for (const fx of c.effects ?? []) {
          const d = findEffect(fx.type);
          if (!d) issues.push({ code: 'unknown_effect', message: `clip ${c.id} uses effect "${fx.type}", which this build does not have`, ids: [c.id] });
          else if (!d.params.safeParse(fx.params).success) issues.push({ code: 'effect_params', message: `clip ${c.id} effect ${fx.type} has invalid parameters`, ids: [c.id] });
          const table = lutRef(fx);
          if (table && doc.assets[table]?.kind !== 'lut') issues.push({ code: 'missing_lut', message: `clip ${c.id} effect color.lut names colour table ${table}, which is not a colour table in this project's library`, ids: [c.id, table] });
          for (const [param, keys] of Object.entries(fx.keyframes ?? {})) {
            // Keys on a parameter that may no longer be animated (effects.ts NOT_ANIMATABLE) are tolerated in a document
            // that already holds them: they are inert (animation.ts effectParamsAt ignores them) and no op adds new ones.
            // Refusing them here would make an older project impossible to edit at all.
            if (d && NOT_ANIMATABLE[fx.type]?.includes(param)) continue;
            const ok = !!d && animatableParams(fx.type).includes(param) && keys.every((k, i) => (i === 0 || T.lt(keys[i - 1]!.time, k.time)) && T.isFrameAligned(k.time, rate) && d.params.safeParse({ ...fx.params, [param]: k.value }).success);
            if (!ok) issues.push({ code: 'effect_keyframes', message: `clip ${c.id} effect ${fx.type}: keyframes of "${param}" are not animatable, out of range, unsorted or off the frame grid`, ids: [c.id] });
            const odd = keys.find(curveMismatch);
            if (odd) issues.push({ code: 'keyframe_curve', message: `clip ${c.id} effect ${fx.type}: a keyframe of "${param}" has the curve "${odd.easing}" ${odd.bezier ? 'with' : 'without'} handles: handles go exactly with "bezier"`, ids: [c.id] });
            // only for a known effect: an unknown type already gets unknown_effect, and its name must not reach the
            // plain-object tables of effects.ts (a type named "constructor" or "__proto__" would read Object.prototype)
            const back = !!d && !modulatableParams(fx.type).includes(param) && keys.find((k) => turnsBack(k.easing, k.bezier));
            if (back) issues.push({ code: 'keyframe_curve_flash', message: `clip ${c.id} effect ${fx.type}: a keyframe of "${param}" has the curve "${back.easing}", which turns back on a parameter that cannot follow the beat (a flash)`, ids: [c.id] });
          }
          // Time effects and beat modulators are new fields: these rules can only fire on documents that use them, so an
          // older project stays editable (see the note on NOT_ANIMATABLE keys above).
          const list = c.effects ?? [];
          if (d?.cost === 'time' && list.indexOf(fx) > 0) issues.push({ code: 'time_effect_order', message: `clip ${c.id}: the time effect ${fx.type} must be the first effect`, ids: [c.id] });
          if (d?.cost === 'time' && list.filter((e) => isTimeEffect(e.type)).length > 1 && list.find((e) => isTimeEffect(e.type)) === fx) issues.push({ code: 'time_effect_count', message: `clip ${c.id} carries more than one time effect`, ids: [c.id] });
          for (const [param, m] of Object.entries(fx.modulate ?? {})) {
            if (!d || !modulatableParams(fx.type).includes(param)) { issues.push({ code: 'modulator_param', message: `clip ${c.id} effect ${fx.type}: "${param}" cannot follow the beat`, ids: [c.id] }); continue; }
            const r = paramRange(fx.type, param);
            if (!r || Math.abs(m.depth) > r.max - r.min) issues.push({ code: 'modulator_range', message: `clip ${c.id} effect ${fx.type}: modulation depth of "${param}" exceeds its range`, ids: [c.id] });
          }
          if (seenFx.has(fx.id)) issues.push({ code: 'duplicate_id', message: `clip ${c.id} has two effects with id ${fx.id}`, ids: [c.id] });
          seenFx.add(fx.id);
        }
        if ((c.effects?.length || c.blend) && (tr.kind === 'audio' || tr.kind === 'caption')) issues.push({ code: 'incompatible_track', message: `clip ${c.id} on a ${tr.kind} track cannot carry picture effects`, ids: [c.id, tr.id] });
        // the clip-local clock (D1, clipClock.ts): canonical (a zero offset is stored as none), a cue's page span has a length
        if (c.clockOffset && T.isZero(c.clockOffset)) issues.push({ code: 'clip_clock', message: `clip ${c.id}: a zero clock offset is stored as no offset`, ids: [c.id] });
        if (c.type === 'caption' && c.clockTotal && !T.lt(T.ZERO, c.clockTotal)) issues.push({ code: 'clip_clock', message: `cue ${c.id}: the length its pages are spread over must be positive`, ids: [c.id] });
        // Motion tracking (ADR-0015): new optional fields, so these rules can only fire on documents that use them.
        if (c.follow) {
          if (!(c.type === 'text' || c.type === 'drawn' || (c.type === 'media' && tr.kind === 'video'))) issues.push({ code: 'follow_clip', message: `clip ${c.id}: only a title or a drawing, or a picture on a video track, can follow a motion track`, ids: [c.id, tr.id] });
          if (!Object.hasOwn(motionTracks, c.follow.motionTrackId)) issues.push({ code: 'follow_track', message: `clip ${c.id} follows motion track ${c.follow.motionTrackId}, which does not exist`, ids: [c.id, c.follow.motionTrackId] });
          const first = c.effects?.find((e) => e.enabled);
          if (first && isTimeEffect(first.type)) issues.push({ code: 'follow_time_effect', message: `clip ${c.id}: a clip with a time effect cannot follow a motion track yet`, ids: [c.id] });
          // a targetTrackId that names no track is not an issue: the evaluator reports the follow as target-missing
        }
        if (c.type === 'media' && c.redact) {
          if (tr.kind !== 'video') issues.push({ code: 'incompatible_track', message: `clip ${c.id}: privacy regions belong to video clips on video tracks`, ids: [c.id, tr.id] });
          const asset = doc.assets[c.assetId];
          // a region on a still would be stored and never drawn: a silent privacy gap, so it is invalid
          if (asset && !asset.video) issues.push({ code: 'redact_still', message: `clip ${c.id}: privacy regions are drawn on video pictures only, and asset ${asset.id} has no video`, ids: [c.id, asset.id] });
          const regionIds = new Set<string>();
          for (const r of c.redact) {
            // ids are unique within the clip only: split_clip copies the clip whole, regions included
            if (regionIds.has(r.id)) issues.push({ code: 'duplicate_id', message: `clip ${c.id} has two privacy regions with id ${r.id}`, ids: [c.id] });
            regionIds.add(r.id);
            if (r.motionTrackId === null) continue;
            const mt = Object.hasOwn(motionTracks, r.motionTrackId) ? motionTracks[r.motionTrackId] : undefined;
            if (!mt) issues.push({ code: 'redact_track', message: `clip ${c.id}: privacy region ${r.id} follows motion track ${r.motionTrackId}, which does not exist`, ids: [c.id, r.motionTrackId] });
            else if (mt.assetId !== c.assetId) issues.push({ code: 'redact_track', message: `clip ${c.id}: privacy region ${r.id} follows motion track ${mt.id} of another file`, ids: [c.id, mt.id] });
          }
        }
        if (c.type === 'media' && (c.mask || c.transition) && tr.kind !== 'video') issues.push({ code: 'incompatible_track', message: `clip ${c.id}: masks and transitions belong to picture clips`, ids: [c.id, tr.id] });
        // Adjustment clips live only on adjustment tracks and use opacity alone (ADR-0016). This rule can only fire on
        // documents that use them (schema v2), so an older project stays editable.
        if (c.type === 'adjustment' || tr.kind === 'adjustment') {
          if (c.type !== 'adjustment' || tr.kind !== 'adjustment')
            issues.push({ code: 'incompatible_track', message: c.type === 'adjustment' ? `adjustment clip ${c.id} on ${tr.kind} track` : `${c.type} clip ${c.id} on adjustment track ${tr.id}`, ids: [c.id, tr.id] });
          if (c.type === 'adjustment') {
            const t = c.transform;
            if (t.x !== 0 || t.y !== 0 || t.scale !== 1 || t.rotation !== 0 || (['x', 'y', 'scale', 'rotation'] as const).some((p) => c.keyframes?.[p]?.length))
              issues.push({ code: 'adjustment_transform', message: `adjustment clip ${c.id}: only opacity can be set or animated`, ids: [c.id] });
            for (const fx of c.effects ?? []) { const why = adjustmentRefusal(fx.type); if (why) issues.push({ code: 'adjustment_effect', message: `adjustment clip ${c.id}: ${fx.type}: ${why}`, ids: [c.id] }); }
          }
          continue;
        }
        if (c.type === 'media' && c.transition) {
          // Transition options (ADR-0012): new optional fields, so these rules can only fire on documents that use them.
          const t = c.transition, options = transitionDef(t.type)?.options ?? [];
          for (const option of ['color', 'seed'] as const) if (t[option] !== undefined && !options.includes(option)) issues.push({ code: 'invalid_transition_option', message: `clip ${c.id}: the ${t.type} transition has no ${option} option`, ids: [c.id] });
          if (t.sync && t.frames < 3) issues.push({ code: 'invalid_transition_sync', message: `clip ${c.id}: a transition locked to the beat needs at least 3 frames`, ids: [c.id] });
          if (t.velocity) {
            const prev = tr.clips.find((o) => o.type === 'media' && o.id !== c.id && T.eq(clipEnd(o), c.start));
            const timeFirst = (x: Clip) => { const first = x.effects?.find((e) => e.enabled); return !!first && isTimeEffect(first.type); };
            const bad = [c, ...(prev ? [prev] : [])].filter((x) => x.type === 'media' && (x.reverse || x.freeze || timeFirst(x)));
            if (bad.length) issues.push({ code: 'incompatible_velocity', message: `clip ${c.id}: a velocity ramp cannot remap a clip that plays backwards, is a freeze frame or starts with a time effect`, ids: [c.id, ...bad.filter((x) => x.id !== c.id).map((x) => x.id)] });
          }
        }
        if (c.type === 'text' || c.type === 'caption') {
          if (tr.kind !== c.type) issues.push({ code: 'incompatible_track', message: `${c.type} clip ${c.id} on ${tr.kind} track`, ids: [c.id, tr.id] });
          continue;
        }
        if (c.type === 'drawn') {
          // a drawn overlay (wave 8 carrier, drawn.ts) lives on a text track only; its kind adds its own document checks
          if (tr.kind !== 'text') issues.push({ code: 'drawn_track', message: `drawn clip ${c.id} on ${tr.kind} track: a drawing goes on a titles track`, ids: [c.id, tr.id] });
          for (const i of drawnIssues(c.drawn, { doc, clipId: c.id, sequenceId: seq.id })) issues.push({ code: i.code, message: `drawn clip ${c.id}: ${i.message}`, ids: [c.id] });
          continue;
        }
        if (tr.kind === 'caption') issues.push({ code: 'incompatible_track', message: `media clip ${c.id} on caption track`, ids: [c.id, tr.id] });
        const asset = doc.assets[c.assetId];
        if (!asset) { issues.push({ code: 'missing_asset', message: `clip ${c.id} references missing asset ${c.assetId}`, ids: [c.id, c.assetId] }); continue; }
        if (tr.kind === 'text') issues.push({ code: 'incompatible_track', message: `media clip ${c.id} on text track`, ids: [c.id, tr.id] });
        if (tr.kind === 'video' && !asset.video && !(asset.kind === 'image' && asset.image)) issues.push({ code: 'incompatible_track', message: `asset ${asset.id} has no picture for video track`, ids: [c.id, tr.id] });
        if (tr.kind === 'audio' && !asset.audio) issues.push({ code: 'incompatible_track', message: `asset ${asset.id} has no audio for audio track`, ids: [c.id, tr.id] });
        if (c.reverse && (c.freeze || asset.kind === 'image' || (tr.kind === 'video' ? !asset.video : tr.kind === 'audio' ? !asset.audio : true))) issues.push({ code: 'incompatible_track', message: `clip ${c.id}: only a video clip on a video track or a sound clip on a sound track can play backwards`, ids: [c.id] });
        if ((c.rampWindow || c.speedCurve) && !c.speedEnd) issues.push({ code: 'incompatible_ramp', message: `clip ${c.id}: a ramp window or curve without a ramp`, ids: [c.id] });
        if (c.rampWindow && !T.lt(T.ZERO, c.rampWindow.total)) issues.push({ code: 'incompatible_ramp', message: `clip ${c.id}: the ramp must have a positive length`, ids: [c.id] });
        if (c.speedEnd && (c.freeze || c.reverse || c.keepPitch || c.transition || asset.kind === 'image')) issues.push({ code: 'incompatible_ramp', message: `clip ${c.id}: a clip that changes speed gradually cannot be a freeze frame, play backwards, keep its pitch, carry a transition or show a still image`, ids: [c.id] });
        if (c.freeze && (tr.kind !== 'video' || !asset.video)) issues.push({ code: 'incompatible_track', message: `clip ${c.id}: a freeze frame needs a video asset on a video track`, ids: [c.id] });
        if (c.volume) {
          if (tr.kind !== 'audio') issues.push({ code: 'incompatible_track', message: `clip ${c.id}: volume automation belongs to clips on audio tracks`, ids: [c.id] });
          if (c.volume.some((k, i) => !T.isFrameAligned(k.time, doc.settings.frameRate) || (i > 0 && !T.lt(c.volume![i - 1]!.time, k.time)))) issues.push({ code: 'volume_keys', message: `clip ${c.id}: volume keys must be frame-aligned and strictly ascending`, ids: [c.id] });
        }
        if (c.audioFx) {
          if (tr.kind !== 'audio') issues.push({ code: 'incompatible_track', message: `clip ${c.id}: sound effects belong to clips on audio tracks`, ids: [c.id, tr.id] });
          const ids = new Set<string>(), types = new Set<string>();
          let voices = 0;
          for (const fx of c.audioFx) {
            const d = findAudioEffect(fx.type);
            if (!d) issues.push({ code: 'unknown_audio_effect', message: `clip ${c.id} uses sound effect "${fx.type}", which this build does not have`, ids: [c.id] });
            else if (!d.params.safeParse(fx.params).success) issues.push({ code: 'audio_effect_params', message: `clip ${c.id} sound effect ${fx.type} has invalid parameters`, ids: [c.id] });
            if (ids.has(fx.id)) issues.push({ code: 'duplicate_id', message: `clip ${c.id} has two sound effects with id ${fx.id}`, ids: [c.id] });
            if (types.has(fx.type)) issues.push({ code: 'audio_effect_duplicate', message: `clip ${c.id} carries sound effect ${fx.type} twice`, ids: [c.id] });
            ids.add(fx.id); types.add(fx.type);
            if (d?.exclusive === 'voice') voices++;
          }
          if (voices > 1) issues.push({ code: 'audio_effect_voice', message: `clip ${c.id} carries more than one character voice`, ids: [c.id] });
          if (c.audioFx.some((f) => f.enabled) && (c.speedEnd || (c.keepPitch && speedValue(c) !== 1)))
            issues.push({ code: 'audio_fx_time_map', message: `clip ${c.id}: a sound that keeps its pitch at another speed, or changes speed gradually, cannot carry sound effects yet`, ids: [c.id] });
        }
        if ((c.fadeIn || c.fadeOut) && tr.kind !== 'audio') issues.push({ code: 'incompatible_track', message: `clip ${c.id}: audio fades belong to clips on audio tracks`, ids: [c.id] });
        if ((c.fadeIn && T.isNegative(c.fadeIn)) || (c.fadeOut && T.isNegative(c.fadeOut)) || T.lt(c.duration, T.add(c.fadeIn ?? T.ZERO, c.fadeOut ?? T.ZERO))) issues.push({ code: 'fade_out_of_bounds', message: `clip ${c.id}: fades are negative or longer than the clip`, ids: [c.id] });
        if (T.isNegative(c.sourceIn)) issues.push({ code: 'source_out_of_bounds', message: `clip ${c.id} sourceIn < 0`, ids: [c.id] });
        if (asset.kind !== 'image' && T.lt(asset.duration, sourceEnd(c)))
          issues.push({ code: 'source_out_of_bounds', message: `clip ${c.id} reads past the end of asset ${asset.id}`, ids: [c.id, asset.id] });
      }
    }
  }
  for (const [key, mk] of Object.entries(doc.markers ?? {})) {
    if (key !== mk.id) issues.push({ code: 'key_mismatch', message: `marker key ${key} != id ${mk.id}`, ids: [key] });
    uniq(mk.id);
    if (!doc.sequences[mk.sequenceId]) issues.push({ code: 'missing_sequence', message: `marker ${mk.id} refers to a missing sequence`, ids: [mk.id] });
    if (T.isNegative(mk.time) || !T.isFrameAligned(mk.time, doc.settings.frameRate)) issues.push({ code: 'marker_time', message: `marker ${mk.id} must sit on a non-negative whole frame`, ids: [mk.id] });
  }
  // Motion tracks (ADR-0015): one sample per source frame of a video asset, in equal-length integer columns.
  let samples = 0;
  for (const [key, mt] of Object.entries(motionTracks)) {
    if (key !== mt.id) issues.push({ code: 'key_mismatch', message: `motion track key ${key} != id ${mt.id}`, ids: [key] });
    uniq(mt.id); // an entity of its own (entities.ts): its id must not be another entity's
    const asset = doc.assets[mt.assetId];
    if (!asset?.video) issues.push({ code: 'missing_asset', message: `motion track ${mt.id} refers to asset ${mt.assetId}, which is missing or has no video`, ids: [mt.id, mt.assetId] });
    const n = mt.x.length;
    samples += n;
    if (mt.y.length !== n || mt.q.length !== n || mt.st.length !== n || (mt.s && mt.s.length !== n)) issues.push({ code: 'track_shape', message: `motion track ${mt.id}: its sample columns differ in length`, ids: [mt.id] });
    if ((mt.kind === 'region') !== !!mt.s || (mt.kind === 'region') !== !!mt.box) issues.push({ code: 'track_shape', message: `motion track ${mt.id}: sizes and a box belong exactly to region tracks`, ids: [mt.id] });
    if (asset?.video && asset.video.frameCount !== null && mt.from + n > asset.video.frameCount) issues.push({ code: 'track_range', message: `motion track ${mt.id} reaches past the last frame of asset ${asset.id}`, ids: [mt.id, asset.id] });
    if (mt.st.some((v) => !Number.isInteger(v) || v < 0 || v >= TRACK_STATES.length)) issues.push({ code: 'track_state', message: `motion track ${mt.id} has a state code outside 0..${TRACK_STATES.length - 1}`, ids: [mt.id] });
  }
  if (Object.keys(motionTracks).length > MAX_MOTION_TRACKS) issues.push({ code: 'track_limit', message: `the project has more than ${MAX_MOTION_TRACKS} motion tracks`, ids: [] });
  if (samples > MAX_PROJECT_TRACK_SAMPLES) issues.push({ code: 'track_limit', message: `the motion tracks hold ${samples} samples, more than ${MAX_PROJECT_TRACK_SAMPLES}`, ids: [] });
  for (const [key, va] of Object.entries(doc.variants ?? {})) {
    if (key !== va.id) issues.push({ code: 'key_mismatch', message: `variant key ${key} != id ${va.id}`, ids: [key] });
    uniq(va.id);
    // «עקבו אחרי הדמות» (wave 8 subject): a format's position keys sit on a picture (a media clip on a video track) and follow the
    // master keys' rules; an override whose clip is gone keeps its keys (overrides outlive clips)
    for (const [clipId, ov] of Object.entries(va.overrides)) if (ov.keyframes) for (const i of formatKeyIssues(doc, va.id, clipId, ov.keyframes, rate)) issues.push(i);
    // ADR-0017: a language variant made by translation says which language it is in, and a reviewed one says who reviewed it
    const tl = va.translation;
    if (tl && va.language !== tl.to) issues.push({ code: 'variant_translation', message: `variant ${va.id}: its language must be the language it was translated to`, ids: [va.id] });
    if (tl && tl.review === 'reviewed' && !tl.reviewedBy) issues.push({ code: 'variant_translation', message: `variant ${va.id}: a reviewed translation names its reviewer`, ids: [va.id] });
    if (tl && tl.review === 'needed' && (tl.reviewedBy || tl.reviewedAt)) issues.push({ code: 'variant_translation', message: `variant ${va.id}: a translation that needs review names no reviewer`, ids: [va.id] });
  }
  for (const [key, an] of Object.entries(doc.analyses ?? {})) {
    if (key !== an.assetId || !doc.assets[an.assetId]) issues.push({ code: 'missing_asset', message: `analysis ${key} refers to a missing asset`, ids: [key] });
    for (const [name, list] of [['scene cuts', an.scenes?.cuts], ['beats', an.beats?.beats], ['bar starts', an.beats?.downbeats]] as const)
      if (list?.some((t, i) => T.isNegative(t) || (i > 0 && !T.lt(list[i - 1]!, t)))) issues.push({ code: 'analysis_order', message: `${name} of asset ${key} must be non-negative and strictly ascending`, ids: [key] });
    // music sections (ADR-0022): each ends where the next starts, so they are ascending and the first starts with the file
    const sections = an.beats?.sections;
    if (sections?.length && (!T.isZero(sections[0]!.start) || sections.some((x, i) => i > 0 && !T.lt(sections[i - 1]!.start, x.start)))) issues.push({ code: 'analysis_sections', message: `music sections of asset ${key} must start at 0 and be strictly ascending`, ids: [key] });
    // measured moments (wave 5 family film, ADR-0026): windows of a video, inside its frames, each around its own peak
    const mo = an.moments;
    if (mo) {
      const asset = Object.hasOwn(doc.assets, an.assetId) ? doc.assets[an.assetId] : undefined;
      const why = momentsProblem(asset, mo);
      if (why) issues.push({ code: 'analysis_moments', message: `moments of asset ${key}: ${why}`, ids: [key] });
    }
    // footage notes (wave 8 understand): every span is counted once, described or failed
    const no = an.notes;
    if (no && no.described + no.failed !== no.spans) issues.push({ code: 'analysis_notes', message: `footage notes of asset ${key}: ${no.described} described and ${no.failed} failed are not ${no.spans} spans`, ids: [key] });
  }
  for (const [key, tr] of Object.entries(doc.transcripts ?? {})) {
    if (key !== tr.assetId) issues.push({ code: 'key_mismatch', message: `transcript key ${key} != assetId ${tr.assetId}`, ids: [key] });
    if (!doc.assets[tr.assetId]?.audio) issues.push({ code: 'missing_asset', message: `transcript refers to asset ${tr.assetId}, which is missing or has no audio`, ids: [tr.assetId] });
    let prevEnd = T.ZERO;
    for (const seg of tr.segments) {
      uniq(seg.id);
      const end = T.add(seg.start, seg.duration);
      if (T.lt(seg.start, prevEnd) || !T.lt(T.ZERO, seg.duration)) issues.push({ code: 'transcript_order', message: `segment ${seg.id} overlaps the previous one or has no duration`, ids: [seg.id] });
      prevEnd = end;
      let w = seg.start;
      for (const word of seg.words) {
        uniq(word.id);
        if (T.lt(word.start, w) || T.lt(end, T.add(word.start, word.duration)) || T.isNegative(word.duration)) issues.push({ code: 'transcript_order', message: `word ${word.id} is out of order or outside its segment`, ids: [word.id, seg.id] });
        w = T.add(word.start, word.duration);
      }
    }
  }
  // life line (ADR-0021): the structure of the events; the grammar of live title fields is checked by lifeIssues (fields.ts).
  // A capture date and an event must also be ones the stored format holds (a real day inside the years, a total shift inside
  // its bound, 1 to MAX_EVENT_FILES files, a one-line name): the store writes a committed document as it is and parses it
  // only when it is read again, so anything the schema refuses here would be a project that no longer opens. An operation
  // that would leave one is refused (invalid_result) instead; the operations' own refusals (lifeOps.ts) come first.
  const storedAs = (schema: { safeParse(v: unknown): { success: true } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown): string | null => {
    const parsed = schema.safeParse(value);
    if (parsed.success) return null;
    const first = parsed.error.issues[0];
    return first ? `${first.path.map(String).join('.') || 'value'}: ${first.message}` : 'not the stored shape';
  };
  for (const asset of Object.values(doc.assets)) {
    const why = asset.capture === undefined ? null : storedAs(CaptureSchema, asset.capture);
    if (why) issues.push({ code: 'life_capture', message: `file ${asset.id} has a capture date that cannot be stored (${why})`, ids: [asset.id] });
  }
  const inEvent = new Map<string, string>();
  for (const [key, ev] of Object.entries(doc.events ?? {})) {
    if (key !== ev.id) issues.push({ code: 'key_mismatch', message: `event key ${key} != id ${ev.id}`, ids: [key] });
    const why = storedAs(LifeEventSchema, ev);
    if (why) issues.push({ code: 'life_event_shape', message: `event ${ev.id} cannot be stored (${why})`, ids: [ev.id] });
    uniq(ev.id); // an entity of its own (entities.ts): its id must not be another entity's
    for (const assetId of ev.assetIds) {
      const asset = Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId] : undefined;
      if (!asset || (asset.kind !== 'video' && asset.kind !== 'image')) issues.push({ code: 'life_event_asset', message: `event ${ev.id} lists file ${assetId}, which is missing or is not a picture or a video`, ids: [ev.id, assetId] });
      const other = inEvent.get(assetId);
      if (other !== undefined) issues.push({ code: 'life_event_overlap', message: other === ev.id ? `event ${ev.id} lists file ${assetId} twice` : `file ${assetId} is in two events (${other} and ${ev.id})`, ids: [ev.id, assetId] });
      inEvent.set(assetId, ev.id);
    }
  }
  if (Object.keys(doc.events ?? {}).length > MAX_LIFE_EVENTS) issues.push({ code: 'life_event_limit', message: `the project has more than ${MAX_LIFE_EVENTS} events`, ids: [] });
  // people (ADR-0021, people section): the same net as for events. A person must be one the stored format holds, an entity
  // of its own, and the only one with that name (compared as people.ts personNameKey does). A live field that names a
  // person who is not here is NOT an issue: it has no words and the export preflight reports it (field_no_data), so that
  // undoing an add_person never leaves a document that cannot be stored. No message here ever holds a birth date.
  const names = new Map<string, string>();
  for (const [key, person] of Object.entries(doc.people ?? {})) {
    if (key !== person.id) issues.push({ code: 'key_mismatch', message: `person key ${key} != id ${person.id}`, ids: [key] });
    const parsed = PersonSchema.safeParse(person);
    // only the name of the field that is wrong is given: the schema's own message could quote a value
    if (!parsed.success) issues.push({ code: 'life_person_shape', message: `person ${person.id} cannot be stored (${parsed.error.issues[0]?.path.map(String).join('.') || 'value'})`, ids: [person.id] });
    uniq(person.id);
    const nameKey = typeof person.name === 'string' ? personNameKey(person.name) : '';
    const other = names.get(nameKey);
    if (other !== undefined) issues.push({ code: 'life_person_name', message: `people ${other} and ${person.id} have the same name`, ids: [other, person.id] });
    names.set(nameKey, person.id);
  }
  if (Object.keys(doc.people ?? {}).length > MAX_PEOPLE) issues.push({ code: 'life_person_limit', message: `the project has more than ${MAX_PEOPLE} people`, ids: [] });
  issues.push(...lifeIssues(doc));
  // multicam groups and the tags of their program segments (ADR-0020)
  if (doc.multicam || hasTags(doc)) issues.push(...multicamIssues(doc, uniq));
  // stabilisation (wave 7): the clip switch and the camera measurements (steadyValidate.ts)
  issues.push(...steadyIssues(doc));
  // marked source ranges (wave 7 pearls track; sourceRanges.ts validateSourceRanges, code source_range)
  if (doc.sourceRanges) issues.push(...validateSourceRanges(doc));
  // music that fits the film (wave 7 musicfit): provenance.fitted and clip.impact (musicFitValidate.ts, codes fitted_provenance, clip_impact)
  issues.push(...musicFitIssues(doc));
  // recorded instruments for built-in music (wave 7 instruments track; instrumentsValidate.ts, code instruments_provenance)
  issues.push(...instrumentsIssues(doc));
  // versions for an audience (wave 8 audiences; audienceValidate.ts, codes audience_*)
  issues.push(...audienceIssues(doc));
  // «תמונה חיה» (wave 8 living; livingValidate.ts, codes clip_depth, living_effect)
  issues.push(...livingIssues(doc));
  // «מאחורי הדמות» (wave 8 behind; subjectValidate.ts, codes subject_clip, subject_track, subject_shape)
  issues.push(...subjectIssues(doc));
  return issues;
}
const hasTags = (doc: ProjectDocument) => Object.values(doc.sequences).some((s) => s.tracks.some((t) => t.clips.some((c) => c.type === 'media' && !!c.multicam)));
