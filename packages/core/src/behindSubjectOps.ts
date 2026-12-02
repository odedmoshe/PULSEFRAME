/**
 * The two operations of «מאחורי הדמות» (wave 8 behind; subject.ts). Registered on import (index.ts). LEAD-BUILT in the pre-pass
 * (complete: the verifier settled every rule, and set_clip_subject shares subjectProblem with validation), so BEHIND_OPS_BUILT is
 * true and the fuzz rows run. Undo is the generic one (the clip entity). Both are public (REST and MCP through the registry) and both
 * are in ASSISTANT_EXCLUDED_OPS (verifier C8), so the reviewed assistant prompt digest does not change.
 *
 * «מאחורי הדמות» on a title with no subject below is ONE commit of the two: [set_clip_subject on the picture, set_clip_behind on the
 * title] — one transaction, one undo (behindSubjectContracts.test.ts proves it).
 *
 * set_clip_subject {clipId, subject | null}, refusals in this order: the clip (not_found, track_locked: mustClip); a media clip on a
 * video track with a picture (notPicture); not a multicam segment (multicam); null with no subject (noSubject); the shape's own
 * numbers (shapeBox, polygonPoints); the motion track (trackOnStill, not_found, trackOtherFile); the box after quantisation
 * (tooSmall). Every number is quantised to SUBJECT_QUANTUM; a polygon's box is worked out (polygonBox). Output { subject }.
 * set_clip_behind {clipIds, behind}: each clip found and unlocked (mustClip), named once (repeated), a title or a drawing
 * (behindKind). Writes `behind: true`, or deletes it; idempotent. Output { clipIds }.
 */
import { defineOp, findClip, mustClip, OpError } from './ops.ts';
import type { MediaClip } from './schema.ts';
import { BEHIND_REFUSAL_NAMES, BEHIND_REFUSALS, BehindOpArgs, MAX_SUBJECT_POINTS, MIN_SUBJECT_POINTS, MIN_SUBJECT_SIZE, polygonBox, subjectQuantise, type BehindRefusalKey, type Subject } from './subject.ts';
import { subjectProblem } from './subjectValidate.ts';

/** A refusal of the table, with its verifier name in the details. */
export function behindRefusal<K extends BehindRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof BEHIND_REFUSALS)[K]['message']>): OpError {
  const r = BEHIND_REFUSALS[key] as { code: OpError['code']; message: (...a: unknown[]) => string; hint?: string };
  return new OpError(r.code, r.message(...values), { ...details, refusal: BEHIND_REFUSAL_NAMES[key] }, r.hint);
}

defineOp({
  name: 'set_clip_subject',
  version: 1,
  description: 'Mark the subject of a picture or video clip («מאחורי הדמות»: the part of the picture a title or drawing with behind passes behind) as a shape the owner draws, or remove it with null. shape ellipse or rect: x, y (centre) and width, height in layer units (fractions of the placed picture, centred, -1..1; as privacy regions). shape polygon: points, 3 to 32 [x, y] pairs in layer units; its box is worked out. motionTrackId (default null): follow a motion track of this clip\'s own video file (the shape moves with the point, and with a region track also grows and shrinks; it never turns); never on a still. feather (default 0): soft edge, a fraction of the frame height up to 0.01. The edges are the drawn shape, not a detection of the subject. Refused on a title, a sound clip, a multicam segment, a track of another file. Cleared when the clip is given another file.',
  args: BehindOpArgs.set_clip_subject,
  apply(d, a) {
    const { clip, track } = mustClip(d, a.clipId);
    const asset = clip.type === 'media' && Object.hasOwn(d.assets, clip.assetId) ? d.assets[clip.assetId] : undefined;
    if (clip.type !== 'media' || track.kind !== 'video' || !asset || !(asset.video || (asset.kind === 'image' && asset.image))) throw behindRefusal('notPicture', { clipId: a.clipId });
    const c = clip as MediaClip;
    if (c.multicam) throw behindRefusal('multicam', { clipId: c.id, groupId: c.multicam.groupId });
    const name = asset.name.slice(0, 60);
    if (a.subject === null) {
      if (!c.subject) throw behindRefusal('noSubject', { clipId: c.id });
      delete c.subject;
      return { affectedIds: [c.id], summary: `Removed the subject of "${name}"`, output: { subject: null } };
    }
    const s = a.subject;
    let box: { x: number; y: number; width: number; height: number };
    let points: [number, number][] | undefined;
    if (s.shape === 'polygon') {
      if (!s.points || s.points.length < MIN_SUBJECT_POINTS || s.x !== undefined || s.y !== undefined || s.width !== undefined || s.height !== undefined) throw behindRefusal('polygonPoints', { clipId: c.id }, MIN_SUBJECT_POINTS, MAX_SUBJECT_POINTS);
      points = s.points.map(([x, y]) => [subjectQuantise(x), subjectQuantise(y)]);
      box = polygonBox(points);
    } else {
      if (s.points !== undefined || s.x === undefined || s.y === undefined || s.width === undefined || s.height === undefined) throw behindRefusal('shapeBox', { clipId: c.id });
      box = { x: subjectQuantise(s.x), y: subjectQuantise(s.y), width: subjectQuantise(s.width), height: subjectQuantise(s.height) };
    }
    const motionTrackId = s.motionTrackId ?? null;
    if (motionTrackId !== null) {
      if (asset.kind === 'image' || !asset.video) throw behindRefusal('trackOnStill', { clipId: c.id });
      const mt = Object.hasOwn(d.motionTracks ?? {}, motionTrackId) ? d.motionTracks[motionTrackId] : undefined;
      if (!mt) throw new OpError('not_found', `motion track ${motionTrackId} not found`, { motionTrackId }, 'get_motion_track describes a track; motion track ids start with mtk_.');
      if (mt.assetId !== c.assetId) throw behindRefusal('trackOtherFile', { clipId: c.id, motionTrackId, assetId: mt.assetId });
    }
    if (box.width < MIN_SUBJECT_SIZE || box.height < MIN_SUBJECT_SIZE) throw behindRefusal('tooSmall', { clipId: c.id, width: box.width, height: box.height }, MIN_SUBJECT_SIZE);
    const subject: Subject = { source: 'shape', shape: s.shape, ...box, ...(points ? { points } : {}), motionTrackId, feather: subjectQuantise(s.feather ?? 0) };
    // the same rule validation applies (subjectValidate.ts); reaching it here would be a bug of this body, not of the caller
    const problem = subjectProblem(d, track, c, subject);
    if (problem) throw new OpError('invalid_result', `the subject would not be valid (${problem})`, { clipId: c.id, problem });
    const was = !!c.subject;
    c.subject = subject;
    const kind = s.shape === 'polygon' ? `a shape of ${points!.length} points` : s.shape === 'rect' ? 'a rectangle' : 'an ellipse';
    return { affectedIds: [c.id], summary: `${was ? 'Redrew' : 'Marked'} the subject of "${name}" as ${kind}${motionTrackId ? ' following a motion track' : ''}`.slice(0, 200), output: { subject } };
  },
});

defineOp({
  name: 'set_clip_behind',
  version: 1,
  description: 'Put titles or drawings behind the subject of the pictures under them in the layer order («מאחורי הדמות»), or back in front with behind false. Where no picture under the clip has a subject marked (set_clip_subject), where that picture is in a transition, or where its tracking is lost, the clip is simply shown in front (preflight lists those frames). Titles and drawings only; idempotent.',
  args: BehindOpArgs.set_clip_behind,
  apply(d, a) {
    if (new Set(a.clipIds).size !== a.clipIds.length) throw behindRefusal('repeated', { clipIds: a.clipIds });
    // every clip is checked before any is written (a refusal leaves the whole transaction undone anyway; this names the first)
    const clips = a.clipIds.map((id) => {
      if (!findClip(d, id)) throw new OpError('not_found', `clip ${id} not found`, { clipId: id }, 'Call get_timeline to list current clip ids.');
      const { clip } = mustClip(d, id);
      if (clip.type !== 'text' && clip.type !== 'drawn') throw behindRefusal('behindKind', { clipId: id, type: clip.type });
      return clip;
    });
    for (const c of clips) { if (a.behind) c.behind = true; else delete c.behind; }
    const n = clips.length;
    return { affectedIds: clips.map((c) => c.id), summary: `${a.behind ? 'Put' : 'Brought'} ${n} ${n === 1 ? 'clip' : 'clips'} ${a.behind ? 'behind the subject' : 'back in front of the subject'}`, output: { clipIds: clips.map((c) => c.id) } };
  },
});
