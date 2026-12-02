/**
 * A project made without a format choice takes the shape and frame rate of the first video placed on its empty timeline (journey
 * audit 2026-12-02, round 2; product direction: a general-purpose editor, not one format). The core part: the optional flag
 * settings.formatPending (absent on old projects, which then behave as explicit), set_project_format's optional frameRate (only
 * while nothing is on the timeline), and every set_project_format clearing the flag.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, validateProject, type OpCall, type ProjectDocument } from './index.ts';

let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `ff${n++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const R25 = { num: 25, den: 1 };
const video = { kind: 'video' as const, name: 'wide.mp4', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(4, 1),
  video: { width: 1920, height: 1080, frameRate: R25, codec: 'h264', rotation: 0, frameCount: 100 }, provenance };

describe('settings.formatPending', () => {
  it('createProject writes it only when asked; a document with it validates; one without it is as before', () => {
    const pending = createProject({ id: 'prj_a', name: 'a', formatPending: true });
    expect(pending.settings.formatPending).toBe(true);
    expect(validateProject(pending)).toEqual([]);
    expect('formatPending' in createProject({ id: 'prj_b', name: 'b' }).settings).toBe(false);
  });
  it('the first video\'s shape and rate in one transaction with the clip; undo is the transaction', () => {
    const d0 = tx(createProject({ id: 'prj_c', name: 'c', formatPending: true }), [{ op: 'import_asset', args: { asset: video } }], true);
    const assetId = d0.results[0]!.output!.assetId as string;
    const r = tx(d0.doc, [{ op: 'set_project_format', args: { width: 1920, height: 1080, frameRate: R25 } }, { op: 'add_clip', args: { assetId, start: T.ZERO } }]);
    expect(r.doc.settings).toMatchObject({ width: 1920, height: 1080, frameRate: R25 });
    expect(r.doc.settings.formatPending).toBeUndefined();
    const clip = r.doc.sequences.seq_main!.tracks.find((t) => t.kind === 'video')!.clips[0]!;
    expect(T.frameIndexAt(clip.duration, R25)).toBe(100);
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('a frame rate is refused once something is on the timeline; any set_project_format clears the flag', () => {
    const d0 = tx(createProject({ id: 'prj_d', name: 'd', formatPending: true }), [{ op: 'add_text', args: { text: 'x', start: T.ZERO, duration: T.rt(1, 1) } }]);
    expect(() => tx(d0.doc, [{ op: 'set_project_format', args: { frameRate: R25 } }])).toThrow(/frame rate .*empty/);
    const chosen = tx(d0.doc, [{ op: 'set_project_format', args: { width: 1080, height: 1080 } }]);
    expect(chosen.doc.settings.formatPending).toBeUndefined();
  });
});
