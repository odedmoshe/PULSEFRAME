/**
 * The field × copy-site matrix of the cross-feature audit (2026-12-02, part xfeat). Some tracks keep their own table (BEHIND_COPY_SITES
 * for subject/behind, overrideSites.allow.ts for format keys, drawnSites.allow.ts for drawn clips, livingSites.test.ts for depth,
 * OWN_MEDIA_CLIP_KEYS for own templates); every other clip field had none. This table decides, for EVERY key of every clip type, what
 * the right half of split_clip, the copy of duplicate_clips and the held picture of freeze_frame carry, and what export to another
 * editor (toInterchange) does with it. A key added to a clip schema without a row fails the first test, so the next track decides it.
 *
 * Fates: carried = present on the copy, equal to the original; shifted = present, its times rebased to the copy's start; edge = only the
 * outer edge keeps it (an entrance on the left half, an exit, fade-out on the right); new = a fresh value (ids, link groups); placed =
 * the copy's own place in time; baked = the held picture samples it at the frozen frame (transform, effect keys); dropped = absent on the
 * copy; n/a = cannot occur there. Interchange: mapped = written into the other editor's timeline; noted = left out with a note that
 * names it; n/a = the clip type is not written at all (noted per clip as ix_title_dropped, ix_drawn_dropped, ix_adjustment_dropped, ix_caption_track).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { AdjustmentClipSchema, CaptionClipSchema, DEFAULT_TRANSFORM, DrawnClipSchema, findClip, MediaClipSchema, TextClipSchema, toInterchange, validateProject, type Clip, type OpCall, type ProjectDocument } from './index.ts';
import { f, kitchenSink, tx } from './crossFeature.testFixture.ts';

type Fate = 'carried' | 'shifted' | 'edge' | 'new' | 'placed' | 'baked' | 'dropped' | 'n/a';
type IxFate = 'mapped' | 'noted' | 'n/a';
interface Row { split: Fate; duplicate: Fate; held?: Fate; interchange: IxFate; why?: string }
const BASE: Record<string, Row> = {
  id: { split: 'new', duplicate: 'new', held: 'new', interchange: 'n/a' },
  type: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'n/a' },
  start: { split: 'placed', duplicate: 'placed', held: 'placed', interchange: 'mapped' },
  duration: { split: 'placed', duplicate: 'carried', held: 'placed', interchange: 'mapped' },
  transform: { split: 'carried', duplicate: 'carried', held: 'baked', interchange: 'noted', why: 'the held picture takes transformAt(src, at)' },
  keyframes: { split: 'shifted', duplicate: 'carried', held: 'dropped', interchange: 'noted', why: 'clip-local keys: the right half rebases them (shiftKeyframes); the held picture bakes them into its transform' },
  effects: { split: 'shifted', duplicate: 'carried', held: 'baked', interchange: 'noted', why: 'effect keys rebased like transform keys; the held picture samples them (effectParamsAt) and gets fresh effect ids' },
  blend: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted' },
  follow: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted', why: 'a motion track is in source frames: the same picture follows the same point' },
  clockOffset: { split: 'shifted', duplicate: 'carried', held: 'shifted', interchange: 'noted', why: 'D1 (clipClock.ts): the right part goes on where the whole was; the held picture\'s burst goes on from the held moment; written only on clips whose content reads the clock' },
};
export const CLIP_FIELD_SITES: Record<'media' | 'text' | 'caption' | 'adjustment' | 'drawn', Record<string, Row>> = {
  media: {
    ...BASE,
    assetId: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'mapped' },
    sourceIn: { split: 'placed', duplicate: 'carried', held: 'baked', interchange: 'mapped', why: 'the right half shows what the whole showed there (setPart); the held picture is pictureSourceAt(src, at)' },
    gain: { split: 'carried', duplicate: 'carried', held: 'baked', interchange: 'mapped', why: 'a held picture has no sound: gain 1' },
    speed: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'mapped' },
    speedEnd: { split: 'carried', duplicate: 'carried', held: 'n/a', interchange: 'noted', why: 'freeze_frame refuses a ramped clip' },
    rampWindow: { split: 'placed', duplicate: 'carried', held: 'n/a', interchange: 'noted', why: 'each part keeps its place in the ramp (rampWindowOfPart)' },
    speedCurve: { split: 'carried', duplicate: 'carried', held: 'n/a', interchange: 'noted' },
    freeze: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'mapped', why: 'the held picture is a freeze; freeze_frame refuses a freeze' },
    reverse: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'mapped' },
    keepPitch: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'noted' },
    linkGroupId: { split: 'new', duplicate: 'new', held: 'dropped', interchange: 'mapped', why: 'right halves are linked to each other, copies to each other; the held picture is linked to nothing' },
    fadeIn: { split: 'dropped', duplicate: 'carried', held: 'dropped', interchange: 'mapped', why: 'fades stay on the outer edges (a crossfade is written, other fades noted ix_audio_dropped)' },
    fadeOut: { split: 'edge', duplicate: 'carried', held: 'dropped', interchange: 'mapped' },
    volume: { split: 'shifted', duplicate: 'carried', held: 'dropped', interchange: 'noted' },
    audioFx: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'noted', why: 'an echo or reverb rings on past each cut (split_clip description)' },
    mask: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted' },
    redact: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted', why: 'regions are in source frames (ADR-0015); ids unique per clip only' },
    transition: { split: 'dropped', duplicate: 'dropped', held: 'dropped', interchange: 'mapped', why: 'it belongs to the cut it was made for' },
    multicam: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'noted', why: 'the held picture is an ordinary clip (ix_multicam_flattened)' },
    stabilise: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted' },
    impact: { split: 'carried', duplicate: 'carried', held: 'dropped', interchange: 'noted', why: 'a time of the FILE: kept while the clip shows it; the held picture shows one frame' },
    depth: { split: 'carried', duplicate: 'carried', held: 'n/a', interchange: 'noted', why: 'photos only; freeze_frame needs a video (livingSites.test.ts)' },
    subject: { split: 'carried', duplicate: 'carried', held: 'carried', interchange: 'noted', why: 'BEHIND_COPY_SITES; the held picture carries it since the audit of 2026-12-02' },
  },
  text: {
    ...BASE,
    text: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    style: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    animation: { split: 'edge', duplicate: 'carried', interchange: 'n/a', why: 'the entrance stays on the left half, the exit on the right, a loop on both (fitTextAnimation), its phase going on through clockOffset (D1)' },
    fields: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    role: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    behind: { split: 'carried', duplicate: 'carried', interchange: 'n/a', why: 'BEHIND_COPY_SITES' },
  },
  caption: {
    ...BASE,
    id: { split: 'new', duplicate: 'new', interchange: 'n/a' },
    text: { split: 'carried', duplicate: 'carried', interchange: 'n/a', why: 'both parts hold the whole phrase and show the pages the whole cue showed there (clockOffset, clockTotal: D1)' },
    words: { split: 'dropped', duplicate: 'carried', interchange: 'n/a', why: 'manual cues draw their text only; word times described the whole cue' },
    style: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    clockTotal: { split: 'carried', duplicate: 'carried', interchange: 'n/a', why: 'D1: both parts spread their pages over the whole cue' },
  },
  adjustment: {
    ...BASE,
    label: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    mask: { split: 'carried', duplicate: 'carried', interchange: 'n/a' },
    target: { split: 'carried', duplicate: 'carried', interchange: 'n/a', why: 'the ids it names are kept as they are; a division of the TARGET clip adds the new part (D2, adjustTarget.ts addTargetPart)' },
  },
  drawn: {
    ...BASE,
    drawn: { split: 'shifted', duplicate: 'carried', interchange: 'n/a', why: 'the kind shifts its own clock (shiftDrawn: an ink offset)' },
    behind: { split: 'carried', duplicate: 'carried', interchange: 'n/a', why: 'BEHIND_COPY_SITES' },
  },
};
const SCHEMAS = { media: MediaClipSchema, text: TextClipSchema, caption: CaptionClipSchema, adjustment: AdjustmentClipSchema, drawn: DrawnClipSchema } as const;

const clipOf = (d: ProjectDocument, id: string) => findClip(d, id)!.clip as Clip & Record<string, unknown>;
/** Check one copy against the fate of each field the original carries. */
function check(site: 'split' | 'duplicate' | 'held', original: Record<string, unknown>, copy: Record<string, unknown>, table: Record<string, Row>): string[] {
  const bad: string[] = [];
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined || value === null) continue;
    const fate = table[key]![site];
    if (fate === undefined) continue;
    const has = copy[key] !== undefined && copy[key] !== null;
    const same = JSON.stringify(copy[key]) === JSON.stringify(value);
    const ok = fate === 'carried' ? same : fate === 'dropped' ? !has : fate === 'new' ? has && !same : fate === 'n/a' ? true : has; // shifted, edge, placed, baked: present
    if (!ok) bad.push(`${site} ${String(original.type)}.${key}: expected ${fate}, got ${has ? JSON.stringify(copy[key]).slice(0, 80) : 'absent'}`);
  }
  return bad;
}

describe('every clip field has a decided fate at every copy site', () => {
  it('the table names exactly the keys of each clip schema (a new field needs a row)', () => {
    for (const [type, schema] of Object.entries(SCHEMAS)) expect([type, Object.keys(CLIP_FIELD_SITES[type as keyof typeof SCHEMAS]).sort()]).toEqual([type, Object.keys(schema.shape).sort()]);
  });
  it('split_clip and duplicate_clips do to each field of each clip type what the table says (as built, and with the picture at 2× backwards, the title following a point)', () => {
    const sink = kitchenSink();
    const bad: string[] = [];
    for (const prep of [[], [{ op: 'set_clip_speed', args: { clipId: sink.pic, speed: 2, includeLinked: false } }, { op: 'set_clip_reverse', args: { clipId: sink.pic, reverse: true, includeLinked: false } }, { op: 'set_clip_follow', args: { clipId: sink.photo, follow: { motionTrackId: sink.mt, targetTrackId: sink.V1, scale: false, smooth: 0 } } }]] as OpCall[][]) {
    const w = { ...sink, doc: tx(sink.doc, prep.length ? prep : [{ op: 'rename_project', args: { name: 'xf' } }]).doc };
    const splits: [string, number][] = [[w.pic, 95], [w.snd, 95], [w.title, 77], [w.cue, 50], [w.adj, 90], [w.ink, 200], [w.photo, 64]];
    for (const [id, at] of splits) {
      const r = tx(w.doc, [{ op: 'split_clip', args: { clipId: id, at: f(at) } }]);
      expect(validateProject(r.doc)).toEqual([]);
      const o = clipOf(w.doc, id);
      const rightId = (r.results[0]!.output!.createdClipIds as string[]).find((c) => findClip(r.doc, c)!.track.kind === findClip(w.doc, id)!.track.kind)!;
      bad.push(...check('split', o, clipOf(r.doc, rightId), CLIP_FIELD_SITES[o.type as keyof typeof SCHEMAS]));
      const dup = tx(w.doc, [{ op: 'duplicate_clips', args: { clipIds: [id, ...(id === w.pic ? [w.snd] : id === w.snd ? [w.pic] : [])], offset: f(600) } }]);
      const copyId = (dup.results[0]!.output!.createdClipIds as string[]).find((c) => findClip(dup.doc, c)!.track.kind === findClip(w.doc, id)!.track.kind)!;
      bad.push(...check('duplicate', o, clipOf(dup.doc, copyId), CLIP_FIELD_SITES[o.type as keyof typeof SCHEMAS]));
    }
    }
    expect(bad).toEqual([]);
  });
  it('the held picture of freeze_frame carries what the table says', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'freeze_frame', args: { clipId: w.pic, at: f(90), duration: f(15) } }]);
    expect(check('held', clipOf(w.doc, w.pic), clipOf(r.doc, r.results[0]!.output!.freezeClipId as string), CLIP_FIELD_SITES.media)).toEqual([]);
  });
  it('export to another editor: every media field the table calls noted is named in a note when the clip has it', () => {
    const w = kitchenSink();
    const { notes } = toInterchange(w.doc);
    const text = JSON.stringify(notes);
    const pic = clipOf(w.doc, w.pic);
    const named: Record<string, string> = { transform: 'ix_transform_dropped', keyframes: 'ix_keyframes_dropped', effects: 'ix_effects_dropped', volume: 'ix_audio_dropped', audioFx: 'ix_audio_dropped', keepPitch: 'ix_keep_pitch_dropped', multicam: 'ix_multicam_flattened', speedEnd: 'ix_ramp_dropped', rampWindow: 'ix_ramp_dropped', speedCurve: 'ix_ramp_dropped' };
    for (const [key, row] of Object.entries(CLIP_FIELD_SITES.media)) {
      if (row.interchange !== 'noted' || pic[key] === undefined || (key === 'transform' && JSON.stringify(pic.transform) === JSON.stringify(DEFAULT_TRANSFORM))) continue;
      expect([key, text.includes(named[key] ?? key)]).toEqual([key, true]);
    }
  });
});
void T.ZERO;
