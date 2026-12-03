/**
 * Validation of «מאחורי הדמות» (wave 8 behind; subject.ts). LEAD-BUILT and final; validate.ts calls subjectIssues once. Optional new
 * fields, so these rules can only fire on documents that use them. One rule, two callers: subjectProblem is also what
 * set_clip_subject (behindSubjectOps.ts) checks before it writes, so an op can never store what validation refuses.
 * - subject_clip: `subject` only on a media clip on a video track whose file has a picture (a video or a still).
 * - subject_track: a tracked subject names an existing motion track OF THE SAME FILE, and the file is a video (verifier C7: a still
 *   has no source frames, motion tracks belong to video assets).
 * - subject_shape: points exactly on a polygon; a polygon's stored box equals polygonBox(points) exactly (C12).
 * `behind` needs no rule: only TextClipSchema and DrawnClipSchema have it (stickers are cut), so the strict schema refuses it elsewhere.
 */
import type { Clip, ProjectDocument, Track } from './schema.ts';
import type { Issue } from './validate.ts';
import { polygonBox, type Subject } from './subject.ts';

export type SubjectProblem = 'clip' | 'trackMissing' | 'trackOnStill' | 'trackOtherFile' | 'shape';
/** The first thing wrong with `subject` on `clip` (on `track`), or null. */
export function subjectProblem(doc: ProjectDocument, track: Track, clip: Clip, subject: Subject): SubjectProblem | null {
  if (clip.type !== 'media' || track.kind !== 'video') return 'clip';
  const asset = Object.hasOwn(doc.assets, clip.assetId) ? doc.assets[clip.assetId] : undefined;
  if (!asset || !(asset.video || (asset.kind === 'image' && asset.image))) return 'clip';
  if (subject.motionTrackId !== null) {
    if (asset.kind === 'image' || !asset.video) return 'trackOnStill';
    const mt = Object.hasOwn(doc.motionTracks ?? {}, subject.motionTrackId) ? doc.motionTracks[subject.motionTrackId] : undefined;
    if (!mt) return 'trackMissing';
    if (mt.assetId !== clip.assetId) return 'trackOtherFile';
  }
  if ((subject.shape === 'polygon') !== !!subject.points) return 'shape';
  if (subject.points) {
    const b = polygonBox(subject.points);
    if (b.x !== subject.x || b.y !== subject.y || b.width !== subject.width || b.height !== subject.height) return 'shape';
  }
  return null;
}

const SAY: Record<SubjectProblem, [code: string, say: (clipId: string, s: Subject) => string]> = {
  clip: ['subject_clip', (id) => `clip ${id}: a subject belongs to a picture or video clip on a picture track`],
  trackMissing: ['subject_track', (id, s) => `clip ${id}: its subject follows motion track ${s.motionTrackId}, which does not exist`],
  trackOnStill: ['subject_track', (id) => `clip ${id}: a subject on a still picture cannot follow a motion track`],
  trackOtherFile: ['subject_track', (id, s) => `clip ${id}: its subject follows motion track ${s.motionTrackId} of another file`],
  shape: ['subject_shape', (id) => `clip ${id}: a subject polygon has points and the box of its points; an ellipse or a rectangle has no points`],
};

export function subjectIssues(doc: ProjectDocument): Issue[] {
  const issues: Issue[] = [];
  for (const seq of Object.values(doc.sequences))
    for (const tr of seq.tracks)
      for (const c of tr.clips) {
        if (c.type !== 'media' || !c.subject) continue;
        const p = subjectProblem(doc, tr, c, c.subject);
        if (!p) continue;
        const [code, say] = SAY[p];
        issues.push({ code, message: say(c.id, c.subject), ids: [c.id, ...(p === 'trackMissing' || p === 'trackOtherFile' ? [c.subject.motionTrackId!] : [])] });
      }
  return issues;
}
