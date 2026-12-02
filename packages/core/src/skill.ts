/**
 * «מיומנויות» — the pure functions of saved skills (wave 8 skills; skillContract.ts states the rules). BUILDER W1 (opus).
 * skills-verify.md wins over skills-plan.md; the lead's decisions bind. No server, no I/O, deterministic.
 *
 * - validateSkillParts (C8): each part ALONE (its shape, every string leaf ≤ SKILL_LIMITS.stringChars, the lesson validator with that
 *   one part), then the kept parts together (a key named twice: the later part dropped; more than LESSON_LIMITS.parts parts or
 *   LESSON_LIMITS.steps steps: the trailing parts dropped `limits`). A dropped row carries a JSON path inside the part, never a value.
 *   A part whose step op version differs from the stored opVersions (information only) is rehearsed again: kept and listed in
 *   opChanged when the rehearsal passes, dropped `rehearsal` when it fails. `rehearse: true` rehearses every part (save and import).
 * - The rehearsal runs planApplyLesson on a small synthetic document (rehearsalDocument: metadata only, no files) over the clip the part
 *   fits (a title part: the title; every other part: the video clip with its linked sound). It fails only on invalid_args,
 *   forbidden_op, unknown_op and not_found (a catalogue id this build does not hold): a skip that depends on the target (no_sound, needs_analysis, incompatible, …) is a pass.
 * - Targets (C3): one clip per link group. A linked picture/sound pair is ONE target, the picture clip; its sound is reached through
 *   the part's `sound` slot, so relative steps (trims, fades) never run twice. The same fold applies to explicit targets (the editor
 *   can select both halves). The `kind` selector reads document facts only (asset kind, clip type, track kind, link partners, the
 *   asset's stored width and height, the clip's exact length) on the main sequence (the document's only sequence pointer; the server
 *   names no other), in timeline order (track index, start, id).
 */
import * as T from '@pulseframe/time';
import type { Clip, ProjectDocument, Track } from './schema.ts';
import { createProject } from './schema.ts';
import { applyTransaction, findClip, getOp, OpError, partnersOf } from './ops.ts';
import { cloneDocument } from './clone.ts';
import { canonical } from './entities.ts';
import { sha256Hex } from './sha256.ts';
import { planApplyLesson } from './lesson.ts';
import { validateLessonArgs } from './lessonValidate.ts';
import { LESSON_LIMITS, LessonPartSchema, lessonArgsOf, type ApplyLessonArgs, type DerivedLesson, type LessonPart } from './lessonContract.ts';
import { BindName } from './templateContract.ts';
import {
  cleanSkillName, SKILL_LIMITS, type SkillClipKind, type SkillDef, SkillDefSchema, type SkillDroppedPart, type SkillFrom, SkillIdSchema,
  type SkillSelector, type SkillTargets, type SkillValidation, type ValidSkillDef,
} from './skillContract.ts';

/** True once W1 has built every function of this file. */
export const SKILLS_CORE_BUILT: boolean = true;

/** Every step op's registered version in this build (written at save; information only, C8). Complete. */
export function skillOpVersions(parts: readonly LessonPart[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of parts) for (const s of p.steps) out[s.op] = getOp(s.op)?.version ?? 0;
  return out;
}

// ================================================================== validation

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
/** A path segment as it is written in a dropped row: `[n]` for an index, `.key` for a short plain key, `.*` for any other key. */
const seg = (k: string | number): string => (typeof k === 'number' ? `[${k}]` : /^[A-Za-z0-9_$-]{1,64}$/.test(k) ? `.${k}` : '.*');
const pathOf = (ks: readonly PropertyKey[]): string => ks.map((k) => seg(typeof k === 'number' ? k : String(k))).join('').replace(/^\./, '');
const keyOf = (part: unknown): string | null => (isObj(part) && BindName.safeParse(part.key).success ? (part.key as string) : null);
/**
 * The REHEARSAL fails only on these (plan risk 5): every other refusal depends on the target. `not_found` joined them (lead, after W1):
 * on the rehearsal document every target exists, so it can only mean an id the catalogue does not hold (a look, a preset, a font).
 */
const REHEARSAL_FAILS: readonly string[] = ['invalid_args', 'forbidden_op', 'unknown_op', 'not_found'];

/** The first string leaf (or key) longer than SKILL_LIMITS.stringChars, as a path; null when there is none. */
function tooLongAt(x: unknown, at: (string | number)[]): string | null {
  if (typeof x === 'string') return x.length > SKILL_LIMITS.stringChars ? pathOf(at) : null;
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) { const p = tooLongAt(x[i], [...at, i]); if (p !== null) return p; } return null; }
  if (isObj(x)) {
    for (const [k, v] of Object.entries(x)) {
      if (k.length > SKILL_LIMITS.stringChars) return pathOf([...at, k]);
      const p = tooLongAt(v, [...at, k]);
      if (p !== null) return p;
    }
  }
  return null;
}

const lessonOf = (parts: LessonPart[]): ApplyLessonArgs => ({ sourceClipId: 'skl_check', parts, targets: ['clp_check'] });

/**
 * The lesson validator on ONE part. The step it refuses is found by validating the part's growing prefixes ($ref names only an
 * earlier step, so a prefix is a valid lesson whenever the whole part is): the path names that step and the refused argument key
 * when the refusal's details name a plain key (never a value: a font family or an op name a file wrote is not copied).
 */
function lessonRuleOf(part: LessonPart): { opCode: string; path: string } | null {
  try { validateLessonArgs(lessonOf([part])); return null; } catch (e) { if (!(e instanceof OpError)) throw e; }
  for (let i = 1; i <= part.steps.length; i++) {
    try { validateLessonArgs(lessonOf([{ ...part, steps: part.steps.slice(0, i) }])); } catch (e) {
      if (!(e instanceof OpError)) throw e;
      const d = (e.details ?? {}) as Obj;
      const key = typeof d.key === 'string' && /^[A-Za-z0-9_$.-]{1,64}$/.test(d.key) ? d.key : null;
      const at = typeof d.at === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(d.at) ? d.at : null;
      const tail = key === null ? (e.code === 'forbidden_op' ? '.op' : '') : `.args.${at !== null && key.startsWith('$') ? `${at}.` : ''}${key}`;
      return { opCode: e.code, path: `steps[${i - 1}]${tail}` };
    }
  }
  return { opCode: 'invalid_args', path: 'steps' }; // a rule of the whole part (unreachable today: every rule is per step)
}

export function validateSkillParts(parts: readonly unknown[], opVersions: Readonly<Record<string, number>>, opts: { rehearse: boolean }): SkillValidation {
  const dropped: SkillDroppedPart[] = [];
  const alone: { index: number; part: LessonPart; changed: boolean }[] = [];
  parts.forEach((raw, index) => {
    const key = keyOf(raw);
    const shape = LessonPartSchema.safeParse(raw);
    if (!shape.success) { dropped.push({ index, key, code: 'part_shape', path: pathOf(shape.error.issues[0]?.path ?? []) }); return; }
    const part = shape.data;
    const long = tooLongAt(part, []);
    if (long !== null) { dropped.push({ index, key, code: 'too_long', path: long }); return; }
    const rule = lessonRuleOf(part);
    if (rule) { dropped.push({ index, key, code: 'lesson_rule', path: rule.path, opCode: rule.opCode }); return; }
    const changed = part.steps.some((s) => opVersions[s.op] !== (getOp(s.op)?.version ?? 0));
    if (changed || opts.rehearse) {
      const r = rehearseSkillPart(part);
      if (!r.ok) { dropped.push({ index, key, code: 'rehearsal', path: 'steps', opCode: r.opCode }); return; }
    }
    alone.push({ index, part, changed });
  });
  // together: unique keys (the later part dropped), then the part and step limits (the trailing parts dropped)
  const keys = new Set<string>();
  const kept: typeof alone = [];
  let steps = 0;
  for (const a of alone) {
    if (keys.has(a.part.key)) { dropped.push({ index: a.index, key: a.part.key, code: 'lesson_rule', path: 'key', opCode: 'invalid_args' }); continue; }
    if (kept.length >= LESSON_LIMITS.parts || steps + a.part.steps.length > LESSON_LIMITS.steps) { dropped.push({ index: a.index, key: a.part.key, code: 'limits', path: 'steps' }); continue; }
    keys.add(a.part.key);
    steps += a.part.steps.length;
    kept.push(a);
  }
  if (kept.length) validateLessonArgs(lessonOf(kept.map((k) => k.part))); // the whole lesson; cannot fail after the rules above
  dropped.sort((x, y) => x.index - y.index);
  return { parts: kept.map((k) => k.part), dropped, opChanged: kept.filter((k) => k.changed).map((k) => k.part.key) };
}

/** UTF-8 bytes of a text. */
const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;

export function readSkillEntry(raw: unknown): { ok: true; def: ValidSkillDef; validation: SkillValidation } | { ok: false; id: string | null; reason: 'unreadable' | 'no_parts_left' | 'future_format' | 'too_large'; def: SkillDef | null } {
  const id = isObj(raw) && SkillIdSchema.safeParse(raw.id).success ? (raw.id as string) : null;
  if (isObj(raw) && Object.hasOwn(raw, 'format') && raw.format !== 1) return { ok: false, id, reason: 'future_format', def: null };
  const parsed = SkillDefSchema.safeParse(raw);
  if (utf8Bytes(canonical(raw)) > SKILL_LIMITS.fileBytes) return { ok: false, id, reason: 'too_large', def: parsed.success ? parsed.data : null };
  if (!parsed.success) return { ok: false, id, reason: 'unreadable', def: null };
  const def = parsed.data;
  const validation = validateSkillParts(def.parts, def.opVersions, { rehearse: false });
  if (!validation.parts.length) return { ok: false, id: def.id, reason: 'no_parts_left', def };
  return { ok: true, def: { ...def, parts: validation.parts }, validation };
}

// ================================================================== the rehearsal

/** The fixed roles of the rehearsal document and their clip ids. */
export interface RehearsalIds { video: string; videoSound: string; still: string; title: string; sound: string }
let rehearsal: { doc: ProjectDocument; ids: RehearsalIds } | null = null;
const fr = (n: number) => T.frameTime(n, { num: 30, den: 1 });
const PROV = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'rehearsal' };

function buildRehearsal(): { doc: ProjectDocument; ids: RehearsalIds } {
  const rate = { num: 30, den: 1 };
  const meta = { byteSize: 1, provenance: PROV };
  const assets = [
    { kind: 'video' as const, name: 'rehearsal-video', contentHash: `sha256:${'a'.repeat(64)}`, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(20, 1), video: { width: 1920, height: 1080, frameRate: rate, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, ...meta },
    { kind: 'image' as const, name: 'rehearsal-still', contentHash: `sha256:${'b'.repeat(64)}`, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 1080, height: 1080, codec: 'png', hasAlpha: false }, ...meta },
    { kind: 'audio' as const, name: 'rehearsal-sound', contentHash: `sha256:${'c'.repeat(64)}`, container: 'wav', mimeType: 'audio/wav', duration: T.rt(20, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, ...meta },
  ];
  let doc = createProject({ id: 'prj_rehearsal', name: 'rehearsal', width: 1920, height: 1080, frameRate: rate });
  const step = (ops: Parameters<typeof applyTransaction>[1], seed: string) => { const r = applyTransaction(doc, ops, { idSeed: seed, actor: 'rehearsal', allowInternal: true }); doc = r.doc; return r.results.map((x) => x.output ?? {}); };
  const [vid, img, snd] = step(assets.map((asset) => ({ op: 'import_asset', args: { asset } })), 'rha').map((o) => String(o.assetId));
  // the still first, then the video with its sound: a transition needs a clip before it on the track
  const [still] = step([{ op: 'add_clip', args: { assetId: img, trackId: 'trk_video', start: fr(0), duration: fr(60) } }], 'rhs');
  const [video] = step([{ op: 'add_clip', args: { assetId: vid, trackId: 'trk_video', audioTrackId: 'trk_audio', start: fr(60), sourceIn: fr(60), duration: fr(60), withLinkedAudio: true } }], 'rhv');
  const [title] = step([{ op: 'add_text', args: { text: 'rehearsal', trackId: 'trk_text', start: fr(60), duration: fr(60) } }], 'rht');
  const [sound] = step([{ op: 'add_clip', args: { assetId: snd, trackId: 'trk_audio', start: fr(150), sourceIn: fr(0), duration: fr(60) } }], 'rhn');
  return { doc, ids: { video: String(video!.clipId), videoSound: String(video!.audioClipId), still: String(still!.clipId), title: String(title!.clipId), sound: String(sound!.clipId) } };
}
function rehearsalOnce(): { doc: ProjectDocument; ids: RehearsalIds } { return (rehearsal ??= buildRehearsal()); }

export function rehearsalDocument(): ProjectDocument {
  return cloneDocument(rehearsalOnce().doc);
}
/** The clip ids of rehearsalDocument() by role (tests and the table of the rehearsal). */
export function rehearsalIds(): RehearsalIds { return { ...rehearsalOnce().ids }; }

export function rehearseSkillPart(part: LessonPart): { ok: true } | { ok: false; opCode: string; message: string } {
  const { doc, ids } = rehearsalOnce();
  const target = part.kind === 'title' ? ids.title : ids.video;
  try {
    const plan = planApplyLesson(doc, { sourceClipId: 'skl_rehearsal', parts: [part], targets: [target] });
    const bad = plan.skipped.find((s) => REHEARSAL_FAILS.includes(s.code));
    return bad ? { ok: false, opCode: bad.code, message: bad.message } : { ok: true };
  } catch (e) {
    if (!(e instanceof OpError)) throw e;
    return REHEARSAL_FAILS.includes(e.code) ? { ok: false, opCode: e.code, message: e.message } : { ok: true };
  }
}

// ================================================================== targets

/** Every member of a clip's link group, the clip included (a clip not linked is its own group). */
const groupOf = (doc: ProjectDocument, clip: Clip): string | null => (clip.type === 'media' && clip.linkGroupId && partnersOf(doc, clip).length ? clip.linkGroupId : null);

export function foldLinkGroups(doc: ProjectDocument, ids: readonly string[]): { ids: string[]; folded: string[] } {
  const out: string[] = [];
  const folded: string[] = [];
  const at = new Map<string, number>(); // link group → index in out
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const f = findClip(doc, id);
    const g = f ? groupOf(doc, f.clip) : null;
    if (!f || g === null) { out.push(id); continue; }
    const i = at.get(g);
    if (i === undefined) { at.set(g, out.length); out.push(id); continue; }
    // the group is a target already: keep its picture clip (the first named one on a picture track)
    const kept = findClip(doc, out[i]!)!;
    if (kept.track.kind !== 'video' && f.track.kind === 'video') { folded.push(out[i]!); out[i] = id; } else folded.push(id);
  }
  return { ids: out, folded };
}

/** The clip's sound clip: itself on an audio track, else its one linked partner on an audio track (lesson.ts soundOf). */
function hasSound(doc: ProjectDocument, track: Track, clip: Clip): boolean {
  if (track.kind === 'audio') return clip.type === 'media';
  return partnersOf(doc, clip).filter((p) => p.track.kind === 'audio').length === 1;
}
const hasPicturePartner = (doc: ProjectDocument, clip: Clip): boolean => partnersOf(doc, clip).some((p) => p.track.kind === 'video');

/** The clip kind of the selector, or null (C3: asset kind for pictures, clip type for titles, no picture partner for sounds). */
function kindOf(doc: ProjectDocument, track: Track, clip: Clip): SkillClipKind | null {
  if (clip.type === 'text') return 'title';
  if (clip.type !== 'media') return null; // captions, adjustments, drawn clips: never a target of a kind
  const asset = doc.assets[clip.assetId];
  if (!asset || asset.kind === 'lut') return null;
  if (track.kind === 'video') return asset.kind === 'video' ? 'video' : asset.kind === 'image' ? 'picture' : null;
  if (track.kind === 'audio') return hasPicturePartner(doc, clip) ? null : 'sound';
  return null;
}
function shapeOf(doc: ProjectDocument, clip: Clip): 'landscape' | 'portrait' | 'square' | null {
  if (clip.type !== 'media') return null;
  const a = doc.assets[clip.assetId];
  const wh = a?.video ?? a?.image;
  if (!wh) return null;
  return wh.width === wh.height ? 'square' : wh.width > wh.height ? 'landscape' : 'portrait';
}

/** Timeline order: sequence, track index, start, id (lesson.ts timelineOrder); ids not in the document after the rest, as given. */
function timelineOrder(doc: ProjectDocument, ids: readonly string[]): string[] {
  const seqs = Object.keys(doc.sequences);
  const known = ids.filter((id) => findClip(doc, id));
  const key = (id: string) => { const f = findClip(doc, id)!; return [seqs.indexOf(f.seq.id), f.seq.tracks.indexOf(f.track), f.clip.start] as const; };
  known.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || T.cmp(x[2], y[2]) || (a < b ? -1 : a > b ? 1 : 0); });
  return [...known, ...ids.filter((id) => !findClip(doc, id))];
}

export function selectSkillTargets(doc: ProjectDocument, selector: SkillSelector, opts: { targets?: readonly string[]; exclude?: readonly string[]; steps: number }): SkillTargets {
  let ids: string[];
  let partnersFolded: string[];
  if (opts.targets && opts.targets.length) {
    const f = foldLinkGroups(doc, opts.targets);
    ids = f.ids;
    partnersFolded = f.folded;
  } else if (selector.by === 'chosen') {
    return { targets: [], matched: 0, partnersFolded: [] };
  } else {
    const seq = doc.sequences[doc.mainSequenceId];
    const want = new Set(selector.kinds);
    const matched: string[] = [];
    partnersFolded = [];
    for (const track of seq?.tracks ?? []) for (const clip of track.clips) {
      const facts = (): boolean => {
        if (selector.withSound !== undefined && hasSound(doc, track, clip) !== selector.withSound) return false;
        if (selector.shape !== undefined && shapeOf(doc, clip) !== selector.shape) return false;
        if (selector.minLength && T.cmp(clip.duration, selector.minLength) < 0) return false;
        if (selector.maxLength && T.cmp(clip.duration, selector.maxLength) > 0) return false;
        return true;
      };
      const k = kindOf(doc, track, clip);
      if (k !== null && want.has(k) && facts()) matched.push(clip.id);
    }
    const f = foldLinkGroups(doc, matched); // a group with two picture clips is still one target
    ids = f.ids;
    partnersFolded = f.folded;
    // a linked sound left out because its picture clip is a target (it is reached through the `sound` slot)
    if (want.has('sound')) {
      const kept = new Set(ids);
      for (const track of seq?.tracks ?? []) if (track.kind === 'audio') for (const clip of track.clips) {
        if (clip.type === 'media' && partnersOf(doc, clip).some((p) => p.track.kind === 'video' && kept.has(p.clip.id))) partnersFolded.push(clip.id);
      }
    }
  }
  // exclude: the clip a skill was learned from and its whole link group (its sound partner would carry the steps again)
  const out = new Set<string>();
  for (const x of opts.exclude ?? []) {
    out.add(x);
    const f = findClip(doc, x);
    if (f) for (const p of partnersOf(doc, f.clip)) out.add(p.clip.id);
  }
  const ordered = timelineOrder(doc, ids.filter((id) => !out.has(id)));
  const max = Math.min(LESSON_LIMITS.targets, opts.steps > 0 ? Math.floor(LESSON_LIMITS.opRuns / opts.steps) : LESSON_LIMITS.targets);
  const targets = ordered.slice(0, max);
  const left = ordered.length - targets.length;
  return { targets, matched: ordered.length, ...(left > 0 ? { cap: { left } } : {}), partnersFolded };
}

// ================================================================== args, ids, definitions

const plainParts = (parts: readonly LessonPart[]): LessonPart[] =>
  parts.map((p) => ({ key: p.key, kind: p.kind, steps: p.steps.map((s) => ({ op: s.op, args: s.args, ...(s.bind ? { bind: s.bind } : {}) })) }));

export function skillLessonArgs(def: ValidSkillDef, targets: readonly string[], ctx: { projectId: string }): ApplyLessonArgs {
  const sourceClipId = def.learnedFrom && def.learnedFrom.projectId === ctx.projectId ? def.learnedFrom.clipId : def.id;
  return { sourceClipId, parts: plainParts(def.parts), targets: targets.filter((t) => t !== sourceClipId) };
}

export function skillIdOf(def: Pick<SkillDef, 'selector' | 'parts'>): string {
  return `skl_${sha256Hex(canonical({ selector: def.selector, parts: def.parts })).slice(0, 12)}`;
}

export function skillFromLesson(lesson: Pick<DerivedLesson, 'clipId' | 'parts'>, input: { name: string; from: SkillFrom; partKeys?: readonly string[]; selector?: SkillSelector; learnedFrom?: { projectId: string; clipId: string } }): ValidSkillDef {
  const parts = lessonArgsOf(lesson, input.partKeys ?? lesson.parts.map((p) => p.key), []).parts;
  const selector: SkillSelector = input.selector ?? (parts.length > 0 && parts.every((p) => p.kind === 'title') ? { by: 'kind', kinds: ['title'] } : { by: 'chosen' });
  return {
    format: 1, id: skillIdOf({ selector, parts }), name: cleanSkillName(input.name).name, from: input.from, selector, parts,
    opVersions: skillOpVersions(parts), ...(input.learnedFrom ? { learnedFrom: { ...input.learnedFrom } } : {}),
  };
}
