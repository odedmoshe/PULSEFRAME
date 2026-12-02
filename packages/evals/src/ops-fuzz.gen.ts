/**
 * Shared generator for the operations fuzz: a deterministic source of random operation calls for a project,
 * used by the core-level fuzz (ops-fuzz.test.ts) and the store-level fuzz (store-fuzz.test.ts).
 */
import * as T from '@pulseframe/time';
import { cueStyleOverrides, type Track, CUE_KINDS, SOUND_DESIGN_SOUNDS, soundDesignRunOf, soundGainCap } from '@pulseframe/core';
import { CAPTURE_LAYOUTS, CAPTURE_OPS_BUILT } from '@pulseframe/core';
import { SUBJECT_OPS_BUILT } from '@pulseframe/core';
import { animatableParams, LIVING_BUILT, MOMENTS_ALGO, AUDIO_EFFECTS, AUDIO_PRESETS, encodeNoiseProfile, GENERIC_NOISE_PROFILE, knownGridOf, LIFE_OPS_BUILT, MUSIC_GENERATOR, musicLayout, musicProvenanceParams, sha256Hex, transitionDef, type Capture, type OpCall, type ProjectDocument, fingerprint, PEOPLE_OPS_BUILT, SEQUENCE_OPS_BUILT, SEQUENCE_OPS, EASINGS, KEYFRAME_OPS, KEYFRAME_OPS_BUILT, MULTICAM_OPS, MULTICAM_OPS_BUILT, LIBRARY_OPS_BUILT, CRAFT_OPS_BUILT, ATTRIBUTE_GROUPS, STEADY_OPS_BUILT, SST, SOURCE_RANGE_OPS_BUILT, MUSICFIT_OPS_BUILT, AUDIENCE_PROJECTION_BUILT, KEEP_RULES, GRADE_CURVE_PRESETS, LESSON_OPS_BUILT, LESSON_PART_ORDER, MAP_OPS_BUILT, MAP_MODES, MAP_LOOKS, musicAt, sourceAt, type MediaClip } from '@pulseframe/core';
import { BEHIND_OPS_BUILT } from '@pulseframe/core';
import { RETIME_PHRASE_BUILT } from '@pulseframe/core';

export const RATES = [{ num: 30, den: 1 }, { num: 25, den: 1 }, { num: 24000, den: 1001 }, { num: 30000, den: 1001 }, { num: 60, den: 1 }];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const SRC = { num: 30, den: 1 };
const prov = { origin: 'fixture' as const, importedAt: '2026-11-15T00:00:00Z', importedBy: 'fuzz' };
const phoneProv = { origin: 'upload' as const, importedAt: '2026-11-18T10:00:00.000Z', importedBy: 'phone:drp_fuzz', upload: { via: 'phone' as const, jobId: 'job_fuzz3', dropId: 'drp_fuzz' } };
const ASSETS = [
  { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'1'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: SRC, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov },
  { kind: 'audio' as const, name: 'm.wav', contentHash: `sha256:${'2'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(10, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm' }, provenance: prov },
  // a picture that came from a phone drop (ADR-0023): the operations carry its upload provenance through copies, removal and undo
  { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'3'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 800, height: 600, codec: 'png', hasAlpha: false }, provenance: phoneProv },
  { kind: 'video' as const, name: 'late.mkv', contentHash: `sha256:${'4'.repeat(64)}`, byteSize: 1, container: 'matroska', mimeType: 'video/x-matroska', duration: T.frameTime(135, SRC), video: { width: 640, height: 360, frameRate: SRC, codec: 'h264', rotation: 0, frameCount: 120, startTime: T.fromSeconds('0.5'), untaggedColour: true as const }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov },
];

/**
 * Capture dates of the fuzz files, by position in ASSETS (life line, ADR-0021): a video from a Hanukkah evening with its offset
 * (inside the sunset window), a sound file with a day only taken from its name, a picture with a clock time and an assumed
 * zone, and a video without a date. Given to the
 * imported files once the life-line operations are built (LIFE_OPS_BUILT); until then the fuzz runs exactly as before.
 */
const LIFE_CAPTURES: (Capture | undefined)[] = [
  { at: '2024-12-25T17:30:00', utcOffsetMinutes: 120, source: 'container' },
  { at: '2024-12-25', utcOffsetMinutes: null, source: 'filename', circa: true },
  { at: '2024-03-24T11:05:09', utcOffsetMinutes: null, source: 'exif', assumedZone: 'Asia/Jerusalem' },
  undefined,
];
/** The operations of the life line that the fuzz draws (the public ones; attach_asset_capture is internal). */
/** The operations on people that the fuzz draws (ADR-0021, people section), once they are built (PEOPLE_OPS_BUILT). */
export const PEOPLE_FUZZ_OPS = ['add_person', 'update_person', 'remove_person'] as const;
/** The sequence lifecycle (ADR-0018) that the fuzz draws, once W1 has built the bodies (SEQUENCE_OPS_BUILT). */
export const SEQUENCE_FUZZ_OPS = SEQUENCE_OPS;
/** The keyframe curve operations (ADR-0019) that the fuzz draws, once W1 has built them (KEYFRAME_OPS_BUILT); the rows also use the new curves on set_keyframe, set_effect_keyframe and replace_clip_keyframes. */
export const KEYFRAME_FUZZ_OPS = [...KEYFRAME_OPS, 'set_keyframe', 'set_effect_keyframe', 'replace_clip_keyframes'] as const;
/** The public multicam operations (ADR-0020) that the fuzz draws, once W1 has built the bodies (MULTICAM_OPS_BUILT). */
export const MULTICAM_FUZZ_OPS = MULTICAM_OPS;
export const LIFE_FUZZ_OPS = ['set_asset_capture', 'shift_asset_captures', 'set_text_fields', 'cluster_events', 'add_event', 'update_event', 'remove_event'] as const;

/**
 * `setup(doc)` returns the operations that add analysis data, a transcript and a motion track; `gen(doc)` returns the next random
 * call. `setupInternal(doc)` returns the internal operations (need allowInternal) that attach measured moments of the video (ADR-0026)
 * and measured samples to that motion
 * track, as the tracking job does (ADR-0015); a driver that commits it after `setup` exercises attach_motion_track as well.
 * `genInternal(doc)` returns a random apply_template call (internal: a driver commits it with allowInternal, as the server
 * does; ADR-0016): a small plan with bindings, sometimes malformed, sometimes the regeneration of an earlier template run.
 * `genLife(doc)` returns a random call of the life line (ADR-0021): its seven public operations and the text edits that give titles
 * brace groups. `gen` draws from these rows too once the operations are built (LIFE_OPS_BUILT).
 * `genMusic()` returns a random add_builtin_music call (internal; ADR-0022), for packs-fuzz.test.ts.
 * `genPeople(doc)` returns a random call on the people of the project (ADR-0021, people section): its three operations and the
 * title edits that name a person. `gen` draws from these rows too once those operations are built (PEOPLE_OPS_BUILT).
 * `genSequence(doc)` returns a random call of the sequence lifecycle (ADR-0018 shorts): add/update/remove_sequence and
 * replace_clip_keyframes. `gen` draws from these rows too once W1 has built them (SEQUENCE_OPS_BUILT).
 * `genKeyframes(doc)` returns a random call with the curves of ADR-0019: set_keyframe / set_effect_keyframe with every easing and
 * handles, replace_clip_keyframes in both forms, replace_effect_keyframes and set_keyframe_curve, valid most of the time and
 * sometimes refused (handles without 'bezier', a turn-back curve on opacity or a colour parameter, a range turned round, a key
 * outside its range). `gen` draws from these rows too now that W1 has built them (KEYFRAME_OPS_BUILT); createFuzz(seed,
 * { v1Replay: true }) leaves them out, so the seeded corpus without the new curves runs exactly as before (keyframe-replay.test.ts).
 * `genMulticam(doc)` returns a random call of the eight public multicam operations (ADR-0020). `gen` draws from these rows too
 * once W1 has built them (MULTICAM_OPS_BUILT).
 * `genTake(doc)` returns a random apply_take call (perform mode, ADR-0025; internal), for perform-fuzz.test.ts; `gen` never draws it.
 */
/**
 * Options of createFuzz. `v1Replay` (ADR-0019): draw no keyframe-curve rows and no multicam rows, so the seeded corpus is the one
 * recorded before the keyframe curves were built (keyframe-replay.test.ts compares the documents it makes, byte for byte).
 */
export interface FuzzOptions { v1Replay?: boolean }
export function createFuzz(seed: number, opts: FuzzOptions = {}) {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const pick = <X,>(xs: readonly X[]): X => xs[int(xs.length)]!;
  const rate = RATES[seed % RATES.length]!;
  const f = (n: number) => T.frameTime(n, rate);
  const fr = () => f(int(360));
  const dur = () => f(1 + int(120));
  let assetIds: string[] = [], vid = '', aud = '';
  /** Operations that import the fuzz assets (internal op: needs allowInternal). */
  const importOps: OpCall[] = ASSETS.map((asset, i) => ({ op: 'import_asset', args: { asset: LIFE_OPS_BUILT && LIFE_CAPTURES[i] ? { ...asset, capture: LIFE_CAPTURES[i] } : asset } }));
  /** Call once the assets exist: remembers their ids and returns the analysis/transcript set-up operations. */
  const setup = (doc: ProjectDocument): OpCall[] => {
    assetIds = Object.keys(doc.assets);
    [vid, aud] = assetIds as [string, string];
    return [
      { op: 'edit_analysis', args: { assetId: vid, kind: 'scenes', add: [T.rt(2, 1), T.rt(4, 1), T.rt(13, 2)] } },
      { op: 'edit_analysis', args: { assetId: aud, kind: 'beats', add: Array.from({ length: 12 }, (_, i) => T.rt(1 + i, 2)), bpm: 120 } },
      { op: 'set_transcript', args: { assetId: vid, language: 'he', segments: [0, 1, 2, 3].map((k) => ({ start: T.rt(k * 2, 1), duration: T.rt(2, 1), text: `מילה ${k} word`, words: [{ start: T.rt(k * 2, 1), duration: T.rt(1, 1), text: 'מילה' }, { start: T.rt(k * 2 + 1, 1), duration: T.rt(1, 1), text: `word${k}` }] })) } },
      // a region track on the video (ADR-0015), seeded by hand at its first frame
      { op: 'create_motion_track', args: { assetId: vid, kind: 'region', frame: 0, x: 5000, y: 5000, w: 2000, h: 2500, name: 'fuzz' } },
    ];
  };
  /**
   * Call after setup (it needs the transcript); internal operations, so they need allowInternal (ADR-0017). Imports derived copies
   * standing in for provider results (labelled fixtures: no provider ran): a whole-file enhanced copy of the video and a partial one,
   * and a processed copy of the music, so that replace_clip_asset is accepted and refused in a run; and a machine translation of the
   * transcript as a language format, so the format operations meet one.
   */
  const aiSetup = (doc: ProjectDocument): OpCall[] => {
    const derived = (src: string, extra: Record<string, unknown>) => ({ origin: 'derived' as const, importedAt: '2026-11-17T00:00:00Z', importedBy: 'fuzz', derived: { jobId: 'job_fuzz', capabilityId: 'fuzz.fixture', capabilityVersion: '0.0.0', graphDigest: `sha256:${'a'.repeat(64)}`, params: {}, sourceAssetIds: [src], outputName: 'out', outputRole: 'primary', encoding: 'display', provider: { id: 'fixture' }, ...extra } });
    const [v, m] = ASSETS as unknown as [typeof ASSETS[0], typeof ASSETS[1]];
    const segs = doc.transcripts?.[vid]?.segments ?? [];
    return [
      { op: 'import_asset', args: { asset: { ...v, name: 'v-enhanced.mp4', contentHash: `sha256:${'5'.repeat(64)}`, video: { ...v.video, width: 1280, height: 720 }, provenance: derived(vid, { sourceRangeStart: T.ZERO, audio: 'source-copied', frames: { sourceStartFrame: 0, sourceFrameCount: 240, sourceRate: SRC, outputRate: SRC, mapping: 'identity', heldFrames: [] } }) } } },
      { op: 'import_asset', args: { asset: { ...v, name: 'v-part.mp4', contentHash: `sha256:${'6'.repeat(64)}`, duration: T.rt(2, 1), video: { ...v.video, frameCount: 60 }, provenance: derived(vid, { sourceRangeStart: T.rt(2, 1), audio: 'source-copied' }) } } },
      { op: 'import_asset', args: { asset: { ...m, name: 'm-clean.wav', contentHash: `sha256:${'7'.repeat(64)}`, provenance: derived(aud, { sourceRangeStart: T.ZERO, audio: 'processed' }) } } },
      ...(segs.length ? [{ op: 'attach_translation', args: { baseVariantId: null, name: 'EN', language: 'en', translation: { from: 'he', to: 'en', engine: 'fixture', model: 'fixture', createdAt: '2026-11-17T00:00:00Z', createdBy: 'fuzz', sources: Object.fromEntries(segs.map((sg) => [sg.id, sha256Hex(sg.text)])) }, phraseText: Object.fromEntries(segs.map((sg, i) => [sg.id, `phrase ${i}`])), cueText: {} } }] : []),
    ];
  };
  /** Measured samples for the motion track `setup` made: source frames 1..199, mostly tracked, with lost, weak and unknown stretches. */
  const setupInternal = (doc: ProjectDocument): OpCall[] => {
    const t = Object.values(doc.motionTracks ?? {}).find((m) => m.assetId === vid);
    if (!t) return [];
    const k = 199, st = Array.from({ length: k }, (_, i) => (i % 50 >= 40 ? 3 : i % 50 >= 35 ? 2 : i % 97 === 5 ? 0 : 1));
    // measured moments of the video (ADR-0026), as the moments job attaches them: a full record (two windows, both bases, a burst)
    const moments: OpCall = { op: 'attach_moments', args: { method: 'fuzz moments', createdAt: '2026-11-18T00:00:00Z', items: [{ assetId: vid, algo: MOMENTS_ALGO, data: `sha256:${'b'.repeat(64)}`, measured: { picture: true, sound: true }, file: { motion: 18, level: -300 }, flat: false,
      windows: [{ peakFrame: 60, fromFrame: 20, toFrame: 110, basis: ['inner-motion', 'sound'], motion: 70, level: 8.5, sharp: 1.4, luma: 120, burstFrame: 64 }, { peakFrame: 190, fromFrame: 150, toFrame: 240, basis: ['inner-motion'], motion: 30, level: null, sharp: 1.1, luma: 90 }] }] } };
    return [moments, { op: 'attach_motion_track', args: { motionTrackId: t.id, from: 1, x: Array.from({ length: k }, (_, i) => 3000 + i * 20), y: Array.from({ length: k }, (_, i) => 5000 + Math.round(1500 * Math.sin(i / 15))), s: Array.from({ length: k }, (_, i) => 900 + (i % 40) * 5), q: st.map((v) => (v === 1 ? 90 : 30)), st, method: 'fuzz', params: {}, createdAt: '2026-11-17T00:00:00Z' } }];
  };
  const EFFECTS = ['blur.gaussian', 'color.grayscale', 'color.adjust', 'light.vignette', 'time.echo', 'overlay.snow'];
  /** Looks for adjustment layers; the last three are refused on an adjustment (time effect, chroma key, drop shadow). */
  const ADJUST_EFFECTS = ['color.grayscale', 'color.adjust', 'blur.gaussian', 'light.vignette', 'stylize.grain', 'overlay.confetti', 'color.sepia', 'time.echo', 'key.chroma', 'stylize.shadow'];
  const SOUND_FX = AUDIO_EFFECTS.map((e) => e.id);
  /** A small change of a sound effect's main control (its wet amount, or the width), in range most of the time and out of it sometimes. */
  /**
   * The rows of the life line (ADR-0021). Every call has arguments its operation's schema accepts (lifeline-fuzz.test.ts
   * checks that); what is refused is refused by the operation: a day that does not exist, a year out of range, a sound file in
   * an event, the last file of an event, a brace group that is not a field, a day-only date moved by an hour.
   */
  const lifeMenu = (doc: ProjectDocument): (() => OpCall)[] => {
    const lib = Object.values(doc.assets);
    const anyAsset = () => (lib.length && rnd() < 0.95 ? pick(lib).id : 'ast_none');
    const pictures = lib.filter((a) => a.kind === 'video' || a.kind === 'image');
    const picture = () => (pictures.length && rnd() < 0.9 ? pick(pictures).id : anyAsset());
    const dated = lib.filter((a) => a.capture);
    const events = Object.values(doc.events ?? {});
    const eventId = () => (events.length && rnd() < 0.9 ? pick(events).id : 'evt_none');
    const titles = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'text');
    const titleId = () => (titles.length && rnd() < 0.9 ? pick(titles).id : 'clp_none');
    const some = (from: () => string, most: number) => [...new Set(Array.from({ length: 1 + int(most) }, from))];
    return [
      () => ({ op: 'set_asset_capture', args: { assetId: anyAsset(), capture: rnd() < 0.15 ? null : { at: pick(['2024-12-25T17:30:00', '2024-12-25T21:40:00', '2024-12-26T09:00:00', '2024-12-26', '2023-04-05T19:00:00', '2021-06-01', '2024-02-29T12:00:00', '2024-02-30', '1850-06-01', '2100-12-31T23:59:59']), ...(rnd() < 0.5 ? { utcOffsetMinutes: pick([120, 180, 60, null]) } : {}), ...(rnd() < 0.2 ? { circa: rnd() < 0.8 } : {}) } } }),
      () => ({ op: 'shift_asset_captures', args: { assetIds: some(() => (dated.length && rnd() < 0.85 ? pick(dated).id : anyAsset()), 3), minutes: pick([60, -60, 1440, -2880, 90, 525600, -5256000]) } }),
      // titles with brace groups: fields, escaped braces, a group that is not a field, a brace without its pair
      () => ({ op: 'update_text', args: { clipId: titleId(), text: pick(['{date}', 'צולם ב־{date:numeric}', '{hebrewDate} · {event}', '{hebrewDate:noYear} {hebrewYear}', '{{כך}} {year}', '{date:monthYear-en} {date:long-en}', 'שלום', '{weather}', '{date:fancy}', 'a { b', '{age:per_1}']) } }),
      () => ({ op: 'set_text_fields', args: { clipId: titleId(), enabled: rnd() < 0.7 } }),
      () => ({ op: 'cluster_events', args: rnd() < 0.5 ? {} : { gapMinutes: pick([30, 240, 1440]) } }),
      () => ({ op: 'add_event', args: { assetIds: some(picture, 3), ...(rnd() < 0.5 ? { name: pick(['חנוכה אצל סבתא', 'Trip', '']) } : {}) } }),
      () => {
        const ev = events.length && rnd() < 0.9 ? pick(events) : null;
        const r = rnd();
        return { op: 'update_event', args: { eventId: ev?.id ?? 'evt_none', ...(r < 0.3 ? { name: pick(['יום הולדת', 'Party', '']) } : r < 0.55 ? { afterSunset: pick([true, false, null]) } : r < 0.75 ? { addAssetIds: some(picture, 2) } : r < 0.95 ? { removeAssetIds: ev && rnd() < 0.85 ? [pick(ev.assetIds)] : [anyAsset()] } : {}) } };
      },
      () => ({ op: 'remove_event', args: { eventId: eventId() } }),
    ];
  };
  const genLife = (doc: ProjectDocument): OpCall => pick(lifeMenu(doc))();
  /**
   * The rows of the people of a project (ADR-0021, people section). Every call has arguments its operation's schema accepts
   * (people-fuzz.test.ts checks that); what is refused is refused by the operation: a name with a brace or a colon, a name of
   * spaces, a name another person has (also in another case or with other spaces), a day that does not exist, a year out of
   * range, a person who is not there, a person a title still names. The title rows name people who exist and people who do
   * not, in titles with live fields on and off.
   */
  const peopleMenu = (doc: ProjectDocument): (() => OpCall)[] => {
    const people = Object.values(doc.people ?? {});
    const personId = () => (people.length && rnd() < 0.9 ? pick(people).id : 'per_none');
    const titles = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'text');
    const titleId = () => (titles.length && rnd() < 0.9 ? pick(titles).id : 'clp_none');
    const name = () => pick(['נועה', 'איתי', 'Noa', 'noa', '  נועה ', 'סבתא רבקה', 'סבתא  רבקה', 'a{b', 'x:y', 'p|q', '   ', 'José', 'Jose\u0301']);
    const birth = () => pick(['2020-03-10', '2018-11-02', '2024-12-25', '2020-02-29', '2021-02-30', '1850-06-01', '2100-12-31', null]);
    const form = () => pick(['m', 'f', null] as const);
    return [
      () => ({ op: 'add_person', args: { name: name(), ...(rnd() < 0.7 ? { birthDate: birth() } : {}), ...(rnd() < 0.6 ? { form: form() } : {}) } }),
      () => { const r = rnd(); return { op: 'update_person', args: { personId: personId(), ...(r < 0.4 ? { name: name() } : {}), ...(r > 0.3 && r < 0.75 ? { birthDate: birth() } : {}), ...(r > 0.6 && r < 0.97 ? { form: form() } : {}) } }; },
      () => ({ op: 'remove_person', args: { personId: personId() } }),
      // titles that name a person: by the id of one who exists, and of one who does not
      () => { const id = personId(); return { op: 'update_text', args: { clipId: titleId(), text: pick([`{name:${id}}`, `{name:${id}} {age:${id}}`, `{age:${id}:words} · {date}`, `{age:${id}:en}`, `{{${id}}}`, 'שלום']) } }; },
      () => ({ op: 'set_text_fields', args: { clipId: titleId(), enabled: rnd() < 0.7 } }),
    ];
  };
  const genPeople = (doc: ProjectDocument): OpCall => pick(peopleMenu(doc))();
  /**
   * The rows of the sequence lifecycle (ADR-0018 shorts). Lead rows (contracts pre-pass): every call has arguments its
   * operation's schema accepts; what is refused is refused by the operation: the main sequence (removed, or given a format),
   * a sequence that is not there, an odd frame, a sequence that still has clips, keys out of order or off a frame boundary,
   * an x value outside the transform's range, keys on a caption cue. W1 rows: key lists every rule accepts on every
   * property (also opacity on an adjustment, and refused off-opacity there), a rename, the removal of an empty short. A
   * marker on a short is a row of `gen` (add_marker with sequenceId). The 65th sequence is refused in packages/core/src/sequenceOps.test.ts (the fuzz never holds 64).
   */
  const sequenceMenu = (doc: ProjectDocument): (() => OpCall)[] => {
    const ids = Object.keys(doc.sequences);
    const others = ids.filter((id) => id !== doc.mainSequenceId);
    const sequenceId = () => { const r = rnd(); return r < 0.6 && others.length ? pick(others) : r < 0.85 ? doc.mainSequenceId : 'seq_none'; };
    const format = () => pick([
      { width: 720, height: 1280, fit: 'cover' as const, profileId: 'vertical-9x16', safeArea: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.12 } },
      { width: 1080, height: 1080, fit: 'contain' as const, profileId: null, safeArea: null, loudness: null },
      { width: 721, height: 1280, fit: 'cover' as const, profileId: null, safeArea: null, loudness: { target: -14, truePeak: -1 } },
    ]);
    const all = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips));
    const clipId = () => (all.length && rnd() < 0.9 ? pick(all).id : 'clp_none');
    const keys = () => {
      const n = 1 + int(6), step = 1 + int(20);
      const ks = Array.from({ length: n }, (_, i) => ({ time: T.frameTime(i * step, rate), value: Number((rnd() * 1.2 - 0.6).toFixed(3)), easing: pick(['linear', 'hold', 'ease-in-out'] as const) }));
      const r = rnd();
      if (r < 0.1 && n > 1) ks.reverse(); // out of order
      else if (r < 0.18) ks[0] = { ...ks[0]!, time: T.rt(1, 1000) }; // off a frame boundary (refused at every fuzz rate)
      else if (r < 0.24) ks[n - 1] = { ...ks[n - 1]!, value: 4.5 }; // outside the range of x
      return ks;
    };
    /** A key list every rule accepts (W1 rows): whole frames, strictly increasing, values inside the property's range, any easing. */
    const validKeys = (property: 'x' | 'y' | 'scale' | 'rotation' | 'opacity') => {
      const n = 1 + int(40);
      let frame = int(3);
      return Array.from({ length: n }, () => {
        const time = T.frameTime(frame, rate);
        frame += 1 + int(8);
        const value = property === 'scale' ? Number((0.5 + rnd() * 1.5).toFixed(4)) : property === 'opacity' ? Number(rnd().toFixed(4)) : property === 'rotation' ? Number((rnd() * 90 - 45).toFixed(2)) : Number((rnd() * 1.6 - 0.8).toFixed(5));
        return { time, value, easing: pick(['linear', 'linear', 'hold', 'ease-in', 'ease-out', 'ease-in-out'] as const) };
      });
    };
    return [
      () => ({ op: 'add_sequence', args: { name: pick(['Short 1', 'קטע קצר', 'B']), ...(rnd() < 0.7 ? { format: format() } : {}), ...(rnd() < 0.4 ? { tracks: pick(['standard', 'empty'] as const) } : {}) } }),
      // W1 rows: edits that succeed most of the time, so later steps meet sequences that hold keys and markers
      () => { const property = pick(['x', 'x', 'y', 'scale', 'rotation', 'opacity'] as const); return { op: 'replace_clip_keyframes', args: { clipId: clipId(), property, keys: validKeys(property) } }; },
      () => ({ op: 'update_sequence', args: { sequenceId: others.length ? pick(others) : sequenceId(), name: pick(['Short A', 'קטע ב', 'x']) } }),
      // an empty sequence goes without withContents; one with clips is refused without it
      () => ({ op: 'remove_sequence', args: { sequenceId: others.length ? pick(others) : 'seq_none' } }),
      () => ({ op: 'update_sequence', args: { sequenceId: sequenceId(), ...(rnd() < 0.5 ? { name: 'שם אחר' } : {}), ...(rnd() < 0.6 ? { format: rnd() < 0.3 ? null : format() } : {}) } }),
      () => ({ op: 'remove_sequence', args: { sequenceId: sequenceId(), ...(rnd() < 0.6 ? { withContents: rnd() < 0.8 } : {}) } }),
      () => ({ op: 'replace_clip_keyframes', args: { clipId: clipId(), property: pick(['x', 'x', 'y', 'scale', 'opacity'] as const), keys: rnd() < 0.15 ? null : keys(), ...(rnd() < 0.2 ? { at: T.frameTime(int(30), rate) } : {}) } }),
    ];
  };
  const genSequence = (doc: ProjectDocument): OpCall => pick(sequenceMenu(doc))();
  /** The rows of keyframe curves (ADR-0019); every call has arguments its operation's schema accepts (keyframe-fuzz.test.ts). */
  const keyframeMenu = (doc: ProjectDocument): (() => OpCall)[] => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    const clipId = () => (clips.length && rnd() < 0.95 ? pick(clips).id : 'clp_none');
    const withFx = clips.flatMap((c) => (c.effects ?? []).map((fx) => ({ clipId: c.id, fx })));
    const fxPick = () => (withFx.length && rnd() < 0.9 ? pick(withFx) : { clipId: clipId(), fx: undefined });
    const param = (type: string | undefined) => { const ps = type ? animatableParams(type) : []; return ps.length && rnd() < 0.9 ? pick(ps) : pick(['amount', 'radius', 'nope']); };
    const handles = (): [number, number, number, number] => [Number(rnd().toFixed(3)), Number((rnd() * 3 - 1).toFixed(3)), Number(rnd().toFixed(3)), Number((rnd() < 0.7 ? rnd() : rnd() * 3 - 1).toFixed(3))];
    /** An easing and, for 'bezier' (and now and then for another easing: refused), its handles. */
    const curve = () => { const easing = pick(EASINGS); return { easing, ...(easing === 'bezier' ? (rnd() < 0.92 ? { bezier: handles() } : {}) : rnd() < 0.05 ? { bezier: handles() } : {}) }; };
    const keys = (lo: number, n: number, value: () => number) => { let frame = lo; return Array.from({ length: n }, () => { const time = f(frame); frame += 1 + int(8); return { time, value: value(), ...curve() }; }); };
    const prop = () => pick(['x', 'x', 'y', 'scale', 'rotation', 'opacity'] as const);
    const val = (p: string) => () => (p === 'scale' ? Number((0.5 + rnd() * 1.5).toFixed(4)) : p === 'opacity' ? Number(rnd().toFixed(4)) : p === 'rotation' ? Number((rnd() * 90 - 45).toFixed(2)) : Number((rnd() * 1.6 - 0.8).toFixed(5)));
    const range = () => { const a = int(60), b = a + int(60); return rnd() < 0.08 ? { from: f(b + 1), to: f(a) } : { from: f(a), to: f(b) }; };
    const channel = () => { if (rnd() < 0.6 || !withFx.length) return { property: prop() }; const { fx } = pick(withFx); return { effectId: fx.id, param: param(fx.type) }; };
    /** Channels that hold keys now (transform properties and effect parameters), with their key times. */
    const keyedChannels = clips.flatMap((c) => [
      ...Object.entries(c.keyframes ?? {}).filter(([, ks]) => ks?.length).map(([property, ks]) => ({ clipId: c.id, channel: { property } as Record<string, string>, times: ks!.map((x) => x.time) })),
      ...(c.effects ?? []).flatMap((fx) => Object.entries(fx.keyframes ?? {}).filter(([, ks]) => ks?.length).map(([param, ks]) => ({ clipId: c.id, channel: { effectId: fx.id, param } as Record<string, string>, times: ks.map((x) => x.time) }))),
    ]);
    const rows: (() => OpCall)[] = [
      () => ({ op: 'set_keyframe', args: { clipId: clipId(), property: prop(), time: f(int(90)), value: Number((rnd() * 0.8 + 0.1).toFixed(3)), ...(rnd() < 0.85 ? curve() : {}) } }),
      () => { const { clipId: id, fx } = fxPick(); return { op: 'set_effect_keyframe', args: { clipId: id, effectId: fx?.id ?? 'fx_none', param: param(fx?.type), time: f(int(90)), value: Number((rnd() * 4).toFixed(2)), ...(rnd() < 0.85 ? curve() : {}) } }; },
      () => { const p = prop(); return { op: 'replace_clip_keyframes', args: { clipId: clipId(), property: p, keys: keys(int(3), 1 + int(20), val(p)) } }; },
      () => { const p = prop(), r = range(); return { op: 'replace_clip_keyframes', args: { clipId: clipId(), property: p, ...r, keys: rnd() < 0.2 ? null : keys(T.frameIndexAt(r.from, rate) + (rnd() < 0.1 ? -3 : 0), 1 + int(6), val(p)) } }; },
      () => { const { clipId: id, fx } = fxPick(), r = rnd() < 0.5 ? range() : null; return { op: 'replace_effect_keyframes', args: { clipId: id, effectId: fx?.id ?? 'fx_none', param: param(fx?.type), keys: rnd() < 0.15 ? null : keys(r ? T.frameIndexAt(r.from, rate) : int(3), 1 + int(10), () => Number((rnd() * 4).toFixed(2))), ...(r ?? {}), ...(rnd() < 0.2 ? { at: f(int(30)) } : {}) } }; },
      () => {
        // most calls aim at channels that have keys and at times that are keys (else the op answers noKeysAtTimes);
        // the rest are blind, so the refusals stay exercised too
        const k = keyedChannels.length && rnd() < 0.8 ? pick(keyedChannels) : null;
        if (!k) return { op: 'set_keyframe_curve', args: { clipId: clipId(), channels: Array.from({ length: 1 + int(3) }, channel), times: Array.from({ length: 1 + int(4) }, () => f(int(60))), side: pick(['after', 'before', 'both'] as const), ...curve() } };
        const same = keyedChannels.filter((x) => x.clipId === k.clipId);
        const chans = [k, ...(rnd() < 0.3 ? [pick(same)] : [])];
        const times = Array.from({ length: 1 + int(3) }, () => (rnd() < 0.85 ? pick(pick(chans).times) : f(int(60))));
        return { op: 'set_keyframe_curve', args: { clipId: k.clipId, channels: chans.map((x) => x.channel), times, side: pick(['after', 'before', 'both'] as const), ...curve() } };
      },
    ];
    // set_keyframe_curve needs keys to be there first: once some are, it gets a second draw
    return keyedChannels.length ? [...rows, rows[rows.length - 1]!] : rows;
  };
  const genKeyframes = (doc: ProjectDocument): OpCall => pick(keyframeMenu(doc))();
  /**
   * Multicam (ADR-0020): groups of the fuzz files (the two videos and the sound file), hand syncs (sample-aligned offsets,
   * nudges by a frame or a millisecond, anchors with drift, clears; some refused: the reference, off-sample, too much drift),
   * looks, programs laid on new tracks or a new sequence, switches at frames and group times (some at the same frame, some
   * past the end), detach and removal. Ids that do not exist now and then.
   */
  const multicamMenu = (doc: ProjectDocument): (() => OpCall)[] => {
    const groups = Object.values(doc.multicam ?? {});
    const g = () => (groups.length && rnd() < 0.9 ? pick(groups) : null);
    const groupId = () => g()?.id ?? 'mcg_none';
    const angleOf = (x: ReturnType<typeof g>, kind?: 'picture' | 'sound') => { const as = (x?.angles ?? []).filter((a) => !kind || a.kind === kind); return as.length && rnd() < 0.9 ? pick(as).id : 'ang_none'; };
    // W1: most draws name an angle the call can work on (a synced camera to lay or cut to; a file other than the reference to sync), so the
    // chain create → sync → place → switch is reached within a run; the rest still draw any angle, unknown ids included
    const placedPicture = (x: ReturnType<typeof g>, p = 0.85) => { const as = (x?.angles ?? []).filter((a) => a.kind === 'picture' && a.pieces.some((pc) => pc.anchors.length)); return as.length && rnd() < p ? pick(as).id : angleOf(x, 'picture'); };
    const syncable = (x: ReturnType<typeof g>) => { const as = (x?.angles ?? []).filter((a) => a.id !== x?.referenceAngleId); return as.length && rnd() < 0.85 ? pick(as).id : angleOf(x); };
    const sr = 48000;
    const samples = (n: number) => T.rt(n, sr);
    const tagged = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips.filter((c) => c.type === 'media' && c.multicam).map((c) => c.id)));
    const late = assetIds[3] ?? vid;
    const taggedPictures = Object.values(doc.sequences).flatMap((sq) => sq.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips.flatMap((c) => (c.type === 'media' && c.multicam ? [{ id: c.id, ...c.multicam }] : []))));
    const programGroups = groups.filter((x) => Object.values(doc.sequences).some((sq) => sq.tracks.some((t) => t.kind === 'video' && t.clips.some((c) => c.type === 'media' && c.multicam?.groupId === x.id))));
    const rows: (() => OpCall)[] = [
      () => ({ op: 'create_multicam', args: { angles: rnd() < 0.1 ? [{ assetIds: [vid] }, { assetIds: [vid] }] : [{ assetIds: [aud] }, { assetIds: [vid] }, ...(rnd() < 0.6 ? [{ assetIds: [late], ...(rnd() < 0.3 ? { label: 'מצלמה צד' } : {}) }] : []), ...(rnd() < 0.05 ? [{ assetIds: [vid] }] : [])], ...(rnd() < 0.2 ? { referenceAngleIndex: int(3) } : {}), ...(rnd() < 0.3 ? { name: 'פודקאסט' } : {}) } }),
      () => {
        const x = g(); const pieceIndex = rnd() < 0.9 ? 0 : 1 + int(2);
        const form = rnd() < 0.4 ? 0 : int(5);
        const a = form === 0 ? { offset: samples(int(sr * 4) - sr) } : form === 1 ? { nudge: rnd() < 0.5 ? T.frameTime(rnd() < 0.5 ? 1 : -1, rate) : T.rt(rnd() < 0.5 ? 1 : -1, 1000) }
          : form === 2 ? { anchors: [{ group: samples(int(sr)), source: T.ZERO }, { group: samples(sr * 6 + int(600) - 300), source: samples(sr * 6) }] } : form === 3 ? { clear: true as const } : { offset: T.rt(1, 96000) };
        return { op: 'set_multicam_sync', args: { groupId: x?.id ?? 'mcg_none', angleId: syncable(x), pieceIndex, ...a } };
      },
      () => { const x = g(); return { op: 'update_multicam', args: { groupId: x?.id ?? 'mcg_none', ...(rnd() < 0.4 ? { name: 'ראיון' } : {}), ...(rnd() < 0.4 ? { wideAngleId: rnd() < 0.2 ? null : angleOf(x, 'picture') } : {}), ...(rnd() < 0.4 ? { speakers: [{ label: 'דוברת', micAngleId: angleOf(x, 'sound'), channel: rnd() < 0.5 ? null : int(2), shotAngleId: rnd() < 0.3 ? null : angleOf(x, 'picture') }] } : {}) } }; },
      () => {
        // most draws take the look of a segment of a program, from its own group and angle
        const seg = taggedPictures.length && rnd() < 0.7 ? pick(taggedPictures) : null;
        if (seg) return { op: 'set_angle_look', args: { groupId: seg.groupId, angleId: seg.angleId, fromClipId: seg.id, ...(rnd() < 0.4 ? { apply: pick(['unedited', 'all', 'none'] as const) } : {}) } };
        const x = g(); return { op: 'set_angle_look', args: { groupId: x?.id ?? 'mcg_none', angleId: angleOf(x, 'picture'), ...(rnd() < 0.3 ? { clear: true as const } : { fromClipId: tagged.length && rnd() < 0.9 ? pick(tagged) : 'clp_none' }), ...(rnd() < 0.4 ? { apply: pick(['unedited', 'all', 'none'] as const) } : {}) } };
      },
      () => { const x = g(); return { op: 'place_multicam', args: { groupId: x?.id ?? 'mcg_none', at: T.frameTime(int(120), rate), angleId: placedPicture(x), ...(rnd() < 0.3 ? { range: { from: samples(int(sr * 2)), to: samples(sr * 2 + int(sr * 4)) } } : {}), ...(rnd() < 0.2 ? { newSequence: { name: 'תוכנית' } } : {}), ...(rnd() < 0.2 ? { fill: rnd() < 0.5 } : {}) } }; },
      () => {
        const x = programGroups.length && rnd() < 0.85 ? pick(programGroups) : g(); const k = 1 + int(4);
        const cuts = Array.from({ length: k }, () => (rnd() < 0.5 ? { at: T.frameTime(int(260), rate), angleId: placedPicture(x, 0.95) } : { groupTime: samples(int(sr * 9)), angleId: placedPicture(x, 0.95) }));
        return { op: 'switch_angles', args: { groupId: x?.id ?? 'mcg_none', cuts, ...(rnd() < 0.3 ? { until: { at: T.frameTime(int(300), rate) } } : {}), ...(rnd() < 0.5 ? { coverage: pick(['refuse', 'clip'] as const) } : {}), ...(rnd() < 0.2 ? { heal: false } : {}) } };
      },
      () => ({ op: 'detach_from_multicam', args: { clipIds: tagged.length && rnd() < 0.9 ? [pick(tagged)] : ['clp_none'] } }),
      () => ({ op: 'remove_multicam', args: { groupId: rnd() < 0.4 ? groupId() : 'mcg_none', ...(rnd() < 0.6 ? { detach: true } : {}) } }),
    ];
    // the chain create → sync → place → switch gets more draws once its previous link is there, so a run reaches the end of it
    const unsynced = groups.some((x) => x.angles.some((a) => a.id !== x.referenceAngleId && !a.pieces.some((pc) => pc.anchors.length)));
    const placed = groups.some((x) => x.angles.some((a) => a.kind === 'picture' && a.pieces.some((pc) => pc.anchors.length)));
    const [create, sync, , look, place, cut, detach] = rows as (() => OpCall)[] as [() => OpCall, () => OpCall, () => OpCall, () => OpCall, () => OpCall, () => OpCall, () => OpCall];
    return [...rows, ...(groups.length ? [] : [create]), ...(unsynced ? [sync, sync, sync] : []), ...(placed && !programGroups.length ? [place, place, place, place] : []), ...(programGroups.length ? [cut, cut, cut, cut, cut, cut, look, detach, detach, detach] : [])];
  };
  const genMulticam = (doc: ProjectDocument): OpCall => pick(multicamMenu(doc))();
  const soundParams = (type: string) => (type === 'utility.width' ? { stereoWidth: Number((rnd() * 2).toFixed(2)) } : { amount: rnd() < 0.1 ? 3 : Number(rnd().toFixed(2)) });

  const gen = (doc: ProjectDocument): OpCall => {
    const seq = Object.values(doc.sequences)[0]!;
    const tracks = seq.tracks;
    const clips = tracks.flatMap((t) => t.clips.map((c) => ({ c, t })));
    const any = () => (clips.length ? pick(clips).c.id : 'clp_none');
    const media = clips.filter((x) => x.c.type === 'media');
    const mediaId = () => (media.length ? pick(media).c.id : any());
    const audioClips = clips.filter((x) => x.t.kind === 'audio');
    /**
     * A detached picture and sound (or two pictures) that still cover the same stretch, neither a freeze, at the same speed and
     * direction: the clips link_clips accepts. Such pairs are rare (an unlink, or a still laid over the music by the first
     * add_clip row, makes one; most other edits break it), so the link row links one whenever it exists and the unlink row
     * now and then does too. Left to chance, link_clips was never accepted in 60 seeds once the people rows joined the menu.
     */
    const linkablePair = (): [string, string] | null => {
      const sp = (c: { speed?: { num: number; den: number } | null }) => (c.speed ? c.speed.num / c.speed.den : 1);
      const free = tracks.flatMap((t) => t.clips.flatMap((c) => (c.type === 'media' && !c.linkGroupId && !c.freeze ? [{ c, t: t.id }] : [])));
      for (const x of free) { const y = free.find((z) => z.t !== x.t && T.eq(z.c.start, x.c.start) && T.eq(z.c.duration, x.c.duration) && sp(z.c) === sp(x.c) && !!z.c.reverse === !!x.c.reverse); if (y) return [x.c.id, y.c.id]; }
      return null;
    };
    const audioId = () => (audioClips.length ? pick(audioClips).c.id : any());
    const videoClips = clips.filter((x) => x.t.kind === 'video');
    const videoId = () => (videoClips.length ? pick(videoClips).c.id : any());
    const cues = clips.filter((x) => x.c.type === 'caption');
    const cueId = () => (cues.length ? pick(cues).c.id : any());
    const withFx = clips.filter((x) => x.c.effects?.length);
    const markers = Object.keys(doc.markers ?? {});
    const variants = Object.keys(doc.variants ?? {});
    const trackId = () => (tracks.length ? pick(tracks).id : 'trk_none'); // a session may have removed every track
    const audioTracks = tracks.filter((t) => t.kind === 'audio');
    const local = () => f(int(90));
    /** A frame that matters: an edge of or a point inside an existing clip half the time, anywhere otherwise. */
    const at = () => { if (!clips.length || rnd() < 0.4) return fr(); const c = pick(clips).c; const a0 = T.frameIndexAt(c.start, rate), len = Math.max(1, T.frameIndexAt(c.duration, rate)); return f(a0 + pick([0, len, int(len), int(len), int(len)])); };
    /** An existing transform keyframe, when there is one. */
    const keyed = clips.flatMap((x) => Object.entries(x.c.keyframes ?? {}).flatMap(([p, ks]) => (ks ?? []).map((k) => ({ clipId: x.c.id, property: p, time: k.time }))));
    // Situations some operations need, so they are not refused almost every time:
    /** clips that start exactly where another clip on the same track ends (transitions, crossfades) */
    const touching = clips.filter((x) => x.t.clips.some((o) => o.id !== x.c.id && T.eq(T.add(o.start, o.duration), x.c.start)));
    const touchingAudio = touching.filter((x) => x.t.kind === 'audio');
    const touchingVideo = touching.filter((x) => x.t.kind === 'video');
    /** real video clips (not stills, not holds) and clips of the asset that has scene analysis and a transcript */
    const movingVideo = videoClips.filter((x) => x.c.type === 'media' && !x.c.freeze && doc.assets[x.c.assetId]?.kind === 'video');
    const ofVid = movingVideo.filter((x) => x.c.type === 'media' && x.c.assetId === vid);
    const volumeKeyed = audioClips.filter((x) => x.c.type === 'media' && x.c.volume?.length);
    const fxPick = () => { const x = withFx.length ? pick(withFx).c : null; const fx = x?.effects?.length ? pick(x.effects) : undefined; return { clipId: x?.id ?? any(), fx }; };
    /** sound clips that carry sound effects, and one of their effects */
    const withSoundFx = audioClips.filter((x) => x.c.type === 'media' && x.c.audioFx?.length);
    const soundFxPick = () => { const x = withSoundFx.length && rnd() < 0.9 ? pick(withSoundFx).c : null; const fx = x?.type === 'media' && x.audioFx?.length ? pick(x.audioFx) : undefined; return { clipId: x?.id ?? audioId(), fx }; };
    /** a sound clip or, a third of the time, a picture (resolves to its linked sound) or any clip at all (refused) */
    const soundTarget = () => (rnd() < 0.67 ? audioId() : rnd() < 0.7 ? videoId() : any());
    const wordList = Object.values(doc.transcripts ?? {}).flatMap((t) => t.segments.flatMap((sg) => (sg.words ?? []).map((w) => w.id)));
    const words = Object.values(doc.transcripts ?? {}).flatMap((t) => t.segments.flatMap((s) => (s.words ?? []).map((w) => w.id)));
    const derivedAssets = Object.values(doc.assets).filter((x) => x.provenance.derived);
    // motion tracking (ADR-0015): tracks, clips that can follow one, and video clips that can carry privacy regions
    const motionTracks = Object.values(doc.motionTracks ?? {});
    const mtId = () => (motionTracks.length && rnd() < 0.9 ? pick(motionTracks).id : 'mtk_none');
    const videoTracks = tracks.filter((t) => t.kind === 'video');
    const followers = clips.filter((x) => x.c.type === 'text' || x.c.type === 'drawn' || (x.c.type === 'media' && x.t.kind === 'video'));
    const adjusts = clips.filter((x) => x.c.type === 'adjustment');
    const adjustId = () => (adjusts.length && rnd() < 0.9 ? pick(adjusts).c.id : any());
    const menu: (() => OpCall)[] = [
      // ADR-0017: a derived copy in place of a clip's file; mostly a copy made from the clip's own file, sometimes any copy or file (refused)
      () => {
        const x = media.length ? pick(media).c : null;
        const made = x?.type === 'media' ? derivedAssets.filter((a) => a.provenance.derived!.sourceAssetIds.includes(x.assetId)) : [];
        const assetId = made.length && rnd() < 0.85 ? pick(made).id : derivedAssets.length && rnd() < 0.8 ? pick(derivedAssets).id : pick(assetIds);
        return { op: 'replace_clip_asset', args: { clipId: x?.id ?? any(), assetId } };
      },
      () => {
        // now and then the still picture over exactly the stretch of a sound clip that has no picture (the music): a pair that
        // link_clips can link; without it such pairs came about only by chance and link_clips went whole runs without one
        const lone = audioClips.filter((x) => x.c.type === 'media' && !x.c.linkGroupId && !x.c.reverse && (!x.c.speed || x.c.speed.num === x.c.speed.den));
        const still = assetIds.find((id) => doc.assets[id]?.kind === 'image');
        if (lone.length && still && rnd() < 0.5) { const x = pick(lone).c; return { op: 'add_clip', args: { assetId: still, start: x.start, duration: x.duration } }; }
        return { op: 'add_clip', args: { assetId: pick(assetIds), start: fr(), ...(rnd() < 0.5 ? { duration: dur() } : {}), ...(rnd() < 0.3 ? { sourceIn: T.frameTime(int(120), SRC) } : {}) } };
      },
      () => ({ op: 'add_clip', args: { assetId: pick(assetIds), start: fr(), trackId: trackId() } }),
      () => { const x = media.length ? pick(media) : null; return { op: 'add_clip', args: { assetId: x && x.c.type === 'media' ? x.c.assetId : pick(assetIds), start: x ? T.add(x.c.start, x.c.duration) : fr(), ...(x ? { trackId: x.t.id } : {}), duration: f(10 + int(60)), sourceIn: T.frameTime(int(60), SRC) } }; },
      () => ({ op: 'add_text', args: { text: pick(['שלום', 'Hello עולם 123', 'בְּרֵאשִׁית']), start: fr(), duration: dur() } }),
      // a finished title in one step (ADR-0022): a text style, an animation and live fields with the add; an unknown style or a
      // text that is not fields refuses the whole add
      () => ({ op: 'add_text', args: {
        text: pick(['נר 3 של חנוכה', 'בן 7', '{hebrewDate}', 'חנוכה שמח {{כן}}', '{weather}']), start: fr(), duration: dur(),
        ...(rnd() < 0.7 ? { presetId: pick(['clean-white', 'neon-tube-pink', 'gradient-gold', 'no-such-style']) } : {}),
        ...(rnd() < 0.5 ? { style: { sizeFrac: pick([0.05, 0.1]) } } : {}),
        ...(rnd() < 0.5 ? { animation: { by: pick(['letter', 'word'] as const), in: pick(['rise', 'pop', null] as const), out: pick(['fade', null] as const), loop: null, inFrames: 1 + int(20), outFrames: 1 + int(20) } } : {}),
        ...(rnd() < 0.4 ? { fields: true as const } : {}),
      } }),
      () => ({ op: 'add_track', args: { kind: pick(['video', 'audio', 'text', 'adjustment'] as const) } }),
      () => ({ op: 'move_clip', args: { clipId: any(), start: fr(), ...(rnd() < 0.2 ? { trackId: trackId() } : {}) } }),
      () => ({ op: 'move_clips', args: { clipIds: [any(), any()], delta: f(int(121) - 60) } }),
      () => ({ op: 'trim_clip', args: { clipId: any(), edge: pick(['start', 'end'] as const), to: at() } }),
      () => { const x = clips.length ? pick(clips).c : null; const len = x ? Math.max(2, T.frameIndexAt(x.duration, rate)) : 2; return { op: 'split_clip', args: { clipId: x?.id ?? 'clp_none', at: x && rnd() < 0.8 ? f(T.frameIndexAt(x.start, rate) + 1 + int(len - 1)) : fr() } }; },
      () => ({ op: 'delete_clip', args: { clipId: any(), ...(rnd() < 0.2 ? { includeLinked: false } : {}) } }),
      () => ({ op: 'duplicate_clips', args: { clipIds: [any()], ...(rnd() < 0.5 ? { at: fr() } : {}) } }),
      () => { const a = int(300); return { op: 'cut_range', args: { start: f(a), end: f(a + 1 + int(60)), ...(rnd() < 0.3 ? { ripple: false } : {}) } }; },
      () => ({ op: 'set_clip_speed', args: { clipId: mediaId(), speed: pick([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3.337, 8]) } }),
      () => { const x = movingVideo.length ? pick(movingVideo).c : videoClips.length ? pick(videoClips).c : null; return { op: 'freeze_frame', args: { clipId: x?.id ?? 'clp_none', at: x && rnd() < 0.8 ? f(T.frameIndexAt(x.start, rate) + int(Math.max(1, T.frameIndexAt(x.duration, rate)))) : fr(), duration: f(1 + int(45)) } }; },
      () => ({ op: 'set_clip_fades', args: { clipId: audioId(), fadeIn: T.rt(int(1500), 1000), fadeOut: T.rt(int(1500), 1000) } }),
      () => ({ op: 'set_audio_crossfade', args: { clipId: touchingAudio.length && rnd() < 0.85 ? pick(touchingAudio).c.id : audioId(), duration: f(int(rnd() < 0.7 ? 12 : 40)) } }),
      () => ({ op: 'set_clip_gain', args: { clipId: mediaId(), gain: Number((rnd() * 2).toFixed(2)) } }),
      () => ({ op: 'set_volume_keyframe', args: { clipId: audioId(), time: local(), value: Number((rnd() * 2).toFixed(2)) } }),
      () => { const x = volumeKeyed.length && rnd() < 0.8 ? pick(volumeKeyed).c : null; return { op: 'delete_volume_keyframe', args: { clipId: x?.id ?? audioId(), ...(rnd() < 0.6 ? { time: x && x.type === 'media' && x.volume ? pick(x.volume).time : local() } : {}) } }; },
      () => ({ op: 'set_keyframe', args: { clipId: any(), property: pick(['x', 'y', 'scale', 'rotation', 'opacity'] as const), time: local(), value: Number((rnd() * 0.8 + 0.1).toFixed(3)), easing: pick(['linear', 'hold', 'ease-in', 'ease-out', 'ease-in-out'] as const) } }),
      () => (keyed.length && rnd() < 0.8 ? { op: 'delete_keyframe', args: pick(keyed) } : { op: 'delete_keyframe', args: { clipId: any(), property: pick(['x', 'y', 'scale', 'rotation', 'opacity'] as const), time: local() } }),
      () => ({ op: 'clear_keyframes', args: { clipId: any() } }),
      () => ({ op: 'set_clip_transform', args: { clipId: any(), transform: { x: Number((rnd() - 0.5).toFixed(3)), scale: Number((0.2 + rnd() * 2).toFixed(3)) } } }),
      () => ({ op: 'animate_clip', args: { clipId: any(), in: pick(['none', 'fade', 'pop', 'slide-up', 'slide-down'] as const), out: pick(['none', 'fade', 'pop'] as const), inFrames: 1 + int(30), outFrames: 1 + int(30) } }),
      () => ({ op: 'add_effect', args: { clipId: any(), type: pick(EFFECTS) } }),
      () => ({ op: 'add_effect', args: { clipId: videoClips.length ? pick(videoClips).c.id : any(), type: pick(EFFECTS) } }),
      () => { const { clipId, fx } = fxPick(); return { op: 'update_effect', args: { clipId, effectId: fx?.id ?? 'fx_none', enabled: rnd() < 0.5, ...(rnd() < 0.3 ? { index: 0 } : {}) } }; },
      () => { const { clipId, fx } = fxPick(); const params = fx ? animatableParams(fx.type) : []; return { op: 'set_effect_keyframe', args: { clipId, effectId: fx?.id ?? 'fx_none', param: params.length ? pick(params) : 'amount', time: local(), value: Number((rnd() * 0.1).toFixed(3)) } }; },
      () => { const { clipId, fx } = fxPick(); const params = fx ? animatableParams(fx.type) : []; return { op: 'set_effect_keyframe', args: { clipId, effectId: fx?.id ?? 'fx_none', param: params.length ? pick(params) : 'amount', time: local(), value: Number((rnd() * 0.1).toFixed(3)) } }; }, // twice: keys must exist often enough for delete_effect_keyframe to be accepted in a run
      () => {
        // prefer an effect that has keys (when the project has one), so this is not refused almost every time
        const keyed = withFx.flatMap((x) => (x.c.effects ?? []).filter((e) => e.keyframes && Object.keys(e.keyframes).length).map((fx) => ({ clipId: x.c.id, fx })));
        const { clipId, fx } = keyed.length ? pick(keyed) : fxPick();
        const keys = Object.entries(fx?.keyframes ?? {}).flatMap(([p, ks]) => ks.map((k) => ({ param: p, time: k.time }))); const k = keys.length ? pick(keys) : { param: 'amount', time: local() };
        return { op: 'delete_effect_keyframe', args: { clipId, effectId: fx?.id ?? 'fx_none', ...k } };
      },
      () => { const { clipId, fx } = fxPick(); return { op: 'remove_effect', args: { clipId, effectId: fx?.id ?? 'fx_none' } }; },
      () => ({ op: 'set_clip_blend', args: { clipId: any(), mode: pick(['normal', 'multiply', 'screen', 'overlay', 'soft-light'] as const) } }),
      () => ({ op: 'set_clip_mask', args: { clipId: mediaId(), mask: rnd() < 0.3 ? null : { shape: pick(['rect', 'ellipse'] as const), x: 0, y: 0, width: 0.6, height: 0.5, feather: 0.05, invert: rnd() < 0.3 } } }),
      () => ({ op: 'set_transition', args: { clipId: touchingVideo.length && rnd() < 0.85 ? pick(touchingVideo).c.id : videoId(), type: rnd() < 0.2 ? null : pick(['cross-dissolve', 'dip-to-black', 'wipe-left', 'slide-left']), frames: 1 + int(30) } }),
      // transition options (ADR-0012): real types with and without colour and seed, then options on clips that carry a transition
      () => ({ op: 'set_transition', args: { clipId: touchingVideo.length && rnd() < 0.85 ? pick(touchingVideo).c.id : videoId(), type: pick(['dissolve', 'slices-h', 'shape-heart', 'film-burn', 'punch-in']), frames: 1 + int(20) } }),
      // a transition that makes room for itself (audit 2026-12-02, lead decision D7): trims the previous clip's end and closes up
      ...(opts.v1Replay ? [] : [() => ({ op: 'set_transition', args: { clipId: touchingVideo.length && rnd() < 0.9 ? pick(touchingVideo).c.id : videoId(), type: pick(['dissolve', 'dip-to-black', 'wipe-left'] as const), frames: 1 + int(40), makeRoom: true } })]),
      () => {
        // aim at what the transition allows (ADR-0012): beat lock on 3+ frames, colour and seed only where the type declares them;
        // velocity needs source handles, so it is often refused, and that refusal is exercised too
        const withTr = videoClips.filter((x) => x.c.type === 'media' && !!x.c.transition);
        const target = withTr.length && rnd() < 0.9 ? pick(withTr).c : null;
        const tr = target && target.type === 'media' ? target.transition : undefined;
        const options: readonly string[] = (tr && transitionDef(tr.type)?.options) || [];
        const r = rnd();
        const args: Record<string, unknown> = { clipId: target ? target.id : videoId() };
        if (r < 0.35) args.sync = tr && tr.frames < 3 && rnd() < 0.8 ? null : rnd() < 0.85 ? 'beat' : null;
        else if (r < 0.6) args.velocity = rnd() < 0.3 ? null : pick([2, 3, 4] as const);
        else if (r < 0.8) args.color = options.includes('color') || rnd() < 0.15 ? (rnd() < 0.2 ? null : '#3DE0C8') : null;
        else args.seed = options.includes('seed') || rnd() < 0.15 ? (rnd() < 0.2 ? null : int(10000)) : null;
        return { op: 'set_transition_options', args };
      },
      () => ({ op: 'add_marker', args: { time: at(), label: pick(['', 'note', 'סמן']) } }),
      () => ({ op: 'update_marker', args: { markerId: markers.length ? pick(markers) : 'mrk_none', time: fr(), color: pick(['blue', 'green', 'yellow', 'red', 'purple'] as const) } }),
      () => { const t = tracks.length ? pick(tracks) : { id: 'trk_none', kind: 'video' as const }; return { op: 'update_track', args: { trackId: t.id, ...(rnd() < 0.4 ? { locked: rnd() < 0.25 } : rnd() < 0.5 ? (t.kind === 'audio' || rnd() < 0.1 ? { muted: rnd() < 0.4 } : { hidden: rnd() < 0.4 }) : { name: pick(['A', 'רצועה', 'B-roll']) }) } }; },
      () => ({ op: 'set_project_format', args: pick([{ background: '#203040' }, { fit: pick(['contain', 'cover'] as const) }, { width: 640, height: 360 }, { width: 641 }]) }),
      () => ({ op: 'set_asset_colour', args: { assetId: pick(assetIds), readAs: pick(['auto', 'bt601'] as const) } }),
      () => ({ op: 'rename_asset', args: { assetId: pick(assetIds), name: pick(['a.mp4', 'קובץ', 'x']) } }),
      () => ({ op: 'remove_asset', args: { assetId: pick(assetIds) } }),
      () => ({ op: 'move_track', args: { trackId: trackId(), toIndex: int(tracks.length + 1) } }),
      () => ({ op: 'remove_track', args: { trackId: trackId() } }),
      () => ({ op: 'speed_ramp', args: { clipId: any(), from: pick([0.5, 1, 2]), to: pick([0.25, 1, 3]), steps: 2 + int(5) } }),
      () => {
        // prefer an unlinked sound clip on a sound track (the only kind fit_music accepts); otherwise any clip, to exercise the refusals
        const sounds = tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips.filter((c) => c.type === 'media' && !c.linkGroupId && !c.reverse));
        return { op: 'fit_music', args: { clipId: sounds.length && rnd() < 0.8 ? pick(sounds).id : any(), ...(rnd() < 0.3 ? { to: fr() } : {}) } };
      },
      () => {
        // a pair that can really be linked whenever one exists (see linkablePair); otherwise any two clips, for the refusals
        const pair = linkablePair();
        if (pair) return { op: 'link_clips', args: { clipIds: pair } };
        return { op: 'link_clips', args: { clipIds: [any(), any()] } };
      },
      () => { const pair = linkablePair(); return pair && rnd() < 0.5 ? { op: 'link_clips', args: { clipIds: pair } } : { op: 'unlink_clip', args: { clipId: any() } }; },
      () => ({ op: 'set_clip_reverse', args: { clipId: any(), reverse: rnd() < 0.75 } }),
      () => ({ op: 'set_clip_pitch', args: { clipId: any(), keepPitch: rnd() < 0.7 } }),
      () => { const a0 = int(40), b0 = a0 + int(60); return { op: 'draw_volume', args: { clipId: audioClips.length && rnd() < 0.9 ? pick(audioClips).c.id : any(), from: f(a0), to: f(b0), keys: Array.from({ length: int(5) }, (_, i) => ({ time: f(Math.min(b0, a0 + i * 7)), value: Number((rnd() * 2).toFixed(2)), ...(rnd() < 0.3 ? { curve: 'smooth' as const } : {}) })).filter((k, i, all) => i === 0 || !T.eq(all[i - 1]!.time, k.time)) } }; },
      () => ({ op: 'set_clip_speed_ramp', args: { clipId: any(), from: pick([0.5, 1, 1.5, 2]), to: pick([0.25, 0.75, 1, 3]), ...(rnd() < 0.4 ? { curve: 'smooth' as const } : {}) } }),
      () => ({ op: 'slip_clip', args: { clipId: any(), by: rnd() < 0.5 ? f(1 + int(40)) : T.sub(T.ZERO, f(1 + int(40))), ...(rnd() < 0.2 ? { includeLinked: false } : {}) } }),
      () => ({ op: 'close_gaps', args: rnd() < 0.7 ? {} : { from: f(int(200)), to: f(200 + int(300)) } }),
      () => ({ op: 'insert_gap', args: { at: f(int(400)), duration: rnd() < 0.1 ? f(0) : f(1 + int(90)) } }),
      () => ({ op: 'remove_marker', args: { markerId: markers.length ? pick(markers) : 'mrk_none' } }),
      () => ({ op: 'add_variant', args: pick([{ profileId: 'vertical-9x16' }, { width: 360, height: 360, name: 'sq' }, { width: 361, height: 640 }]) }),
      () => ({ op: 'set_variant_override', args: { variantId: variants.length ? pick(variants) : 'var_none', clipId: any(), ...(rnd() < 0.5 ? { transform: rnd() < 0.15 ? null : { x: Number((rnd() - 0.5).toFixed(2)), scale: 1.3 } } : rnd() < 0.5 ? { hidden: rnd() < 0.7 } : { text: rnd() < 0.2 ? null : 'קצר short', textStyle: rnd() < 0.2 ? null : { sizeFrac: 0.1 } }) } }),
      () => { const segs = Object.values(doc.transcripts ?? {}).flatMap((t) => t.segments.map((sg) => ({ assetId: t.assetId, segmentId: sg.id }))); const sg = segs.length && rnd() < 0.9 ? pick(segs) : { assetId: 'ast_none', segmentId: 'seg_none' };
        return { op: 'set_variant_phrase_text', args: { variantId: variants.length ? pick(variants) : 'var_none', ...sg, text: rnd() < 0.25 ? null : 'קצר short' } }; },
      () => ({ op: 'update_variant', args: { variantId: variants.length ? pick(variants) : 'var_none', ...(rnd() < 0.5 ? { captionStyle: rnd() < 0.3 ? null : { sizeFrac: 0.08, position: 'top' } } : { fit: pick(['contain', 'cover'] as const) }) } }),
      () => ({ op: 'remove_variant', args: { variantId: variants.length ? pick(variants) : 'var_none' } }),
      () => ({ op: 'add_caption_track', args: { mode: pick(['manual', 'transcript'] as const) } }),
      // owner report 2026-12-01: the duplicate caption lanes merged in one step (the setup makes one copy; afterwards it is refused: nothing to merge).
      // Not in the v1 corpus (keyframe-replay, ripple-delete-golden): a new row there shifts every later draw of the seeded run.
      ...(opts.v1Replay ? [] : [() => ({ op: 'remove_duplicate_caption_tracks', args: rnd() < 0.1 ? { sequenceId: 'seq_none' } : {} })]),
      // a transcript phrase retimed in source time (journey audit round 3): inside its room, over a neighbour or the file's end (refused),
      // or a phrase that is not there. Not in the v1 corpus (keyframe-replay, ripple-delete-golden).
      ...(opts.v1Replay || !RETIME_PHRASE_BUILT ? [] : [() => {
        const segs = Object.values(doc.transcripts ?? {}).flatMap((t) => t.segments.map((sg) => ({ assetId: t.assetId, sg })));
        const one = segs.length && rnd() < 0.9 ? pick(segs) : null;
        const shift = T.rt(Math.round((rnd() - 0.5) * 1000), 1000), stretch = T.rt(Math.round((0.5 + rnd()) * 1000), 1000);
        return one ? { op: 'retime_transcript_phrase', args: { assetId: one.assetId, segmentId: one.sg.id, start: T.add(one.sg.start, shift), duration: T.add(stretch, T.rt(Math.round(rnd() * 1000), 1000)) } }
          : { op: 'retime_transcript_phrase', args: { assetId: 'ast_none', segmentId: 'seg_none', start: T.ZERO, duration: T.rt(1, 1) } };
      }]),
      // per-caption style (owner 2026-12-01): one caption's own fields (a cue clip, or a transcript phrase of a transcript track),
      // sometimes an empty style, a wrong caption or a track that is not a caption track (refused); and the reset of one caption,
      // some fields or every caption (refused when nothing is its own). Not in the v1 corpus (keyframe-replay, ripple-delete-golden).
      ...(opts.v1Replay ? [] : [() => {
        const capTracks = tracks.filter((t) => t.kind === 'caption' && t.caption);
        const t = capTracks.length && rnd() < 0.9 ? pick(capTracks) : { id: rnd() < 0.5 ? trackId() : 'trk_none', caption: undefined, clips: [] as typeof tracks[number]['clips'] };
        const phrases = Object.values(doc.transcripts ?? {}).flatMap((tr) => tr.segments.map((sg) => sg.id));
        const own = t.caption?.mode === 'transcript' ? phrases : t.clips.filter((c) => c.type === 'caption').map((c) => c.id);
        const cue = own.length && rnd() < 0.85 ? pick(own) : rnd() < 0.5 ? cueId() : 'cue_none';
        const fields = ['color', 'sizeFrac', 'fontWeight', 'background', 'position', 'maxCharsPerLine'] as const;
        if (rnd() < 0.6) {
          const style = rnd() < 0.05 ? {} : pick([{ color: '#FFCC00' }, { sizeFrac: 0.08, fontWeight: 900 }, { background: null }, { position: 'top' as const }, { maxCharsPerLine: 12, maxLines: 1 }]);
          return { op: 'set_caption_cue_style', args: { trackId: t.id, cueId: cue, style } };
        }
        // mostly a caption that has fields of its own (and one of them), so the reset is accepted as often as refused
        const owned = t.caption ? cueStyleOverrides(t as Track) : [];
        const o = owned.length && rnd() < 0.85 ? pick(owned) : null;
        if (o) return { op: 'reset_caption_cue_style', args: { trackId: t.id, ...(rnd() < 0.7 ? { cueId: o.cueId } : {}), ...(rnd() < 0.5 ? { fields: [pick(Object.keys(o.style))] } : {}) } };
        return { op: 'reset_caption_cue_style', args: { trackId: t.id, ...(rnd() < 0.6 ? { cueId: cue } : {}), ...(rnd() < 0.5 ? { fields: [pick(fields)] } : {}) } };
      }]),
      () => ({ op: 'add_cue', args: { start: at(), duration: dur(), text: pick(['שלום', 'line one\nline two', 'x']) } }),
      () => ({ op: 'update_cue', args: { clipId: cueId(), text: 'עודכן' } }),
      () => ({ op: 'merge_cues', args: { clipId: cueId() } }),
      () => ({ op: 'split_at_scenes', args: { clipId: ofVid.length && rnd() < 0.85 ? pick(ofVid).c.id : videoId() } }),
      () => { if (!wordList.length) return { op: 'delete_transcript_range', args: { assetId: vid, fromWordId: 'w_none', toWordId: 'w_none' } }; const a0 = int(wordList.length), b0 = Math.min(wordList.length - 1, a0 + int(2)); return { op: 'delete_transcript_range', args: { assetId: vid, fromWordId: wordList[a0]!, toWordId: wordList[b0]! } }; },
      () => ({ op: 'set_track_audio', args: { trackId: audioTracks.length ? pick(audioTracks).id : trackId(), gain: Number((rnd() * 2).toFixed(2)), pan: Number((rnd() * 2 - 1).toFixed(2)) } }),
      () => ({ op: 'set_ducking', args: { trackId: audioTracks.length ? pick(audioTracks).id : trackId(), sourceTrackIds: rnd() < 0.2 ? null : [audioTracks.length ? pick(audioTracks).id : trackId()] } }),
      () => ({ op: 'set_loudness_target', args: { target: pick([null, -14, -16, -23]) } }),
      () => ({ op: 'edit_analysis', args: { assetId: vid, kind: 'scenes', add: [T.frameTime(1 + int(230), SRC)] } }),
      // sound effects (ADR-0010): sound clips, pictures that resolve to their linked sound, and invalid cases (unknown types, bad parameters, ids that do not exist)
      () => { const type = rnd() < 0.06 ? 'voice.chipmunk' : pick(SOUND_FX); return { op: 'add_audio_effect', args: { clipId: soundTarget(), type, ...(rnd() < 0.35 ? { params: soundParams(type) } : {}), ...(rnd() < 0.15 ? { enabled: false } : {}), ...(rnd() < 0.1 ? { includeLinked: false } : {}) } }; },
      () => {
        // a type the sound clip does not have yet, and no second character voice: accepted most of the time, so that effects exist
        // often enough for the other four operations to be accepted in a run
        const x = audioClips.length ? pick(audioClips).c : null;
        const has = x?.type === 'media' ? x.audioFx ?? [] : [];
        const voiced = has.some((h) => AUDIO_EFFECTS.find((e) => e.id === h.type)?.exclusive === 'voice');
        const free = AUDIO_EFFECTS.filter((e) => !has.some((h) => h.type === e.id) && !(voiced && e.exclusive === 'voice')).map((e) => e.id);
        return { op: 'add_audio_effect', args: { clipId: x?.id ?? any(), type: free.length ? pick(free) : pick(SOUND_FX) } };
      },
      () => { const { clipId, fx } = soundFxPick(); return { op: 'update_audio_effect', args: { clipId, effectId: fx?.id ?? 'afx_none', ...(rnd() < 0.6 ? { params: soundParams(fx?.type ?? 'space.echo') } : {}), ...(rnd() < 0.5 ? { enabled: rnd() < 0.5 } : {}) } }; },
      () => { const { clipId, fx } = soundFxPick(); return { op: 'remove_audio_effect', args: { clipId, effectId: fx?.id ?? 'afx_none' } }; },
      () => ({ op: 'apply_audio_preset', args: { clipId: soundTarget(), presetId: rnd() < 0.15 ? null : rnd() < 0.06 ? 'chipmunk' : pick(AUDIO_PRESETS).id, ...(rnd() < 0.1 ? { includeLinked: false } : {}) } }),
      () => {
        const { clipId } = soundFxPick();
        const others = audioClips.filter((x) => x.c.id !== clipId);
        const to = () => (others.length && rnd() < 0.8 ? pick(others).c.id : soundTarget()); // mostly another sound clip; sometimes a picture, the source itself or a clip without sound (refused)
        return { op: 'copy_audio_effects', args: { fromClipId: clipId, toClipIds: [to(), ...(rnd() < 0.3 ? [to()] : [])], ...(rnd() < 0.5 ? { replace: rnd() < 0.7 } : {}) } };
      },
      // voice cleanup (ADR-0013): one strength sets the three cleanup effects; strength 0 removes them; a bad profile or strength is refused
      () => ({ op: 'clean_voice', args: { clipId: soundTarget(), strength: pick([0, 0.25, 0.6, 0.6, 1, 1.5]), ...(rnd() < 0.5 ? { mainsHz: pick(['50', '60', null] as const) } : {}), ...(rnd() < 0.4 ? { profile: rnd() < 0.1 ? 'not-a-profile' : rnd() < 0.5 ? GENERIC_NOISE_PROFILE : encodeNoiseProfile(Array.from({ length: 24 }, () => -40 - int(40))), source: pick(assetIds) } : {}), ...(rnd() < 0.15 ? { denoise: false } : {}), ...(rnd() < 0.15 ? { speech: false } : {}), ...(rnd() < 0.1 ? { includeLinked: false } : {}) } }),
      // colour match writes its grade with set_colour_grade (ADR-0014): replace or merge, out-of-range values refused, animated values refused unless dropped
      () => ({ op: 'set_colour_grade', args: { clipId: rnd() < 0.8 ? videoId() : any(), params: { exposure: Number((rnd() * 2 - 1).toFixed(3)), temperature: Number((rnd() * 1.2 - 0.6).toFixed(3)), ...(rnd() < 0.5 ? { saturation: rnd() < 0.08 ? 3 : Number((0.5 + rnd()).toFixed(3)) } : {}) }, ...(rnd() < 0.4 ? { mode: pick(['replace', 'merge'] as const) } : {}), ...(rnd() < 0.2 ? { dropKeyframes: true } : {}) } }),
      // motion tracking (ADR-0015): tracks made and corrected by hand, clips that follow them, privacy regions; refused cases too
      // (a still or a sound file, a frame past the end, a region without its box, a track of another file, chains)
      () => { const region = rnd() < 0.5; return { op: 'create_motion_track', args: { assetId: rnd() < 0.85 ? vid : pick(assetIds), kind: region ? 'region' : 'point', frame: int(rnd() < 0.9 ? 240 : 400), x: int(10_001), y: int(10_001), ...(region && rnd() < 0.9 ? { w: 10 + int(4000), h: 10 + int(4000) } : {}) } }; },
      () => {
        const t = motionTracks.length && rnd() < 0.9 ? pick(motionTracks) : null;
        const lo = t?.from ?? 0, hi = t ? t.from + t.x.length : 1;
        const span = () => { const a = lo + int(Math.max(1, hi - lo)); return { from: a, to: Math.min(hi + (rnd() < 0.1 ? 5 : 0), a + 1 + int(20)) }; };
        const base = Math.max(0, lo + int(hi - lo + 40) - 20), step = 1 + int(5);
        const set = () => Array.from({ length: 1 + int(6) }, (_, i) => ({ frame: base + i * step, x: int(10_001), y: int(10_001), ...(t?.kind === 'region' && rnd() < 0.6 ? { s: 300 + int(2000) } : {}) }));
        const what = int(5);
        return { op: 'edit_motion_track', args: { motionTrackId: t?.id ?? 'mtk_none', ...(what === 0 ? { set: set() } : what === 1 ? { markLost: span() } : what === 2 ? { interpolate: span() } : what === 3 ? { name: pick(['פנים', 'ball', 'x']) } : { set: set(), interpolate: span() }) } };
      },
      () => ({ op: 'remove_motion_track', args: { motionTrackId: mtId(), ...(rnd() < 0.6 ? { unbind: true } : {}) } }),
      () => {
        const x = followers.length && rnd() < 0.9 ? pick(followers) : null;
        const targets = videoTracks.filter((t) => t.id !== x?.t.id);
        return { op: 'set_clip_follow', args: { clipId: x?.c.id ?? any(), follow: rnd() < 0.15 ? null : { motionTrackId: mtId(), targetTrackId: targets.length && rnd() < 0.9 ? pick(targets).id : trackId(), scale: rnd() < 0.5, smooth: int(5) }, ...(rnd() < 0.4 ? { offset: { x: Number((rnd() * 0.6 - 0.3).toFixed(3)), y: Number((rnd() * 0.6 - 0.3).toFixed(3)) } } : {}) } };
      },
      () => {
        const x = movingVideo.length && rnd() < 0.9 ? pick(movingVideo).c : videoClips.length ? pick(videoClips).c : null;
        const own = x?.type === 'media' ? x.redact ?? [] : [];
        const ofAsset = motionTracks.filter((t) => x?.type === 'media' && t.assetId === x.assetId);
        const look = () => ({ style: pick(['blur', 'pixelate', 'fill'] as const), strength: Number(rnd().toFixed(2)), ...(rnd() < 0.5 ? { onLoss: pick(['frame', 'hold'] as const), weakIsLost: rnd() < 0.5 } : {}) });
        const mode = rnd();
        if (own.length && mode < 0.2) return { op: 'set_redact_region', args: { clipId: x!.id, regionId: pick(own).id, region: null } };
        if (own.length && mode < 0.45) return { op: 'set_redact_region', args: { clipId: x!.id, regionId: pick(own).id, region: look() } };
        return { op: 'set_redact_region', args: { clipId: x?.id ?? any(), region: { motionTrackId: ofAsset.length && rnd() < 0.7 ? pick(ofAsset).id : rnd() < 0.1 ? mtId() : null, ...look() } } };
      },
      // adjustment layers (ADR-0016): over the whole edit or a stretch, with looks (some refused on an adjustment), on a named track
      // or a free one; then effects, masks and opacity on them, and the refused position keys; the timing rows above reach them too
      () => ({ op: 'add_adjustment', args: { span: rnd() < 0.5 ? 'edit' : { start: fr(), duration: rnd() < 0.05 ? f(0) : dur() }, ...(rnd() < 0.7 ? { effects: Array.from({ length: 1 + int(2) }, () => ({ type: pick(ADJUST_EFFECTS) })) } : {}), ...(rnd() < 0.3 ? { opacity: Number(rnd().toFixed(2)) } : {}), ...(rnd() < 0.15 ? { trackId: trackId() } : {}) } }),
      () => ({ op: 'add_effect', args: { clipId: adjustId(), type: pick(ADJUST_EFFECTS) } }),
      () => ({ op: 'set_clip_mask', args: { clipId: adjustId(), mask: rnd() < 0.2 ? null : { shape: pick(['rect', 'ellipse'] as const), x: Number((rnd() - 0.5).toFixed(2)), width: Number((0.2 + rnd() * 0.6).toFixed(2)), invert: rnd() < 0.3 } } }),
      () => (rnd() < 0.5
        ? { op: 'set_keyframe', args: { clipId: adjustId(), property: rnd() < 0.85 ? 'opacity' : pick(['x', 'scale'] as const), time: local(), value: Number(rnd().toFixed(2)) } }
        : { op: 'set_clip_transform', args: { clipId: adjustId(), transform: rnd() < 0.85 ? { opacity: Number(rnd().toFixed(2)) } : { x: 0.1 } } }),
      // replace media (ADR-0016): another of the files for a clip, its linked sound following or detached; refused for a file
      // without what the clip plays, too short, or a still in place of a clip at another speed
      () => ({ op: 'replace_clip_media', args: { clipId: media.length && rnd() < 0.9 ? pick(media).c.id : any(), assetId: pick(assetIds), ...(rnd() < 0.3 ? { sourceIn: T.frameTime(int(150), SRC) } : {}), ...(rnd() < 0.4 ? { linked: pick(['follow', 'detach'] as const) } : {}) } }),
      // timeline behaviour (UX redesign wave A): the per-project magnet and ripple-delete switches, and ripple delete itself on
      // clips of the main track mostly, sometimes of any track, with the picture alone or an unknown clip (refused)
      () => ({ op: 'set_timeline_behaviour', args: rnd() < 0.1 ? {} : { ...(rnd() < 0.6 ? { mainMagnet: rnd() < 0.5 } : {}), ...(rnd() < 0.6 ? { rippleDelete: rnd() < 0.5 } : {}) } }),
      () => ({ op: 'ripple_delete_clips', args: { clipIds: Array.from({ length: 1 + int(2) }, () => (videoClips.length && rnd() < 0.75 ? pick(videoClips).c.id : any())), ...(rnd() < 0.15 ? { includeLinked: false } : {}) } }),
      // life line (ADR-0021): capture dates, events and title fields, once their operations are built
      ...(LIFE_OPS_BUILT ? lifeMenu(doc) : []),
      // people (ADR-0021, people section): once their operations are built
      ...(PEOPLE_OPS_BUILT ? peopleMenu(doc) : []),
      // the sequence lifecycle (ADR-0018 shorts): once W1 has built the bodies
      // keyframe curves (ADR-0019): once W1 has built them
      ...(KEYFRAME_OPS_BUILT && !opts.v1Replay ? keyframeMenu(doc) : []),
      // multicam (ADR-0020): once W1 has built the bodies
      ...(MULTICAM_OPS_BUILT && !opts.v1Replay ? multicamMenu(doc) : []),
      // the content library (wave 7): the credits card, once worker B has built the bodies
      ...(LIBRARY_OPS_BUILT && !opts.v1Replay ? [() => genLibrary(doc)] : []),
      // editing craft (wave 7): ripple trim, paste attributes, replace text, once W1 has built the bodies (never in the v1 corpus,
      // which keyframe-replay.test.ts and ripple-delete-golden.test.ts pin)
      ...(CRAFT_OPS_BUILT && !opts.v1Replay ? [() => genCraft(doc)] : []),
      // stabilisation (wave 7): the two public operations, once W2 has built the bodies
      ...(STEADY_OPS_BUILT && !opts.v1Replay ? [() => genStabilise(doc)] : []),
      // marked ranges «פנינים» (wave 7): the three public operations, once builder A has built the bodies (never in the v1 corpus)
      ...(SOURCE_RANGE_OPS_BUILT && !opts.v1Replay ? [() => genPearls(doc)] : []),
      // music that fits the film (wave 7 musicfit): the two public operations, once builder A has built the bodies (never in the v1 corpus)
      ...(MUSICFIT_OPS_BUILT && !opts.v1Replay ? [() => genMusicFit(doc)] : []),
      // versions for an audience (wave 8 audiences): the three public operations, once W1 has built the projection (never in the v1 corpus)
      ...(AUDIENCE_PROJECTION_BUILT && !opts.v1Replay ? [() => genAudience(doc)] : []),
      // trip maps (wave 8 tripmap): the three public operations, once W1 has built the bodies (never in the v1 corpus)
      ...(MAP_OPS_BUILT && !opts.v1Replay ? [() => genTripMap(doc)] : []),
      // «למדו אותי פעם אחת» (wave 8 teach): apply_lesson, once W1 has built lesson.ts (never in the v1 corpus)
      ...(LESSON_OPS_BUILT && !opts.v1Replay ? [() => genLesson(doc)] : []),
      // «הקלטה» (wave 8 capture, verifier C8c): place_recording, once W1 has built the body (never in the v1 corpus)
      ...(CAPTURE_OPS_BUILT && !opts.v1Replay ? [() => genCapture()] : []),
      // «עקבו אחרי הדמות» (wave 8 subject, verifier C10): set_variant_keyframes once W1 has built the body (never in the v1 corpus, which
      // keyframe-replay and ripple-delete-golden pin) — keys on video clips mostly (accepted), sometimes off the frame grid, on a title,
      // caption or sound (refused), null per property and keys null (clears), an unknown format; the split / insert_gap / cut_range /
      // freeze rows above then carry them through every copy site
      ...(SUBJECT_OPS_BUILT && !opts.v1Replay ? [() => {
        const keysOf = (): { time: T.RationalTime; value: number; easing: 'linear' | 'ease-in-out' }[] => {
          const n = 1 + int(rnd() < 0.9 ? 5 : 40), used = new Set<number>(), out: { time: T.RationalTime; value: number; easing: 'linear' | 'ease-in-out' }[] = [];
          while (out.length < n) { const k = int(120) - 10; if (used.has(k)) continue; used.add(k); out.push({ time: rnd() < 0.03 ? T.rt(1, 7) : f(k), value: Number((rnd() - 0.5).toFixed(3)), easing: rnd() < 0.8 ? 'linear' : 'ease-in-out' }); }
          return out.sort((a, b) => T.cmp(a.time, b.time));
        };
        const scaleKeys = () => keysOf().map((k) => ({ ...k, value: Number((1 + rnd() * 0.5).toFixed(3)) }));
        const r = rnd();
        const keys = r < 0.08 ? null : { ...(rnd() < 0.8 ? { x: rnd() < 0.1 ? null : keysOf() } : {}), ...(rnd() < 0.5 ? { y: rnd() < 0.1 ? null : keysOf() } : {}), ...(rnd() < 0.3 ? { scale: rnd() < 0.1 ? null : scaleKeys() } : {}) };
        return { op: 'set_variant_keyframes', args: { variantId: variants.length && rnd() < 0.92 ? pick(variants) : 'var_none', clipId: rnd() < 0.8 ? videoId() : any(), keys } };
      }] : []),
      // «תמונה חיה» (wave 8 living): set_clip_depth always (lead-built), set_living_picture once W1 has built it (never in the v1 corpus)
      ...(opts.v1Replay ? [] : [() => genLiving(doc)]),
      // «ציור חי» (wave 8 ink): add_ink and edit_ink (never in the v1 corpus)
      ...(opts.v1Replay ? [] : [() => genInk(doc)]),
      // colour curves (wave 8 grade, verifier C10d): set_grade_curves beside set_colour_grade — valid sets (the presets, generated
      // monotone and non-monotone ones), identity channels (dropped), null (removes; adds nothing on an ungraded clip), and invalid sets
      // (one point, 13 points, a value of 256 or 0.5, unordered or too close inputs, a missing end); on video clips mostly, sometimes any
      // clip (titles accepted; captions and sound refused) — locked tracks come from update_track; never in the v1 replay corpus
      ...(!opts.v1Replay ? [() => {
        const curve = (): [number, number][] => {
          const r = rnd();
          if (r < 0.06) return [[0, 0]];
          if (r < 0.1) return Array.from({ length: 13 }, (_, i) => [Math.min(255, i * 21), int(256)] as [number, number]);
          if (r < 0.14) return [[0, 0], [128, rnd() < 0.5 ? 256 : 0.5], [255, 255]];
          if (r < 0.18) return [[0, 0], [120, 40], [rnd() < 0.5 ? 118 : 122, 60], [255, 255]];
          if (r < 0.21) return [[rnd() < 0.5 ? 3 : 0, 0], [rnd() < 0.5 ? 255 : 250, 255]];
          if (r < 0.3) return [[0, 0], [255, 255]];
          const k = 2 + int(rnd() < 0.9 ? 6 : 11), xs = new Set<number>([0, 255]);
          while (xs.size < k) xs.add(4 + int(248));
          const sorted = [...xs].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1]! >= 4);
          if (sorted[sorted.length - 1] !== 255) sorted[sorted.length - 1] = 255;
          return sorted.map((x) => [x, int(256)] as [number, number]);
        };
        const curves = rnd() < 0.15 ? null : rnd() < 0.15 ? pick([...GRADE_CURVE_PRESETS]).curves : Object.fromEntries((['master', 'r', 'g', 'b'] as const).filter(() => rnd() < 0.45).map((ch) => [ch, curve()]));
        return { op: 'set_grade_curves', args: { clipId: rnd() < 0.8 ? videoId() : any(), curves } };
      }] : []),
      // «מאחורי הדמות» (wave 8 behind): the two public operations, built in the pre-pass (never in the v1 corpus)
      ...(BEHIND_OPS_BUILT && !opts.v1Replay ? [() => genBehind(doc)] : []),
      // a held frame (add_clip freeze, wave 8 growing; never in the v1 corpus, which keyframe-replay and ripple-delete-golden pin): mostly a video picture right after a picture clip (where a dissolve out of it can
      // follow), now and then a still, linked sound, no duration or a picture past the end (each refused)
      ...(opts.v1Replay ? [] : [() => {
        const x = videoClips.length && rnd() < 0.7 ? pick(videoClips) : null;
        const r = rnd();
        return { op: 'add_clip', args: { assetId: r < 0.1 ? pick(assetIds) : vid, start: x ? T.add(x.c.start, x.c.duration) : fr(), ...(x ? { trackId: x.t.id } : {}), ...(r < 0.95 ? { duration: f(1 + int(90)) } : {}), sourceIn: T.frameTime(int(r < 0.9 ? 240 : 400), SRC), freeze: true as const, ...(r > 0.9 ? { withLinkedAudio: rnd() < 0.5 } : {}) } };
      }]),
      ...(SEQUENCE_OPS_BUILT ? [...sequenceMenu(doc), () => { const others = Object.keys(doc.sequences).filter((id) => id !== doc.mainSequenceId); return { op: 'add_marker', args: { sequenceId: others.length && rnd() < 0.8 ? pick(others) : rnd() < 0.5 ? doc.mainSequenceId : 'seq_none', time: T.frameTime(int(240), rate) } }; }] : []),
      // an effect clip limited to one lane or one clip (wave 6 fxscope): a picture/title lane or clip mostly, sometimes any track or
      // clip (sound, caption, effects lane, itself: refused) or null (everything below); add_adjustment with a target too. Never in
      // the v1 corpus, which keyframe-replay and ripple-delete-golden pin
      ...(opts.v1Replay ? [] : [() => {
        const picked = rnd();
        const pictureTracks = tracks.filter((t) => t.kind === 'video' || t.kind === 'text');
        const pictureClips = clips.filter((x) => x.t.kind === 'video' || x.t.kind === 'text');
        const target = picked < 0.15 ? null : picked < 0.5 ? { trackId: pictureTracks.length && rnd() < 0.85 ? pick(pictureTracks).id : trackId() } : { clipId: pictureClips.length && rnd() < 0.85 ? pick(pictureClips).c.id : any() };
        if (rnd() < 0.25) return { op: 'add_adjustment', args: { span: rnd() < 0.5 ? 'edit' : { start: fr(), duration: dur() }, effects: [{ type: pick(ADJUST_EFFECTS) }], ...(target ? { target } : {}) } };
        return { op: 'set_adjustment_target', args: { clipId: adjustId(), target } };
      }]),
      // send and keep (wave 7): the master limiter on and off, and the loudness match of sound clips with their current gain (accepted)
      // or a changed one (refused stale), sometimes a repeated or unknown clip; left out of the recorded v1 replay corpus
      ...(opts.v1Replay ? [] : [
      () => ({ op: 'set_master_limiter', args: { ceiling: pick([null, -1, -3, -0.5, 0]) } }),
      () => {
        const pool = audioClips.length ? audioClips : [];
        const take = pool.length ? Array.from({ length: 1 + int(Math.min(3, pool.length)) }, () => pick(pool).c) : [];
        const uniq = [...new Map(take.map((c) => [c.id, c])).values()];
        const rows = uniq.map((c) => ({ clipId: c.id, measuredLufs: -(10 + int(40)), peakDbfs: -int(30), gain: c.type === 'media' && c.gain > 0 && rnd() < 0.9 ? c.gain : 0.37 }));
        if (rows.length === 0 || rnd() < 0.05) rows.push({ clipId: any(), measuredLufs: -20, peakDbfs: -6, gain: 1 });
        if (rnd() < 0.05) rows.push({ ...rows[0]! });
        return { op: 'match_clip_loudness', args: { target: pick([-14, -16, -18, -23]), clips: rows } };
      },
      ]),
    ];
    return pick(menu)();
  };
  /** A procedural picture as the server would make it for a template (two contents, so the same one is often deduplicated). */
  const templatePicture = (k: number) => ({ kind: 'image' as const, name: `el${k}.png`, contentHash: `sha256:${(k ? 'b' : 'a').repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 200, height: 200, codec: 'png', hasAlpha: true }, provenance: { origin: 'generated' as const, importedAt: '2026-11-17T00:00:00Z', importedBy: 'system', procedural: { id: 'element.shape.star-5', version: 2, generator: 'fuzz' } } });
  const genInternal = (doc: ProjectDocument): OpCall => {
    const at = int(300), len = 15 + int(60);
    const steps: { op: string; args: unknown; bind?: string }[] = [
      { op: 'add_clip', args: { assetId: { $asset: 'pic' }, start: f(at), duration: f(len) }, bind: 'shot' },
      { op: 'add_clip', args: { assetId: { $asset: rnd() < 0.5 ? 'pic' : 'el' }, start: f(at + len), duration: f(len), trackId: { $ref: 'shot', out: 'trackId' } }, bind: 'next' },
      { op: 'add_text', args: { text: pick(['שלום', 'Hello עולם']), start: f(at), duration: f(len) }, bind: 'title' },
      { op: 'add_adjustment', args: { span: { start: f(at), duration: f(2 * len) }, effects: [{ type: pick(['color.sepia', 'stylize.grain', 'light.vignette']) }] }, bind: 'look' },
    ];
    if (rnd() < 0.5) steps.push({ op: 'update_effect', args: { clipId: { $ref: 'look' }, effectId: { $ref: 'look', out: 'effectIds', at: 0 }, params: { amount: 0.4 } } });
    if (rnd() < 0.5) steps.push({ op: 'set_transition', args: { clipId: { $ref: 'next' }, type: 'dissolve', frames: 1 + int(10) } });
    if (rnd() < 0.5) steps.push({ op: 'apply_motion_preset', args: { clipId: { $ref: 'shot' }, presetId: 'motion.move.ken-burns-in' } });
    if (rnd() < 0.4) steps.push({ op: 'set_keyframe', args: { clipId: { $ref: 'look' }, property: 'opacity', time: f(0), value: 0 } });
    // a malformed plan now and then: a forward or unknown reference, a key beside $ref, an inherited name, an internal step
    const fault = rnd();
    if (fault < 0.04) steps.unshift({ op: 'set_clip_transform', args: { clipId: { $ref: 'shot' }, transform: { x: 0.1 } } });
    else if (fault < 0.08) steps.push({ op: 'set_clip_transform', args: { clipId: { $ref: 'nobody' }, transform: { x: 0.1 } } });
    else if (fault < 0.11) steps.push({ op: 'set_clip_transform', args: { clipId: { $ref: 'shot', extra: 1 }, transform: { x: 0.1 } } });
    else if (fault < 0.14) steps.push({ op: 'add_text', args: { text: { $ref: 'title', out: pick(['toString', 'constructor']) }, start: f(0), duration: f(10) } });
    else if (fault < 0.16) steps.push({ op: 'import_asset', args: { asset: templatePicture(0) } });
    const slots = [{ key: 'shot', kind: 'picture', clipId: { $ref: 'shot' } }, { key: 'next', kind: 'picture', clipId: { $ref: 'next' } }, { key: 'title', kind: 'text', clipId: { $ref: 'title' } }, { key: 'look', kind: 'look', clipId: { $ref: fault > 0.97 ? 'nobody' : 'look' } }];
    // regeneration of an earlier template run: its untouched clips go, the ones edited by hand stay with their slots
    const runs = Object.values(doc.recipeRuns ?? {}).filter((r) => r.recipeId.startsWith('template:'));
    const regen = runs.length && rnd() < 0.4 ? pick(runs) : null;
    const clipNow = (id: string) => Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips)).find((c) => c.id === id);
    const touched = regen ? regen.createdIds.filter((id) => { const c = clipNow(id); return c && regen.fingerprints[id] && fingerprint(c) !== regen.fingerprints[id]; }) : [];
    const untouched = regen ? regen.createdIds.filter((id) => { const c = clipNow(id); return c && !touched.includes(id); }) : [];
    return {
      op: 'apply_template',
      args: {
        templateId: regen ? regen.recipeId.slice('template:'.length) : pick(['tpl.fuzz', 'tpl.fuzz-two']), templateVersion: 1, params: { seed }, steps: ['fuzz plan'],
        assets: [{ key: 'pic', asset: templatePicture(int(2)) }, { key: 'el', asset: templatePicture(int(2)) }],
        ...(regen ? { runId: regen.id, removeClipIds: untouched, keepIds: touched, keepSlots: (regen.slots ?? []).filter((s) => touched.includes(s.clipId)) } : {}),
        ops: steps, slots: regen ? slots.filter((s) => !(regen.slots ?? []).some((k) => k.key === s.key && touched.includes(k.clipId))) : slots,
      },
    };
  };
  /**
   * «קליפ מקוד» (wave 8 motioncode; internal: the made routes commit it with allowInternal from a finished job). `genMade(doc)` returns a
   * random apply_made_clip call: a made asset (a VP9 file with alpha and its made record, frames matching), sometimes without the record,
   * as a picture, or with frames that disagree; then place (at a random frame, on a new or an existing track), replace (an asset on the
   * timeline, an unused one or an unknown id), library only, or place AND replace (refused); now and then the bytes of a made file
   * already in the library (dedup). Not drawn by `gen`.
   */
  const genMade = (doc: ProjectDocument): OpCall => {
    // now and then the same bytes again (a made file already in the library: import_asset's dedup)
    const again = Object.values(doc.assets ?? {}).filter((a) => a.provenance?.made);
    const reuse = again.length && rnd() < 0.2 ? pick(again) : undefined;
    const frames = reuse ? reuse.provenance.made!.frames : 30 + int(90);
    const hash = reuse ? reuse.contentHash : `sha256:${Array.from({ length: 64 }, () => '0123456789abcdef'[int(16)]).join('')}`;
    const record = { v: 1, pageSha256: hash, pageBytes: 200 + int(4000), templateId: pick(['rising-title', 'lower-third', 'counter', 'intro-plate', 'end-card', 'card-3d']), templateVersion: 1, fields: [{ key: 'title', kind: 'text', label: { he: 'כותרת', en: 'Title' }, default: 'שלום' }], values: { title: pick(['טיול לגליל 2026', 'Hello', '']) }, frames, width: 640, height: 360, browser: 'fuzz', sandbox: 'chromium', checks: { determinism: { frames: [0, frames >> 1, frames - 1] }, flash: { black: { general: 0, red: 0 }, white: { general: 0, red: 0 } }, alpha: true } };
    const r = rnd();
    const asset = {
      kind: r < 0.05 ? 'image' : 'video', name: 'made.webm', contentHash: hash, byteSize: 1000 + int(9000), container: 'webm', mimeType: 'video/webm', duration: f(frames),
      video: { width: 640, height: 360, frameRate: rate, codec: 'vp9', rotation: 0, frameCount: r < 0.1 ? frames + 1 : frames, hasAlpha: true },
      provenance: { origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'fuzz', ...(r < 0.15 ? {} : { made: record }) },
    };
    const used = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips)).flatMap((c) => (c.type === 'media' ? [c.assetId] : []));
    const tracks = Object.values(doc.sequences).flatMap((sq) => sq.tracks).filter((t) => t.kind === 'video');
    const place = { start: fr(), ...(tracks.length && rnd() < 0.3 ? { trackId: pick(tracks).id } : {}) };
    const replaceAssetId = used.length && rnd() < 0.7 ? pick(used) : rnd() < 0.5 ? Object.keys(doc.assets)[0] ?? 'ast_none' : 'ast_none';
    const w = rnd();
    return { op: 'apply_made_clip', args: { asset, ...(w < 0.45 ? { place } : w < 0.75 ? { replaceAssetId } : w < 0.9 ? {} : { place, replaceAssetId }) } };
  };
  /**
   * «מנועים» (wave 8 engines; internal: the engine routes commit it with allowInternal from a finished run). `genEngine(doc)` returns a
   * random apply_engine_result call: 1–3 outputs (a transparent VP9 video, an opaque video WITH sound, a sound, a picture) each with
   * its engine record, sometimes without the record, with a primary that names no output, or a record that disagrees with its file;
   * then place (on a new or existing track), replace a file (one on the timeline — a camera clip with linked sound included —, an
   * unused one or an unknown id), replace one clip (picture or sound clip), library only, or several at once (refused). Not drawn by
   * `gen`. Until W2 builds the body every call is refused with engine_not_built.
   */
  const genEngine = (doc: ProjectDocument): OpCall => {
    const hex = () => Array.from({ length: 64 }, () => '0123456789abcdef'[int(16)]).join('');
    const frames = 30 + int(90);
    const kinds = ['video-alpha', 'video-sound', 'audio', 'image'] as const;
    const outs = Array.from({ length: 1 + int(3) }, (_, i) => ({ name: `o${i}`, k: pick([...kinds]) }));
    const outputs = outs.map(({ name, k }) => ({ name, kind: k.startsWith('video') ? 'video' : k, ext: k === 'video-alpha' ? 'webm' : k === 'video-sound' ? 'mp4' : k === 'audio' ? 'wav' : 'png', ...(k === 'video-alpha' ? { expect: { alpha: true, frames } } : {}) }));
    const assets = outs.map(({ name, k }, i) => {
      const record = { v: 1, engine: 'ffmpeg', engineVersion: '6.1.1', engineSha256: `sha256:${hex()}`, descriptorVersion: '1.0.0', mode: 'graph', scriptSha256: `sha256:${hex()}`, scriptBytes: 40 + int(400), inputs: { src: { assetId: Object.keys(doc.assets)[0] ?? 'ast_none' } }, graphInputs: ['src'], outputs, output: rnd() < 0.05 ? 'nope' : name, jobId: 'job_fuzz', logSha256: `sha256:${hex()}`, seconds: int(20), warnings: [] };
      const prov = { origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'fuzz', ...(rnd() < 0.1 ? {} : { engine: record }) };
      const base = { name: `${name}.${outputs[i]!.ext}`, contentHash: `sha256:${hex()}`, byteSize: 1000 + int(9000), provenance: prov };
      if (k === 'audio') return { ...base, kind: 'audio', container: 'wav', mimeType: 'audio/wav', duration: f(frames), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s24le' } };
      if (k === 'image') return { ...base, kind: 'image', container: 'png', mimeType: 'image/png', duration: f(0), image: { width: 640, height: 360, codec: 'png', hasAlpha: false } };
      const video = { width: 640, height: 360, frameRate: rate, codec: k === 'video-alpha' ? 'vp9' : 'h264', rotation: 0, frameCount: rnd() < 0.05 ? frames + 1 : frames, ...(k === 'video-alpha' ? { hasAlpha: true } : {}) };
      return { ...base, kind: 'video', container: k === 'video-alpha' ? 'webm' : 'mp4', mimeType: k === 'video-alpha' ? 'video/webm' : 'video/mp4', duration: f(frames), video, ...(k === 'video-sound' ? { audio: { sampleRate: 48000, channels: 2, codec: 'aac' } } : {}) };
    });
    const clips = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips));
    const used = clips.flatMap((c) => (c.type === 'media' ? [c.assetId] : []));
    const media = clips.filter((c) => c.type === 'media').map((c) => c.id);
    const tracks = Object.values(doc.sequences).flatMap((sq) => sq.tracks).filter((t) => t.kind === 'video' || t.kind === 'audio');
    const place = { start: fr(), ...(tracks.length && rnd() < 0.3 ? { trackId: pick(tracks).id } : {}), ...(rnd() < 0.3 ? { duration: f(1 + int(60)) } : {}) };
    const replaceAssetId = used.length && rnd() < 0.7 ? pick(used) : rnd() < 0.5 ? Object.keys(doc.assets)[0] ?? 'ast_none' : 'ast_none';
    const replaceClipId = media.length && rnd() < 0.8 ? pick(media) : 'clp_none';
    const primary = rnd() < 0.05 ? 'zz' : pick(outs).name;
    const w = rnd();
    return { op: 'apply_engine_result', args: { assets, primary, ...(w < 0.3 ? { place } : w < 0.55 ? { replaceAssetId } : w < 0.75 ? { replaceClipId } : w < 0.9 ? {} : { place, replaceClipId }) } };
  };
  /**
   * A random apply_take call (perform mode, ADR-0025; internal: a driver commits it with allowInternal, as POST /takes does): a
   * take's steps as the planner would emit them — adjustment hits that change light or not, a title, a sound on a lane bound to
   * an add_track, a punch written with replace_clip_keyframes (range form) on a picture clip — at random frames, so the flash rule
   * accepts some and refuses others; now and then a malformed take (a step a take may not run, an $asset, a repeated bind, a
   * binding to nothing, seven tracks). Not drawn by `gen` (the shared stream stays as it was).
   */
  const genTake = (doc: ProjectDocument): OpCall => {
    const steps: { op: string; args: unknown; bind?: string }[] = [];
    const hits = 1 + int(6);
    let at = int(200);
    for (let h = 0; h < hits; h++) {
      at += int(25);
      const len = 1 + int(30), kind = rnd();
      if (kind < 0.4) steps.push({ op: 'add_adjustment', args: { span: { start: f(at), duration: f(len) }, effects: [{ type: pick(['color.grayscale', 'color.invert', 'blur.gaussian', 'stylize.pixelate', 'digital.rgb-split', 'overlay.confetti']) }] }, bind: `a${h}` });
      else if (kind < 0.55) steps.push({ op: 'add_text', args: { text: pick(['הופ', 'בום!', 'Yes']), start: f(at), duration: f(len) }, bind: `t${h}` });
      else if (kind < 0.75) {
        steps.push({ op: 'add_track', args: { kind: 'audio', name: 'הופעה' }, bind: `l${h}` });
        steps.push({ op: 'add_clip', args: { assetId: aud || pick(assetIds), start: f(at), duration: f(len), trackId: { $ref: `l${h}`, out: 'trackId' } }, bind: `s${h}` });
        if (rnd() < 0.7) steps.push({ op: 'set_clip_gain', args: { clipId: { $ref: `s${h}` }, gain: Number((0.2 + rnd() * 1.5).toFixed(2)) } });
      } else {
        const pictures = Object.values(doc.sequences).flatMap((sq) => sq.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips)).filter((c) => c.type === 'media');
        const c = pictures.length ? pick(pictures) : null;
        const n = c ? Math.max(4, T.frameIndexAt(c.duration, rate)) : 30, a = int(n - 3);
        steps.push({ op: 'replace_clip_keyframes', args: { clipId: c?.id ?? 'clp_none', property: 'scale', from: f(a), to: f(a + 3), keys: [{ time: f(a), value: 1, easing: 'hold' }, { time: f(a + 1), value: 1.18, easing: 'hold' }, { time: f(a + 2), value: 1.18, easing: 'ease-out' }, { time: f(a + 3), value: 1 }] } });
      }
    }
    const fault = rnd();
    if (fault < 0.03) steps.push({ op: 'freeze_frame', args: { clipId: 'clp_none', at: f(0), duration: f(10) } });
    else if (fault < 0.06) steps.push({ op: 'add_clip', args: { assetId: { $asset: 'boom' }, start: f(0) } });
    else if (fault < 0.09) steps.push({ op: 'add_track', args: { kind: 'audio' }, bind: steps.find((x) => x.bind)?.bind ?? 'x' }, { op: 'add_track', args: { kind: 'audio' }, bind: 'x' });
    else if (fault < 0.12) steps.push({ op: 'set_clip_gain', args: { clipId: { $ref: 'nobody' }, gain: 0.5 } });
    else if (fault < 0.14) for (let i = 0; i < 7; i++) steps.push({ op: 'add_track', args: { kind: 'audio' } });
    if (!steps.length) steps.push({ op: 'add_text', args: { text: 'הופ', start: f(at), duration: f(15) } });
    return { op: 'apply_take', args: { take: { snap: pick(['off', 'beat', 'half'] as const), tempo: pick(['half', 'normal', 'double'] as const), parity: pick([0, 1] as const), strength: Number(rnd().toFixed(2)), taps: hits + int(3), hits, held: int(3), summary: [`fuzz take of ${hits} hits`] }, steps } };
  };
  /**
   * A random add_builtin_music call (ADR-0022; internal: a driver commits it with allowInternal, as the server does): a track of
   * a style, a number of bars and a seed with its known grid, sometimes placed on the timeline; now and then the same track
   * again (deduplicated), or a malformed grid or a file that is not built-in music (refused).
   */
  const genMusic = (): OpCall => {
    const styleId = pick(['music.festive', 'music.calm', 'music.cinematic']);
    const layout = musicLayout(styleId, pick([4, 6, 13]));
    const seedOf = int(3);
    const asset = { kind: 'audio' as const, name: `${styleId}.wav`, contentHash: `sha256:${sha256Hex(`${styleId}/${layout.bars}/${seedOf}`)}`, byteSize: 44 + 4 * layout.totalFrames, container: 'wav', mimeType: 'audio/wav', duration: layout.duration, audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated' as const, importedAt: '2026-11-17T00:00:00Z', importedBy: 'system', procedural: { id: styleId, version: 1, generator: MUSIC_GENERATOR, params: musicProvenanceParams(layout, seedOf) } } };
    const grid = knownGridOf(layout, seedOf, '2026-11-17T00:00:00Z');
    const fault = rnd();
    const g = fault < 0.05 ? { ...grid, beats: [...grid.beats].reverse() } : fault < 0.08 ? { ...grid, beats: [...grid.beats, layout.duration] } : fault < 0.1 ? { ...grid, sections: [...grid.sections].reverse() } : grid;
    const a = fault > 0.96 ? { ...asset, provenance: { ...asset.provenance, procedural: { id: 'sfx.pop', version: 1, generator: 'fuzz' } } } : asset;
    return { op: 'add_builtin_music', args: { asset: a, grid: g, ...(rnd() < 0.6 ? { place: { start: rnd() < 0.9 ? fr() : T.rt(1, 1000) } } : {}) } };
  };
  /**
   * The content library (wave 7 library track). `genLibrary(doc)` returns a random add_credits_card call (public; `gen` draws it once
   * LIBRARY_OPS_BUILT): sometimes on an unknown sequence, sometimes with an out-of-range length (both refused by the schema or the op).
   * `genLibraryUse()` returns a random use_library_item call (internal; a driver commits it with allowInternal, as the server does):
   * records under CC0, CC BY (with and without credit), CC BY-NC, ND, an unknown custom licence and the allow-listed custom row,
   * flags right and wrong, the same content again (deduplicated or record attached), and now and then no record at all (refused).
   */
  const genLibrary = (doc: ProjectDocument): OpCall => {
    const seqs = Object.keys(doc.sequences);
    return { op: 'add_credits_card', args: { ...(rnd() < 0.3 ? { sequenceId: rnd() < 0.9 ? pick(seqs) : 'seq_none' } : {}), ...(rnd() < 0.5 ? { seconds: pick([3, 4, 8, 20, 2, 21]) } : {}), ...(rnd() < 0.4 ? { lang: pick(['he', 'en'] as const) } : {}) } };
  };
  const genLibraryUse = (): OpCall => {
    const licences: [string, Record<string, unknown>][] = [
      ['CC0-1.0', {}], ['CC-BY-4.0', { credit: { text: 'Song Composer (example.invalid)', placement: 'description' } }], ['CC-BY-4.0', {}],
      ['CC-BY-NC-4.0', { credit: { text: 'NC Composer', placement: 'either' } }], ['CC-BY-NC-4.0', { credit: { text: 'NC Composer', placement: 'either' }, flags: { nonCommercial: true, diskOnly: true } }],
      ['CC-BY-ND-4.0', {}], ['custom:unknown-source', {}], ['custom:musopen-flac', { flags: { diskOnly: true } }],
    ];
    const [id, extra] = pick(licences);
    const k = int(4);
    const record = { itemId: `synthetic/${k}.wav`, sourceId: id.startsWith('custom:') ? id.slice(7) : 'synthetic', kind: 'sound' as const, title: `Fuzz ${k}`, sourceSha256: sha256Hex(`lib${k}`), ledger: { item: `synthetic/${k}` }, licence: { id }, flags: {}, ...extra };
    const asset = { kind: 'audio' as const, name: `lib${k}.wav`, contentHash: `sha256:${rnd() < 0.15 ? '2'.repeat(64) : sha256Hex(`lib${k}`)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(2 + k, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: { origin: 'upload' as const, importedAt: '2026-11-25T00:00:00Z', importedBy: 'fuzz', ...(rnd() < 0.95 ? { library: record } : {}) } };
    return { op: 'use_library_item', args: { asset } };
  };
  /**
   * «מה יש בקליפ» (wave 8 understand; internal: the describe job commits it with allowInternal). `genFootageNotes(doc)` returns a random
   * attach_footage_notes call: one to three items naming picture assets (sometimes a sound file, a missing id, the same id twice), counts
   * that add up (sometimes not), a photo with one span (sometimes two), truncated now and then. Not drawn by `gen`.
   */
  const genFootageNotes = (doc: ProjectDocument): OpCall => {
    const lib = Object.values(doc.assets);
    const anyId = () => (lib.length && rnd() < 0.9 ? pick(lib).id : 'ast_none');
    const n = 1 + int(3);
    const items = Array.from({ length: n }, (_, k) => {
      const assetId = k > 0 && rnd() < 0.1 ? 'dup' : anyId();
      const a = Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId] : undefined;
      const spans = a?.kind === 'image' ? (rnd() < 0.9 ? 1 : 2) : int(40);
      const described = int(spans + 1);
      const failed = rnd() < 0.9 ? spans - described : spans - described + 1;
      return { assetId, producer: sha256Hex(`p${int(3)}`).slice(0, 16), model: pick(['TEST-DOUBLE-describer/1', 'qwen3-vl-2b', 'claude-haiku-5-5']), data: `sha256:${sha256Hex(`n${k}${int(9)}`)}`, spans, described, failed, ...(rnd() < 0.1 ? { truncated: true as const } : {}) };
    });
    if (items.length > 1 && items[1]!.assetId === 'dup') items[1]!.assetId = items[0]!.assetId;
    return { op: 'attach_footage_notes', args: { method: 'fuzz notes', createdAt: '2026-11-26T00:00:00Z', items } };
  };
  /**
   * «הצעות סאונד» (wave 8 sounddesign; internal: the apply route commits it with allowInternal). `genSoundDesign(doc)` returns a random
   * apply_sound_suggestions call: one to three of the ten sounds as generated assets (sometimes a procedural id that is not one of the
   * ten, a music asset, or a placement whose sound has no asset), the run's track or a new one, one to four placements anchored on clips
   * of the main sequence (sometimes a missing clip, a key given twice, a start off the frame grid, a gain above the cap), the run's id
   * when one exists (sometimes a wrong one). Not drawn by `gen`.
   */
  const genSoundDesign = (doc: ProjectDocument): OpCall => {
    const seq = doc.sequences[doc.mainSequenceId]!;
    const clips = seq.tracks.flatMap((t) => t.clips);
    const run = soundDesignRunOf(doc);
    const sounds = Array.from({ length: 1 + int(3) }, () => pick(SOUND_DESIGN_SOUNDS));
    const peak = () => (rnd() < 0.1 ? null : -int(30) - rnd());
    const assets = [...new Map(sounds.map((s) => [s.id, s])).values()].map((s) => {
      const pid = rnd() < 0.05 ? 'sfx.boom' : rnd() < 0.03 ? 'music.calm' : s.id;
      return { sfxId: s.id, peakDbfs: peak(), asset: { kind: 'audio' as const, name: `${s.id}.wav`, contentHash: `sha256:${sha256Hex(`sd${s.id}${int(2)}`)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: s.seconds, audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'fuzz', procedural: { id: pid, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } } };
    });
    const n = 1 + int(4);
    const placements = Array.from({ length: n }, (_, k) => {
      const anchor = clips.length && rnd() < 0.92 ? pick(clips).id : 'clp_none';
      const kind = pick(CUE_KINDS);
      const s = rnd() < 0.05 ? pick(SOUND_DESIGN_SOUNDS) : pick(sounds);
      const a = assets.find((x) => x.sfxId === s.id);
      const cap = soundGainCap(a?.peakDbfs ?? null);
      const at = int(300);
      return { key: k > 0 && rnd() < 0.08 ? `${kind}:dup` : `${kind}:${anchor}${k}`, kind, anchorClipId: anchor, cueAt: f(at), sfxId: s.id, start: rnd() < 0.95 ? f(at) : T.rt(1, 1000), gain: rnd() < 0.9 ? Math.round(cap * rnd() * 1e4) / 1e4 : Math.min(1, cap + 0.1) };
    });
    const track = run && rnd() < 0.85 ? { trackId: rnd() < 0.95 ? run.params.trackId : 'trk_none' } : { create: true as const, name: 'אפקטים קוליים' };
    const audio = seq.tracks.filter((t) => t.kind === 'audio').map((t) => t.id);
    return { op: 'apply_sound_suggestions', args: { ...(run ? { runId: rnd() < 0.95 ? run.run.id : 'rrn_none' } : {}), assets, track, duck: 'create' in track && audio.length && rnd() < 0.4 ? { sourceTrackIds: [pick(audio)] } : null, placements, steps: ['fuzz sound suggestions'] } };
  };
  /**
   * «הקלטה» (wave 8 capture; public). `genCapture()` returns a random place_recording call: one to three takes — screen and camera on the
   * fuzz video, voice on the fuzz music (sometimes a role on the wrong kind, or a role given twice), each at a frame-aligned start
   * (sometimes off the grid), with an exact sourceIn at timescale 10⁶ (sometimes past the file's end) and now and then an explicit
   * duration; a picture-in-picture layout with one screen and one camera mostly, sometimes without the pair; lane names now and then.
   * Drawn by `gen` behind CAPTURE_OPS_BUILT and never in the v1 replay corpus.
   */
  const genCapture = (): OpCall => {
    const roles = (['screen', 'camera', 'voice'] as const).filter(() => rnd() < 0.6);
    if (roles.length === 0) roles.push(pick(['screen', 'camera', 'voice'] as const));
    if (roles.length < 3 && rnd() < 0.05) roles.push(roles[0]!);
    const at = int(300);
    const takes = roles.map((role) => ({
      assetId: rnd() < 0.05 ? (role === 'voice' ? vid : aud) : role === 'voice' ? aud : vid,
      role,
      start: rnd() < 0.95 ? f(at) : T.rt(1, 1000),
      ...(rnd() < 0.7 ? { sourceIn: T.rt(int(rnd() < 0.95 ? 2_000_000 : 40_000_000), 1_000_000) } : {}),
      ...(rnd() < 0.3 ? { duration: f(1 + int(90)) } : {}),
    }));
    const pair = roles.includes('screen') && roles.includes('camera');
    return { op: 'place_recording', args: { takes, ...((pair && rnd() < 0.6) || rnd() < 0.05 ? { layoutId: pick(CAPTURE_LAYOUTS) } : {}), ...(rnd() < 0.2 ? { laneNames: { screen: 'Screen', camera: 'Camera', voice: 'Voice' } } : {}) } };
  };
  /**
   * Stock sources (wave 8 `sources`; internal: the source_fetch job commits it with allowInternal). `genSource()` returns a random
   * use_source_item call: a fetched file with a source record — licences CC0, PDM, CC BY with and without credit, CC BY-NC with and
   * without its marks, CC BY-SA, CC BY-ND, provider:pixabay, unknown with and without its mark, an id outside the table — a link record on a non-link provider, a hash that differs from
   * the record's, and sometimes no record. Not drawn by `gen`. Until W1 builds the body every call is refused with sources_not_built;
   * after, a licence finding is never a refusal (only the data facts of SOURCE_OP_REFUSALS are).
   */
  const genSource = (): OpCall => {
    const k = int(4);
    const hex = sha256Hex(`src${k}`);
    const credit = { text: `"Fuzz ${k}" by Someone is licensed under CC BY 4.0`, placement: 'description', due: true };
    const licences: [string, Record<string, unknown>][] = [
      ['CC0-1.0', {}], ['PDM-1.0', {}], ['CC-BY-4.0', { credit }], ['CC-BY-4.0', {}],
      ['CC-BY-NC-4.0', { credit, flags: { nonCommercial: true, notShareable: true } }], ['CC-BY-NC-4.0', { credit }],
      ['CC-BY-SA-4.0', { credit, flags: { shareAlike: true, licenceUnconfirmed: true, notShareable: true } }], ['CC-BY-ND-4.0', { credit, flags: { noDerivatives: true, licenceUnconfirmed: true, notShareable: true } }],
      ['provider:pixabay', { flags: { licenceUnconfirmed: true, notShareable: true } }], ['unknown', {}],
      // ACCEPTED: an unknown licence (a link that named none) and an id outside the table, each marked licenceUnconfirmed
      ['unknown', { licence: { id: 'unknown', name: '', from: 'none' }, flags: { licenceUnconfirmed: true, notShareable: true } }],
      ['custom:site-licence', { flags: { licenceUnconfirmed: true, notShareable: true } }],
    ];
    const [id, extra] = pick(licences);
    const provider = pick(['openverse', 'pixabay', 'wikimedia', 'link']);
    const record = { provider, itemId: `fuzz-${k}`, kind: 'sound', title: `Fuzz ${k}`, fetchedAt: '2026-11-26T00:00:00Z', sha256: hex, byteSize: 1, licence: { id, name: id, from: 'item' }, flags: {},
      ...(provider === 'link' || rnd() < 0.1 ? { link: { via: 'direct', host: 'example.invalid' } } : {}), ...extra };
    const asset = { kind: 'audio' as const, name: `src${k}.wav`, contentHash: `sha256:${rnd() < 0.15 ? '3'.repeat(64) : hex}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(2 + k, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: { origin: 'upload' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'fuzz', ...(rnd() < 0.93 ? { source: record } : {}) } };
    return { op: 'use_source_item', args: { asset } };
  };
  /**
   * Editing craft (wave 7 craft track). `genCraft(doc)` returns a random ripple_trim, paste_attributes or replace_text call: ripple
   * trims at frame times inside, at and past a clip's edges (the start edge also earlier: refused), pastes of random groups among
   * clips of every kind (a source among its targets: refused), replacements of titles with the text they hold or a stale one
   * (refused), and unknown ids. `gen` draws it once CRAFT_OPS_BUILT.
   */
  const genCraft = (doc: ProjectDocument): OpCall => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    const id = () => (clips.length && rnd() < 0.92 ? pick(clips).id : 'clp_none');
    const kind = rnd();
    if (kind < 0.45) {
      const c = clips.length ? pick(clips) : null;
      const s = c ? T.frameIndexAt(c.start, rate) : 0, d = c ? Math.max(1, T.frameIndexAt(c.duration, rate)) : 30;
      const edge = rnd() < 0.5 ? 'start' as const : 'end' as const;
      const to = edge === 'start' ? s + int(d + 2) - (rnd() < 0.1 ? 3 : 0) : s + 1 + int(2 * d);
      return { op: 'ripple_trim', args: { clipId: c?.id ?? 'clp_none', edge, to: f(Math.max(0, to)), ...(rnd() < 0.1 ? { includeLinked: false } : {}) } };
    }
    if (kind < 0.8) {
      const from = id();
      const groups = ATTRIBUTE_GROUPS.filter(() => rnd() < 0.4);
      return { op: 'paste_attributes', args: { fromClipId: from, toClipIds: Array.from({ length: 1 + int(3) }, () => (rnd() < 0.05 ? from : id())), groups: groups.length ? groups : [pick(ATTRIBUTE_GROUPS)] } };
    }
    const titles = clips.filter((c) => c.type === 'text') as Extract<(typeof clips)[number], { type: 'text' }>[];
    const t = titles.length ? pick(titles) : null;
    return { op: 'replace_text', args: { edits: [{ at: { kind: 'title', clipId: t?.id ?? 'clp_none' }, was: t && rnd() < 0.85 ? t.text : 'stale', text: pick(['נועה', 'Noa', 'שלום {name}', 'x']) }] } };
  };
  /**
   * Stabilisation (wave 7 stabilise track). `genCameraMotion(doc)` returns a random attach_camera_motion call (internal; a driver
   * commits it with allowInternal, as the job does): on a video, a still, a sound file or no file; stretches of 1–300 frames anywhere
   * in the file (overlapping, touching or apart from earlier ones), now and then past the end, with a bad first state, unequal
   * columns or an out-of-range value. `genStabilise(doc)` returns a random set_clip_stabilise or remove_camera_motion call (public;
   * `gen` draws them once STEADY_OPS_BUILT): on media clips of every kind and on unknown ids, strengths, crops, zooms, null and modes.
   */
  const genCameraMotion = (doc: ProjectDocument): OpCall => {
    const assets = Object.values(doc.assets);
    const a = rnd() < 0.93 && assets.length ? pick(assets.filter((x) => x.video).length && rnd() < 0.85 ? assets.filter((x) => x.video) : assets) : undefined;
    const frames = a?.video ? a.video.frameCount ?? 300 : 300;
    const len = 1 + int(Math.min(300, frames));
    const from = rnd() < 0.05 ? frames - int(3) : int(Math.max(1, frames - len + 1));
    const col = (amp: number) => Array.from({ length: len }, () => int(2 * amp + 1) - amp);
    const st = Array.from({ length: len }, (_, i) => (i === 0 ? (rnd() < 0.95 ? SST.start : SST.ok) : pick([SST.ok, SST.ok, SST.ok, SST.weak, SST.unknown, SST.start])));
    const dx = col(400);
    if (rnd() < 0.04) dx.pop();
    const dr = col(2000);
    if (rnd() < 0.03) dr[0] = 600_000;
    return { op: 'attach_camera_motion', args: { assetId: a?.id ?? 'ast_none', from, dx: dx.length ? dx : [0], dy: col(400), dr, dz: col(300), st, method: 'fuzz', params: { algo: 1, input: pick(['proxy', 'original']) }, createdAt: '2026-11-25T00:00:00Z' } };
  };
  const genStabilise = (doc: ProjectDocument): OpCall => {
    const media = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'media');
    if (rnd() < 0.3) {
      const ids = Object.keys(doc.assets);
      return { op: 'remove_camera_motion', args: { assetId: ids.length && rnd() < 0.9 ? pick(ids) : 'ast_none', ...(rnd() < 0.6 ? { mode: pick(['if-unused', 'unbind', 'unused-only'] as const) } : {}) } };
    }
    const clipId = media.length && rnd() < 0.92 ? pick(media).id : 'clp_none';
    if (rnd() < 0.15) return { op: 'set_clip_stabilise', args: { clipId, stabilise: null } };
    return { op: 'set_clip_stabilise', args: { clipId, stabilise: { ...(rnd() < 0.7 ? { strength: pick([1, 5, 50, 77, 100]) } : {}), ...(rnd() < 0.3 ? { maxCrop: pick([1, 10, 15, 50]) } : {}), ...(rnd() < 0.2 ? { zoomPm: pick([1000, 1010, 1500, 2000]) } : {}) } } };
  };
  /**
   * Marked ranges «פנינים» (wave 7 pearls track). `genPearls(doc)` returns a random add_source_range, update_source_range or
   * remove_source_range call (public; `gen` draws them once SOURCE_RANGE_OPS_BUILT): on every kind of file and on unknown ids, spans
   * on frame edges and off them (a word edge), half spans, spans past the end or reversed (refused), whole files, presence tags with
   * and without people, labels with a line break (refused), the project's people, an unknown person and a repeated one.
   */
  const genPearls = (doc: ProjectDocument): OpCall => {
    const assets = Object.values(doc.assets);
    const ranges = Object.keys(doc.sourceRanges ?? {});
    const people = Object.keys(doc.people ?? {});
    const a = assets.length && rnd() < 0.93 ? pick(assets) : undefined;
    const dur = a ? T.toSeconds(a.duration) : 5;
    const t = (x: number) => (rnd() < 0.5 ? T.frameTime(Math.max(0, Math.round(x * 30)), { num: 30, den: 1 }) : T.rt(Math.max(0, Math.round(x * 1000)), 1000));
    const span = (): Record<string, unknown> => {
      const r = rnd();
      if (r < 0.2) return {};
      if (r < 0.25) return { start: t(dur * rnd()) };
      const s0 = dur * rnd() * 0.9, e0 = r < 0.3 ? s0 - 0.5 : r < 0.35 ? dur + 1 : s0 + 0.04 + rnd() * (dur - s0);
      return { start: t(s0), end: t(e0) };
    };
    const tag = (): string[] => Array.from({ length: int(3) }, () => (people.length && rnd() < 0.85 ? pick(people) : 'per_none'));
    const label = () => pick(['', 'סופגנייה של דינוזאורים', 'Noa laughs', 'two\nlines', 'נועה'.repeat(int(3) + 1)]);
    const kind = rnd();
    if (kind < 0.5 || !ranges.length) {
      const presence = rnd() < 0.2;
      return { op: 'add_source_range', args: { assetId: a?.id ?? 'ast_none', ...(presence ? { kind: 'presence' } : rnd() < 0.2 ? { kind: 'pearl' } : {}), ...(presence ? (rnd() < 0.8 ? {} : span()) : span()), ...(presence ? (rnd() < 0.1 ? { label: 'x' } : {}) : rnd() < 0.7 ? { label: label() } : {}), ...(rnd() < (presence ? 0.9 : 0.4) ? { people: tag() } : {}) } };
    }
    const rangeId = rnd() < 0.92 ? pick(ranges) : 'rng_none';
    if (kind < 0.85) {
      const r = rnd();
      return { op: 'update_source_range', args: { rangeId, ...(r < 0.3 ? span() : r < 0.4 ? { whole: true } : {}), ...(rnd() < 0.4 ? { label: label() } : {}), ...(rnd() < 0.3 ? { people: rnd() < 0.2 ? [] : tag() } : {}) } };
    }
    return { op: 'remove_source_range', args: { rangeId } };
  };
  /**
   * Music that fits the film (wave 7 musicfit track). `genMusicFit(doc)` returns a random set_clip_impact or sync_impact call (public;
   * `gen` draws them once MUSICFIT_OPS_BUILT): on clips of every kind (stills, freeze frames, titles, sound, reversed and sped-up
   * clips) and unknown ids; moments on frame edges and off them, inside the part shown, outside it, past the file's end and negative
   * (refused by the schema or the op); null to clear; sync to beat or bar with every pick, with and without a moment, with and without
   * music under it.
   */
  const genMusicFit = (doc: ProjectDocument): OpCall => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    // most draws on a picture clip that plays a file (the case sync_impact is for); the rest on any clip, or an unknown id
    const pictures = Object.values(doc.sequences).flatMap((s) => s.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips)).filter((x) => x.type === 'media');
    const c = pictures.length && rnd() < 0.6 ? pick(pictures) : clips.length && rnd() < 0.93 ? pick(clips) : undefined;
    const clipId = c?.id ?? 'clp_none';
    const asset = c && c.type === 'media' && Object.hasOwn(doc.assets, c.assetId) ? doc.assets[c.assetId] : undefined;
    const dur = asset ? T.toSeconds(asset.duration) : 5;
    // half of the moments inside the part the clip shows (forward, speed 1 reading), so sync_impact meets music under a shown moment
    const shown = c && c.type === 'media' ? { from: T.toSeconds(c.sourceIn), len: T.toSeconds(c.duration) } : null;
    const at = (): T.RationalTime => { const x = shown && rnd() < 0.5 ? shown.from + rnd() * shown.len : rnd() < 0.1 ? dur + 0.5 : rnd() * dur; return rnd() < 0.5 ? T.frameTime(Math.max(0, Math.round(x * 30)), { num: 30, den: 1 }) : T.rt(Math.max(0, Math.round(x * 1000)), 1000); };
    if (rnd() < 0.45) return { op: 'set_clip_impact', args: { clipId, moment: rnd() < 0.15 ? null : at() } };
    // half of the syncs on a picture clip with measured music under its middle, the moment shown there (so some are accepted)
    const underMusic = rnd() < 0.5 ? pictures.filter((x): x is MediaClip => x.type === 'media' && !x.freeze && doc.assets[x.assetId]?.kind !== 'image' && !!musicAt(doc, T.add(x.start, T.rt(BigInt(x.duration.value), x.duration.timescale * 2)))) : [];
    if (underMusic.length) {
      const u = pick(underMusic);
      const mid = T.add(u.start, T.rt(BigInt(u.duration.value) * BigInt(1 + int(98)), u.duration.timescale * 100));
      return { op: 'sync_impact', args: { clipId: u.id, to: rnd() < 0.7 ? 'beat' : 'bar', moment: sourceAt(u, mid), ...(rnd() < 0.5 ? { pick: pick(['nearest', 'earlier', 'later'] as const) } : {}) } };
    }
    return { op: 'sync_impact', args: { clipId, to: rnd() < 0.7 ? 'beat' : 'bar', ...(rnd() < 0.4 ? { moment: at() } : {}), ...(rnd() < 0.5 ? { pick: pick(['nearest', 'earlier', 'later'] as const) } : {}) } };
  };
  /**
   * Versions for an audience (wave 8 audiences track). `genAudience(doc)` returns a random add_audience_version, update_audience_version
   * or set_audience_keep call (public; `gen` draws them once AUDIENCE_PROJECTION_BUILT): both profiles, with and without a name; on
   * audience versions mostly, sometimes on a plain format or an unknown id (refused); levels inside and outside −20..0 and null; roles
   * on sound tracks, picture tracks and unknown tracks; every keep rule on clips of every kind (title_size in a calm version refused).
   */
  /**
   * «למדו אותי פעם אחת» (wave 8 teach). `genLesson(doc)` returns a random apply_lesson call (public; `gen` draws it once LESSON_OPS_BUILT):
   * a source clip and 1–4 targets of any kind (sometimes the source itself, an unknown id or a target named twice: refused or counted
   * once); 1–3 parts from a menu of learnable steps (trims by ±frames on either edge, gain, fades, a look, a merged grade, a transform,
   * an effect life with its own $ref, a transition with $frames, a sound preset), sometimes in the wrong part, with a literal clip id,
   * an unknown $-key, a never-carried argument or a non-learnable op (all refused whole by validation). W1 extends the menu.
   */
  const genLesson = (doc: ProjectDocument): OpCall => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    const ids = clips.map((c) => c.id);
    const any = () => (ids.length && rnd() < 0.93 ? pick(ids) : 'clp_none');
    const src = any();
    const targets = Array.from({ length: 1 + int(4) }, () => (rnd() < 0.05 ? src : any()));
    const slot = { $slot: rnd() < 0.8 ? 'clip' : 'sound' };
    const by = () => T.frameTime(1 + int(12), rate);
    const steps: Record<string, () => { kind: string; steps: { op: string; args: Record<string, unknown>; bind?: string }[] }> = {
      trim: () => { const edge = pick(['start', 'end'] as const); return { kind: 'trim', steps: [{ op: 'trim_clip', args: { clipId: slot, edge, to: { $edge: edge, by: rnd() < 0.5 ? by() : T.sub(T.ZERO, by()) } } }] }; },
      gain: () => ({ kind: 'gain', steps: [{ op: 'set_clip_gain', args: { clipId: slot, gain: pick([0, 0.5, 0.7, 1, 2]) } }] }),
      fades: () => ({ kind: 'fades', steps: [{ op: 'set_clip_fades', args: { clipId: slot, fadeIn: { $dur: by() }, ...(rnd() < 0.5 ? { fadeOut: { $dur: by() } } : {}) } }] }),
      look: () => ({ kind: 'look', steps: [{ op: 'apply_look', args: { clipId: slot, lookId: pick(['warm-sun', 'skin-warm', 'look_none']) } }, ...(rnd() < 0.5 ? [{ op: 'set_colour_grade', args: { clipId: slot, mode: 'merge', params: { contrast: pick([0.9, 1.1, 1.3]) } } }] : [])] }),
      transform: () => ({ kind: 'transform', steps: [{ op: 'set_clip_transform', args: { clipId: slot, transform: { scale: pick([0.5, 1, 1.2]), ...(rnd() < 0.5 ? { x: pick([-0.2, 0, 0.3]) } : {}) } } }] }),
      effect: () => ({ kind: 'effect', steps: [{ op: 'add_effect', args: { clipId: slot, type: pick(['blur.gaussian', 'color.adjust', 'time.echo']), ...(rnd() < 0.3 ? { params: {} } : {}) }, bind: 'fx' }, ...(rnd() < 0.5 ? [{ op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, enabled: false } }] : [])] }),
      transition: () => ({ kind: 'transition', steps: [{ op: 'set_transition', args: { clipId: slot, type: pick(['dissolve', 'wipe-left']), frames: { $frames: 1 + int(20), rate } } }] }),
      soundFx: () => ({ kind: 'soundFx', steps: [{ op: 'apply_audio_preset', args: { clipId: slot, presetId: pick([...AUDIO_PRESETS.map((p) => p.id), null]) } }] }),
      // W1's menu: every other step op of the table, with the bindings each carries
      speed: () => ({ kind: 'speed', steps: [pick([
        { op: 'set_clip_speed', args: { clipId: slot, speed: pick([0.5, 1, 1.5, 2]), ...(rnd() < 0.2 ? { includeLinked: false } : {}) } },
        { op: 'set_clip_reverse', args: { clipId: slot, reverse: rnd() < 0.6 } },
        { op: 'set_clip_pitch', args: { clipId: { $slot: 'sound' }, keepPitch: rnd() < 0.6 } },
      ])] }),
      motion: () => ({ kind: 'motion', steps: [rnd() < 0.5
        ? { op: 'apply_motion_preset', args: { clipId: slot, presetId: pick(['motion.in.fade', 'motion.in.pop', 'motion.out.fade']), ...(rnd() < 0.5 ? { frames: { $frames: 1 + int(30), rate } } : {}) } }
        : { op: 'animate_clip', args: { clipId: slot, in: pick(['fade', 'pop']), ...(rnd() < 0.5 ? { inFrames: { $frames: 1 + int(30), rate } } : {}) } }] }),
      title: () => ({ kind: 'title', steps: [pick([
        { op: 'apply_text_preset', args: { clipId: slot, presetId: pick(['clean-white', 'bold-shadow', 'preset_none']) } },
        { op: 'update_text', args: { clipId: slot, style: { color: pick(['#FF0000', '#FFFFFF']), ...(rnd() < 0.3 ? { fontFamily: 'Heebo' } : {}) } } },
        { op: 'set_text_animation', args: { clipId: slot, animation: rnd() < 0.2 ? null : { in: 'fade', inFrames: { $frames: 1 + int(30), rate } } } },
      ])] }),
      blend: () => ({ kind: 'effect', steps: [{ op: 'set_clip_blend', args: { clipId: slot, mode: pick(['normal', 'screen', 'multiply']) } }] }),
      effectLife: () => ({ kind: 'effect', steps: [
        rnd() < 0.5 ? { op: 'add_effect', args: { clipId: slot, type: 'time.echo', params: { delay: { $frames: 1 + int(8), rate }, mode: 'trail' } }, bind: 'e' } : { op: 'add_effect', args: { clipId: slot, type: 'blur.gaussian', params: { radius: 0.05 } }, bind: 'e' },
        ...(rnd() < 0.5 ? [{ op: 'set_effect_modulator', args: { clipId: slot, effectId: { $ref: 'e', out: 'effectId' }, param: 'radius', modulator: { depth: 0.02 } } }] : []),
      ] }),
      transitionOptions: () => ({ kind: 'transition', steps: [{ op: 'set_transition', args: { clipId: slot, type: 'dissolve', frames: { $frames: 1 + int(20), rate } } }, { op: 'set_transition_options', args: { clipId: slot, sync: rnd() < 0.7 ? 'beat' : null } }] }),
      soundEffect: () => ({ kind: 'soundFx', steps: [{ op: 'add_audio_effect', args: { clipId: slot, type: pick(['space.reverb', 'voice.telephone']), params: { amount: pick([0.3, 0.9]) }, ...(rnd() < 0.3 ? { enabled: false } : {}) } }] }),
      stabilise: () => ({ kind: 'stabilise', steps: [{ op: 'set_clip_stabilise', args: { clipId: slot, stabilise: rnd() < 0.2 ? null : { strength: 1 + int(100), ...(rnd() < 0.3 ? { maxCrop: pick([5, 20]) } : {}) } } }] }),
    };
    const keys = Object.keys(steps);
    const parts = Array.from({ length: 1 + int(3) }, (_, i) => ({ key: `p${i}`, ...steps[pick(keys)]!() }));
    const r = rnd();
    if (r < 0.04) parts[0]!.kind = pick([...LESSON_PART_ORDER]); // the wrong part: refused
    else if (r < 0.07) parts[0]!.steps[0]!.args.clipId = any(); // a literal clip: refused
    else if (r < 0.09) parts[0]!.steps[0]!.args.$frames = 1; // an unknown $-key: refused
    else if (r < 0.11) parts[0]!.steps.push({ op: 'add_person', args: { name: 'x' } }); // not a step op: refused
    return { op: 'apply_lesson', args: { sourceClipId: src, targets, parts } };
  };
  const genAudience = (doc: ProjectDocument): OpCall => {
    const all = Object.values(doc.variants ?? {});
    const aud = all.filter((v) => v.audience);
    const variantId = aud.length && rnd() < 0.85 ? pick(aud).id : all.length && rnd() < 0.7 ? pick(all).id : 'var_none';
    const r = rnd();
    if (r < 0.3 || !aud.length) return { op: 'add_audience_version', args: { profile: pick(['calm', 'grandparents'] as const), ...(rnd() < 0.4 ? { name: pick(['רגועה', 'לסבא וסבתא', 'Calm']) } : {}) } };
    if (r < 0.55) {
      const tracks = Object.values(doc.sequences).flatMap((s) => s.tracks);
      const audio = tracks.filter((t) => t.kind === 'audio');
      const trackId = audio.length && rnd() < 0.8 ? pick(audio).id : tracks.length && rnd() < 0.7 ? pick(tracks).id : 'trk_none';
      return { op: 'update_audience_version', args: { variantId, ...(rnd() < 0.5 ? { musicDb: rnd() < 0.15 ? null : rnd() < 0.1 ? 3 : -int(21) } : {}), ...(rnd() < 0.5 ? { sound: { trackId, role: pick(['music', 'speech', 'other', null] as const) } } : {}), ...(rnd() < 0.2 ? { name: 'גרסה' } : {}) } };
    }
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    return { op: 'set_audience_keep', args: { variantId, clipId: clips.length && rnd() < 0.92 ? pick(clips).id : 'clp_none', rule: pick([...KEEP_RULES]), keep: rnd() < 0.7 } };
  };
  /**
   * Trip maps (wave 8 tripmap track). `genTripMap(doc)` returns a random add_trip_map, update_trip_map or time_trip_map call (public;
   * `gen` draws them once MAP_OPS_BUILT): 2–12 stops mostly (sometimes 1 or 13), micro-degree coordinates off the 0.01° grid (the op
   * rounds), latitudes now and then beyond ±80°, repeated places, empty and 41-letter names, hidden stops, travel modes (sometimes on
   * stop 0), times on every stop, on none or on some; updates and timings on map clips mostly, sometimes on another clip or an unknown id.
   */
  const genTripMap = (doc: ProjectDocument): OpCall => {
    const maps = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'drawn' && c.drawn.kind === 'map');
    const others = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).filter((c) => !(c.type === 'drawn' && c.drawn.kind === 'map'));
    const clipId = maps.length && rnd() < 0.85 ? pick(maps).id : others.length && rnd() < 0.7 ? pick(others).id : 'clp_none';
    const stops = () => {
      const n = rnd() < 0.9 ? 2 + int(11) : pick([1, 13]);
      const timed = rnd() < 0.2 ? 'all' : rnd() < 0.1 ? 'some' : 'none';
      let at = int(30);
      return Array.from({ length: n }, (_, i) => {
        at += 1 + int(rnd() < 0.9 ? 90 : 20);
        const same = i > 0 && rnd() < 0.04;
        return {
          name: rnd() < 0.03 ? '' : rnd() < 0.02 ? 'א'.repeat(41) : pick(['תל אביב', 'ירושלים', 'אילת', 'London', 'פטרה', 'חיפה']),
          lon: same ? 34_770_000 : int(360_000_001) - 180_000_000, lat: same ? 32_080_000 : int(rnd() < 0.95 ? 160_000_001 : 180_000_001) - (rnd() < 0.95 ? 80_000_000 : 90_000_000),
          ...(i > 0 || rnd() < 0.05 ? (rnd() < 0.7 ? { via: pick([...MAP_MODES]) } : {}) : {}),
          ...(rnd() < 0.08 ? { hidden: true as const } : {}),
          ...(timed === 'all' || (timed === 'some' && rnd() < 0.5) ? { at } : {}),
        };
      });
    };
    const r = rnd();
    if (r < 0.45 || !maps.length) return { op: 'add_trip_map', args: { start: fr(), duration: f(30 + int(400)), stops: stops(), ...(rnd() < 0.5 ? { look: pick([...MAP_LOOKS]) } : {}) } };
    if (r < 0.75) return { op: 'update_trip_map', args: { clipId, ...(rnd() < 0.6 ? { stops: stops() } : {}), ...(rnd() < 0.5 ? { look: pick([...MAP_LOOKS]) } : {}) } };
    return { op: 'time_trip_map', args: { clipId, to: rnd() < 0.6 ? 'even' : 'bars' } };
  };
  /**
   * «תמונה חיה» (wave 8 living track). `genLiving(doc)` returns a random set_clip_depth or (once LIVING_BUILT) set_living_picture call:
   * mostly on a photo clip, sometimes on a video, a title or an unknown id (refused notPhoto / not_found); depths within the caps,
   * now and then an odd stroke (refused depth_invalid) or null (refused while a living picture is on the clip); moves, amounts that fit
   * and amounts above the comfort cap (refused living_too_fast with max), curves, remove.
   */
  const genLiving = (doc: ProjectDocument): OpCall => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
    const photos = clips.filter((c) => c.type === 'media' && doc.assets[c.assetId]?.kind === 'image');
    const clipId = photos.length && rnd() < 0.8 ? pick(photos).id : clips.length && rnd() < 0.9 ? pick(clips).id : 'clp_none';
    const stroke = () => { const n = 1 + int(6); const pts = Array.from({ length: 2 * n }, () => int(1001)); if (rnd() < 0.05) pts.pop(); return { layer: pick(['near', 'far'] as const), size: 5 + int(296), pts }; };
    const depth = () => ({ v: 1 as const, base: rnd() < 0.6 ? { kind: 'ramp' as const, horizon: int(1000) } : { kind: 'flat' as const }, strokes: Array.from({ length: int(5) }, stroke) });
    if (!LIVING_BUILT || rnd() < 0.5) return { op: 'set_clip_depth', args: { clipId, depth: rnd() < 0.12 ? null : depth() } };
    return { op: 'set_living_picture', args: { clipId, ...(rnd() < 0.15 ? { remove: true as const } : { ...(rnd() < 0.7 ? { depth: depth() } : {}), ...(rnd() < 0.6 ? { move: pick(['push', 'slide'] as const) } : {}), ...(rnd() < 0.6 ? { amount: pick([0.1, 0.25, 0.5, 0.75, 1]) } : {}), ...(rnd() < 0.4 ? { curve: pick(['ease-in-out', 'linear', 'gentle'] as const) } : {}) }) } };
  };
  /**
   * «ציור חי» (wave 8 ink). `genInk(doc)` returns a random add_ink (1–4 strokes of 1–40 points around the frame centre, every brush,
   * mixed-case colours, sometimes a long one, a bad time list, uneven arrays, a point too far or a pause too long — each refused with
   * its ink row; with and without duration and track) or edit_ink (play, speed, fadeOut on drawings mostly, sometimes on a title or
   * an unknown clip, refused; sometimes nothing to change, refused).
   */
  const genInk = (doc: ProjectDocument): OpCall => {
    const all = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips.map((c) => ({ c, t }))));
    const inks = all.filter((x) => x.c.type === 'drawn' && x.c.drawn.kind === 'ink');
    if (inks.length && rnd() < 0.35) {
      const r = rnd();
      const clipId = r < 0.85 ? pick(inks).c.id : r < 0.95 && all.length ? pick(all).c.id : 'clp_none';
      const args: Record<string, unknown> = { clipId };
      if (rnd() < 0.6) args.play = pick(['drawn', 'all'] as const);
      if (rnd() < 0.3) args.speed = '1';
      if (rnd() < 0.3) args.fadeOut = true;
      return { op: 'edit_ink', args };
    }
    const stroke = () => {
      const n = 1 + int(rnd() < 0.1 ? 400 : 40);
      const x0 = int(16_000) - 8_000, y0 = int(9_000) - 4_500;
      const x = Array.from({ length: n }, (_, j) => x0 + j * (int(60) - 30));
      const y = Array.from({ length: n }, (_, j) => y0 + j * (int(60) - 30));
      // a running sum: each point 1–30 ms after the previous one (a product j·random went backwards and almost every add was refused)
      let clock = 0;
      const t = Array.from({ length: n }, (_, j) => (j === 0 ? 0 : (clock += 1 + int(30))));
      const bad = rnd();
      if (bad < 0.03) t[0] = 5; else if (bad < 0.06 && n > 1) t[n - 1] = t[n - 1]! + 70_000; else if (bad < 0.08) x[0] = 40_000; else if (bad < 0.1) y.push(0);
      return { brush: pick(['marker', 'highlighter', 'neon'] as const), color: pick(['#FFCC00', '#ff3366', '#00ffAA', '#FFFFFF']), width: pick([40, 80, 160, 240, 400]), at: int(3_000), x, y, t };
    };
    const texts = Object.values(doc.sequences).flatMap((sq) => sq.tracks).filter((t) => t.kind === 'text');
    return { op: 'add_ink', args: { start: fr(), strokes: Array.from({ length: 1 + int(4) }, stroke), ...(rnd() < 0.4 ? { duration: f(1 + int(120)) } : {}), ...(texts.length && rnd() < 0.3 ? { trackId: pick(texts).id } : {}), ...(rnd() < 0.2 ? { play: 'all' as const } : {}) } };
  };
  /**
   * «מאחורי הדמות» (wave 8 behind; core behindSubjectOps.ts). `genBehind(doc)` returns a random set_clip_subject or set_clip_behind call
   * (public; `gen` draws them once BEHIND_OPS_BUILT): mostly on picture clips (videos and stills) and titles or drawings, sometimes on
   * sound, captions or unknown ids (refused); ellipses and rectangles with and without their box, polygons of 2–34 points (with a box
   * given, refused), tiny shapes, feathers in and out of range, motion tracks of the clip's file, of another file, on a still and
   * unknown; null with and without a subject; behind on lists with repeats and media clips (refused).
   */
  const genBehind = (doc: ProjectDocument): OpCall => {
    const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips.map((c) => ({ c, t }))));
    const pics = clips.filter((x) => x.t.kind === 'video' && x.c.type === 'media');
    const words = clips.filter((x) => x.c.type === 'text' || x.c.type === 'drawn');
    const u = () => Math.round((rnd() * 1.6 - 0.8) * 1000) / 1000;
    if (rnd() < 0.35) {
      const ids = Array.from({ length: 1 + int(3) }, () => (words.length && rnd() < 0.85 ? pick(words).c.id : clips.length && rnd() < 0.8 ? pick(clips).c.id : 'clp_none'));
      return { op: 'set_clip_behind', args: { clipIds: rnd() < 0.85 ? [...new Set(ids)] : ids, behind: rnd() < 0.75 } };
    }
    const target = pics.length && rnd() < 0.85 ? pick(pics).c : clips.length && rnd() < 0.8 ? pick(clips).c : undefined;
    const clipId = target?.id ?? 'clp_none';
    if (rnd() < 0.12) return { op: 'set_clip_subject', args: { clipId, subject: null } };
    const tracks = Object.values(doc.motionTracks ?? {});
    const own = target && target.type === 'media' ? tracks.filter((t) => t.assetId === target.assetId) : [];
    const r = rnd();
    const motionTrackId = r < 0.5 ? undefined : r < 0.75 && own.length ? pick(own).id : r < 0.9 && tracks.length ? pick(tracks).id : r < 0.95 ? null : 'mtk_none';
    const feather = rnd() < 0.5 ? undefined : rnd() < 0.9 ? Math.round(rnd() * 10000) / 1e6 : 0.05;
    const extra = { ...(motionTrackId !== undefined ? { motionTrackId } : {}), ...(feather !== undefined ? { feather } : {}) };
    if (rnd() < 0.5) {
      const k = rnd() < 0.9 ? 3 + int(20) : pick([2, 33, 34]);
      const points = Array.from({ length: k }, () => [u(), u()]);
      return { op: 'set_clip_subject', args: { clipId, subject: { source: 'shape', shape: 'polygon', points, ...(rnd() < 0.08 ? { x: 0 } : {}), ...extra } } };
    }
    const tiny = rnd() < 0.05;
    const box = rnd() < 0.92 ? { x: u() / 2, y: u() / 2, width: tiny ? 0.005 : 0.05 + Math.round(rnd() * 900) / 1000, height: 0.05 + Math.round(rnd() * 900) / 1000 } : { x: 0 };
    return { op: 'set_clip_subject', args: { clipId, subject: { source: 'shape', shape: pick(['ellipse', 'rect'] as const), ...box, ...extra } } };
  };
  /**
   * The next random call among the named operations: draws from the same menu until one of them comes up (the menu grows with every
   * feature, so a driver that is about a few operations would otherwise meet them too rarely to say anything about them).
   */
  const genFocused = (doc: ProjectDocument, ops: readonly string[]): OpCall => {
    let call = gen(doc);
    for (let i = 0; i < 400 && !ops.includes(call.op); i++) call = gen(doc);
    return call;
  };
  /**
   * «ייבוא ציר זמן» (wave 8 interchange; internal: the import route commits it with allowInternal). `genTimelineImport(doc)` returns a
   * random apply_timeline_import call as the planner would make it, with the cases the op must SKIP rather than refuse (C10): one to
   * three picture and sound tracks (sometimes off), one to six clips per track on the frame grid, mostly back to back, sometimes
   * overlapping, a source past the end of the file, an unknown or a lut asset, a start off the grid, a freeze on a sound file, a speed
   * ratio, a reverse; dissolves (sometimes without handle), audio crossfades, link keys shared by a picture and a sound (sometimes with
   * different lengths), and markers (sometimes off the grid). Sometimes nothing at all (ix_empty). Not drawn by `gen` (the v1 corpus and
   * the goldens keyframe-replay and ripple-delete-golden do not move).
   */
  const genTimelineImport = (doc: ProjectDocument): OpCall => {
    const assets = Object.values(doc.assets);
    const kinded = (k: string) => assets.filter((a) => a.kind === k).map((a) => a.id);
    const pics = [...kinded('video'), ...kinded('image')], sounds = [...kinded('audio'), ...kinded('video')];
    const anyAsset = () => (rnd() < 0.05 ? 'ast_none' : rnd() < 0.03 && kinded('lut').length ? pick(kinded('lut')) : pick(assetIds));
    const tracks = rnd() < 0.04 ? [] : Array.from({ length: 1 + int(3) }, (_, ti) => {
      const kind = ti === 0 || rnd() < 0.5 ? 'video' as const : 'audio' as const;
      let at = int(60);
      const clips = Array.from({ length: 1 + int(6) }, (_, ci) => {
        const len = 1 + int(90);
        const start = rnd() < 0.95 ? f(at) : T.add(f(at), T.rt(1, 1000));
        at += rnd() < 0.85 ? len : rnd() < 0.5 ? Math.max(0, len - 5) : len + int(30);
        const pool = kind === 'video' ? pics : sounds;
        const speed = rnd() < 0.15 ? pick([{ num: 1, den: 2 }, { num: 2, den: 1 }, { num: 3, den: 2 }]) : undefined;
        return {
          key: `t${ti}c${ci}`, assetId: pool.length && rnd() < 0.9 ? pick(pool) : anyAsset(), start, duration: f(len),
          sourceIn: f(rnd() < 0.9 ? int(120) : 100_000), ...(speed ? { speed } : {}), ...(rnd() < 0.05 ? { reverse: true as const } : {}),
          ...(rnd() < 0.05 ? { freeze: true as const } : {}), gain: rnd() < 0.9 ? 1 : 0.5,
          ...(ci > 0 && kind === 'video' && rnd() < 0.2 ? { transitionIn: { type: pick(['dissolve', 'dip-black'] as const), frames: 1 + int(rnd() < 0.8 ? 12 : 150) } } : {}),
          ...(ci > 0 && kind === 'audio' && rnd() < 0.2 ? { crossfadeIn: f(1 + int(rnd() < 0.8 ? 6 : 200)) } : {}),
          ...(rnd() < 0.25 ? { linkKey: `l${ci}` } : {}),
        };
      });
      return { kind, name: kind === 'video' ? `V${ti + 1}` : `A${ti + 1}`, ...(rnd() < 0.1 ? { off: true as const } : {}), clips };
    });
    const markers = Array.from({ length: int(4) }, () => ({ time: rnd() < 0.95 ? f(int(300)) : T.rt(1, 1000), label: pick(['חסר: IMG_2041.MOV', 'marker', 'סימן']), color: pick(['blue', 'green', 'yellow', 'red', 'purple'] as const) }));
    return { op: 'apply_timeline_import', args: { name: pick(['ייבוא', 'Imported cut']), fileName: 'fuzz.otio', tracks, markers, steps: ['fuzz timeline import'] } };
  };
  /**
   * «יצירה» (wave 8 generate; internal: the generate apply route commits it with allowInternal from a held candidate). `genGeneration(doc)`
   * returns a random apply_generation call: a generated picture (PNG or JPEG, 512–2048 px) with its generation record (image or
   * image-edit with one sent picture), sometimes without the record, with a record naming other bytes or another task's kind (refused
   * by validation), or as a sound file offered for a picture clip; then place (on a new or an existing track, with or without a length),
   * replace one clip (a picture clip, a sound clip — refused gen_then_kind — or an unknown id), library only, or both place and replace
   * (refused gen_one_then). Not drawn by `gen` (the v1 corpus and the goldens keyframe-replay and ripple-delete-golden do not move).
   */
  const genGeneration = (doc: ProjectDocument): OpCall => {
    const hex = () => Array.from({ length: 64 }, () => '0123456789abcdef'[int(16)]).join('');
    const sha = `sha256:${hex()}`;
    const task = rnd() < 0.7 ? 'image' : 'image-edit';
    const sent = task === 'image-edit' ? [{ assetId: Object.keys(doc.assets)[0] ?? 'ast_none', what: 'picture', sha256: `sha256:${hex()}`, bytes: 1000 + int(9000), w: 640, h: 360, mimeType: 'image/png' }] : [];
    const of = 1 + int(4);
    const record = { v: 1, jobId: 'job_fuzz', service: 'gemini', model: 'gemini-3.1-flash-image', task: rnd() < 0.04 ? 'speech' : task, prompt: pick(['צלחת שקשוקה על שולחן עץ', 'a title card, evening light', 'בלי השלט']), params: { size: '2048x2048' }, sent, candidate: { index: int(of), of },
      cost: { estimatedCents: 6 * of, actualCents: rnd() < 0.5 ? null : 6 * of, basis: 'price-table' }, watermark: 'synthid', terms: ['gemini.synthid'], providerRequestId: null, wireStatus: 'documented-unverified',
      requestedAt: '2026-12-02T00:00:00Z', finishedAt: '2026-12-02T00:00:09Z', sha256: rnd() < 0.05 ? `sha256:${hex()}` : sha };
    const prov = { origin: 'generated', importedAt: '2026-12-02T00:00:10Z', importedBy: 'fuzz', ...(rnd() < 0.08 ? {} : { generation: record }) };
    const side = pick([512, 1024, 2048]);
    const asset = rnd() < 0.08
      ? { kind: 'audio', name: 'gen.wav', contentHash: sha, byteSize: 1000 + int(9000), container: 'wav', mimeType: 'audio/wav', duration: f(30 + int(90)), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: prov }
      : { kind: 'image', name: 'gen.png', contentHash: sha, byteSize: 1000 + int(9000), container: rnd() < 0.5 ? 'png' : 'jpeg', mimeType: 'image/png', duration: f(0), image: { width: side, height: rnd() < 0.5 ? side : Math.round((side * 9) / 16), codec: 'png', hasAlpha: false }, provenance: prov };
    const clips = Object.values(doc.sequences).flatMap((sq) => sq.tracks.flatMap((t) => t.clips));
    const media = clips.filter((c) => c.type === 'media').map((c) => c.id);
    const tracks = Object.values(doc.sequences).flatMap((sq) => sq.tracks).filter((t) => t.kind === 'video');
    const place = { start: fr(), ...(tracks.length && rnd() < 0.3 ? { trackId: pick(tracks).id } : {}), ...(rnd() < 0.5 ? { duration: f(1 + int(120)) } : {}) };
    const replaceClipId = media.length && rnd() < 0.85 ? pick(media) : 'clp_none';
    const w = rnd();
    return { op: 'apply_generation', args: { asset, ...(w < 0.45 ? { place } : w < 0.7 ? { replaceClipId } : w < 0.92 ? {} : { place, replaceClipId }) } };
  };
  return { rate, f, int, importOps, setup, aiSetup, setupInternal, gen, genFocused, genInternal, genLiving, genLife, genMusic, genPeople, genSequence, genKeyframes, genMulticam, genTake, genLibrary, genLibraryUse, genCraft, genCameraMotion, genStabilise, genPearls, genMusicFit, genAudience, genInk, genLesson, genTripMap, genMade, genSource, genFootageNotes, genEngine, genSoundDesign, genCapture, genTimelineImport, genGeneration, genBehind };
}
