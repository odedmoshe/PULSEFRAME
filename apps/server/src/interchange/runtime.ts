/**
 * The interchange runtime (wave 8 interchange; contract.ts InterchangeRuntime). BUILDER W2 owns this file. routes.ts has already made
 * the checks (scope, project, propose refused, governance edit, assertUnrestricted, body size and schema) when a call arrives here.
 *
 * (contract.ts RULES; plan §3.6 as corrected by verify C6, C7, C9):
 * - exportTimeline: outputDoc first (its 404 for an unknown sequence or variant; C9, NOT moved), the document through forPrincipal (the
 *   people projection of every read), core toInterchange → writeOtio / writeXmeml, fileName = the sequence's name cleaned (and made a
 *   file name) + the format's extension, notes merged by code. JSON answer (C6).
 * - plan: readOtio(content, {projectRate}) → suggestBindings → planImport (dry: nothing is committed) → the answer with the revision.
 * - apply: read + plan AGAIN from content (C7), the owner's bindings over the suggested (ix_unknown_ref / ix_bad_binding), the name
 *   default (the timeline's name, else the file name without its extension), ONE gov.commitAs({ allowInternal: true, label: 'Import a
 *   timeline', expectedRevision: body.expectedRevision ?? the planned revision, ops: [apply_timeline_import] }); skipped clips →
 *   ix_clip_skipped, transitions / crossfades left off for want of handle → ix_transition_dropped, a link left off → ix_link_dropped
 *   once the contract has that code (it has none yet: reported).
 * - InterchangeError → interchangeError(key, details, arg); InterchangeNotBuilt (a pure function not built yet) → 501.
 * The runtime opens no file and fetches nothing: a name in a file is only compared with the project's asset names (core relink).
 */
import {
  cleanIxName, INTERCHANGE_FORMAT_INFO, InterchangeError, InterchangeNotBuilt, IX_LIMITS, IX_NOTE_CODES, planImport, readOtio, suggestBindings,
  TIMELINE_IMPORT_OP, toInterchange, writeOtio, writeXmeml,
  type ApplyTimelineImportOutput, type IxBinding, type IxNote, type IxNoteCode, type IxTimeline, type ProjectDocument, type TimelineExportAnswer,
  type TimelineImportAnswer, type TimelineImportBody, type TimelineImportPlanAnswer, type TimelineImportPlanBody,
} from '@pulseframe/core';
import { outputDoc } from '../export.ts';
import { forPrincipal } from '../peoplePrivacy.ts';
import type { Principal } from '../governance.ts';
import { interchangeError, type InterchangeDeps, type InterchangeRuntime } from './contract.ts';

/** True once W2 has built the runtime. */
export const INTERCHANGE_RUNTIME_BUILT: boolean = true;

/** Map the pure functions' refusals to route errors (InterchangeError → its INTERCHANGE_API row; not built → 501). */
export function mapInterchange<R>(fn: () => R): R {
  try { return fn(); } catch (e) {
    if (e instanceof InterchangeNotBuilt) throw interchangeError('notBuilt', { what: e.message.slice(0, 200) });
    if (e instanceof InterchangeError) throw (interchangeError as (k: string, d: Record<string, unknown>, a: unknown) => Error)(e.key, e.details, e.arg);
    throw e;
  }
}

const cmpTime = (a: { value: string; timescale: number }, b: { value: string; timescale: number }) => {
  const l = BigInt(a.value) * BigInt(b.timescale), r = BigInt(b.value) * BigInt(a.timescale);
  return l < r ? -1 : l > r ? 1 : 0;
};
const MAX_KEYS = ['maxShiftFrames', 'frames', 'clips', 'files'];
/** Notes from several stages as one list: one row per code, counts summed, the earliest time kept, numeric maxima of shift / length details kept. */
export function mergeNotes(...lists: readonly (readonly IxNote[])[]): IxNote[] {
  const by = new Map<string, IxNote>();
  for (const list of lists) for (const n of list) {
    const had = by.get(n.code);
    if (!had) { by.set(n.code, { ...n, ...(n.detail ? { detail: { ...n.detail } } : {}) }); continue; }
    had.count += n.count;
    if (n.at && (had.at === null || cmpTime(n.at, had.at) < 0)) had.at = n.at;
    if (n.detail) for (const k of MAX_KEYS) {
      const v = n.detail[k];
      if (typeof v === 'number' && (had.detail === undefined || typeof had.detail[k] !== 'number' || v > (had.detail[k] as number))) had.detail = { ...had.detail, [k]: v };
    }
  }
  return [...by.values()];
}

/** A cleaned name made safe as a download file name (no path separators or characters Windows refuses), with the extension. */
export function ixFileName(name: string, ext: string): string {
  const base = cleanIxName(name, IX_LIMITS.maxFileName - ext.length).replace(/[/\\:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  return `${base || 'timeline'}${ext}`;
}
const stripExt = (fileName: string) => fileName.replace(/\.[^./\\]{1,8}$/, '');
const sameRate = (a: { num: number; den: number }, b: { num: number; den: number }) => a.num * b.den === b.num * a.den;
const clipCount = (t: IxTimeline) => t.tracks.reduce((s, tr) => s + tr.items.length, 0);
const PLACEABLE = ['video', 'audio', 'image'];
const LINK_DROPPED = (IX_NOTE_CODES as readonly string[]).includes('ix_link_dropped') ? ('ix_link_dropped' as IxNoteCode) : null;

export function createInterchangeRuntime(deps: InterchangeDeps): InterchangeRuntime {
  const { store, gov } = deps;

  const read = (doc: ProjectDocument, content: string) => mapInterchange(() => readOtio(content, { projectRate: doc.settings.frameRate }));

  return {
    async exportTimeline(p: Principal, projectId, q) {
      const { doc } = store.getProject(projectId);
      const target = { ...(q.sequenceId !== undefined ? { sequenceId: q.sequenceId } : {}), ...(q.variantId !== undefined ? { variantId: q.variantId } : {}) };
      outputDoc(doc, target); // 404 for an unknown sequence or variant, before anything else (C9)
      const readable = forPrincipal(doc, p);
      const info = INTERCHANGE_FORMAT_INFO[q.format];
      return mapInterchange((): TimelineExportAnswer => {
        const { timeline, notes } = toInterchange(readable, target);
        const w = q.format === 'otio' ? { text: writeOtio(timeline, readable), notes: [] as IxNote[] } : writeXmeml(timeline);
        return {
          format: q.format, fileName: ixFileName(timeline.name, info.ext), mimeType: info.mimeType, text: w.text, notes: mergeNotes(notes, w.notes),
          sequenceId: q.sequenceId ?? doc.mainSequenceId, variantId: q.variantId ?? null, tried: info.tried,
        };
      });
    },

    async plan(p: Principal, projectId, body: TimelineImportPlanBody) {
      const { doc: whole, revision } = store.getProject(projectId);
      const doc = forPrincipal(whole, p);
      const fileName = cleanIxName(body.fileName, IX_LIMITS.maxFileName) || 'timeline.otio';
      const r = read(doc, body.content);
      return mapInterchange((): TimelineImportPlanAnswer => {
        const bindings = suggestBindings(doc, r.timeline.media);
        const name = cleanIxName(r.timeline.name || stripExt(fileName), IX_LIMITS.maxSequenceName) || 'timeline';
        const planned = planImport(doc, r.timeline, bindings, { name, fileName, markMissing: true, lang: 'he' });
        const projectRate = doc.settings.frameRate;
        const byRef = new Map(bindings.map((b) => [b.ref, b]));
        return {
          revision, fileName,
          summary: { name: r.timeline.name, clips: clipCount(r.timeline), tracks: r.timeline.tracks.length, markers: r.timeline.markers.length, rate: r.timeline.rate, projectRate },
          rateDiffers: !sameRate(r.timeline.rate, projectRate), maxShiftFrames: r.maxShiftFrames,
          media: r.timeline.media.map((m) => ({ ...m, binding: byRef.get(m.ref) ?? { ref: m.ref, assetId: null, how: 'none' } })),
          notes: mergeNotes(r.notes, planned.notes),
        };
      });
    },

    async apply(p: Principal, projectId, body: TimelineImportBody) {
      const { doc, revision } = store.getProject(projectId);
      const fileName = cleanIxName(body.fileName, IX_LIMITS.maxFileName) || 'timeline.otio';
      const r = read(doc, body.content); // C7: read and plan again from the content; no client sends snapped times
      const suggested = mapInterchange(() => suggestBindings(doc, r.timeline.media));
      const chosen = body.bindings ?? {};
      for (const [ref, assetId] of Object.entries(chosen)) {
        const m = r.timeline.media.find((x) => x.ref === ref);
        if (!m) throw interchangeError('unknownRef', { ref }, ref);
        if (assetId === null) continue;
        const asset = Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId] : undefined;
        if (!asset || !PLACEABLE.includes(asset.kind)) throw interchangeError('badBinding', { ref, assetId }, m.name || ref);
      }
      const bindings: IxBinding[] = suggested.map((b) => (Object.hasOwn(chosen, b.ref) ? { ref: b.ref, assetId: chosen[b.ref] ?? null, how: chosen[b.ref] ? 'owner' : 'none' } : b));
      const name = cleanIxName(body.name ?? (r.timeline.name || stripExt(fileName)), IX_LIMITS.maxSequenceName) || 'timeline';
      const planned = mapInterchange(() => planImport(doc, r.timeline, bindings, { name, fileName, markMissing: body.markMissing ?? true, lang: body.lang ?? 'he' }));
      const res = gov.commitAs(p, {
        projectId, expectedRevision: body.expectedRevision ?? revision, allowInternal: true, label: 'Import a timeline',
        ops: [{ op: TIMELINE_IMPORT_OP, args: planned.args }],
      }) as { revision: number; transactionId?: string; proposal?: unknown; results?: { output?: Partial<ApplyTimelineImportOutput> }[] };
      if (res.proposal !== undefined || !res.results) throw interchangeError('proposeOnly', { mode: 'propose' });
      const out = res.results[0]?.output ?? {};
      const skipped = out.skipped ?? [];
      const partial = out.partial ?? [];
      // where each planned clip / marker starts, for the notes' times
      const startOf = new Map<string, { value: string; timescale: number }>();
      for (const t of planned.args.tracks) for (const c of t.clips) startOf.set(c.key, c.start);
      planned.args.markers.forEach((m, i) => startOf.set(`m${i}`, m.time));
      const opNotes: IxNote[] = [];
      for (const s of skipped) opNotes.push({ code: 'ix_clip_skipped', level: 'dropped', count: 1, at: startOf.get(s.key) ?? null, detail: { reason: s.reason, message: s.message.slice(0, 300) } });
      for (const s of partial) if (s.reason === 'transition_handle' || s.reason === 'crossfade_handle') opNotes.push({ code: 'ix_transition_dropped', level: 'dropped', count: 1, at: startOf.get(s.key) ?? null, detail: { reason: s.reason, message: s.message.slice(0, 300) } });
      // a link left off (link_rule): the contract has no note code for it yet; the integrator adds `ix_link_dropped` (then it is used)
      if (LINK_DROPPED) for (const s of partial) if (s.reason === 'link_rule') opNotes.push({ code: LINK_DROPPED, level: 'dropped', count: 1, at: startOf.get(s.key) ?? null, detail: { reason: s.reason, message: s.message.slice(0, 300) } });
      const skippedClips = skipped.filter((s) => !s.key.startsWith('m')).length;
      const answer: TimelineImportAnswer = {
        revision: res.revision, transactionId: res.transactionId ?? '', sequenceId: out.sequenceId ?? '',
        placed: Math.max(0, planned.placed - skippedClips), missing: planned.missing, skipped,
        maxShiftFrames: r.maxShiftFrames, notes: mergeNotes(r.notes, planned.notes, opNotes),
      };
      return answer;
    },
  };
}
