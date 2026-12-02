/**
 * Standing conditions marked on a clip in the timeline (journey audit 2026-12-02, round 3): computed from the document, never stored.
 * The first: a transition short on handle (the dissolve holds the previous clip's last picture for part of it).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, TRANSITION_HANDLE_WARNING, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { clipConditions } from './clipConditions.ts';

let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `cc${n++}_`, actor: 'test', allowInternal });
const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'a.mp4', contentHash: `sha256:${'f'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(4, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 120 }, provenance };
describe('clipConditions', () => {
  it('a transition with too little source after the previous clip marks its clip, with the sentence and the next step', () => {
    const r0 = tx(createProject({ id: 'prj_k', name: 'k', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
    const assetId = r0.results[0]!.output!.assetId as string;
    const two = tx(r0.doc, [{ op: 'add_clip', args: { assetId, start: f(0) } }, { op: 'add_clip', args: { assetId, start: f(120) } }]);
    const second = two.results[1]!.output!.clipId as string;
    expect(clipConditions(two.doc).size).toBe(0);
    const short = tx(two.doc, [{ op: 'set_transition', args: { clipId: second, type: 'dissolve', frames: 15, makeRoom: false } }]).doc;
    const c = clipConditions(short);
    expect([...c.keys()]).toEqual([second]);
    expect(c.get(second)!.map((x) => x.code)).toEqual(['transition_short_handle']);
    expect(c.get(second)![0]!.text.he).toBe(TRANSITION_HANDLE_WARNING.he);
    expect(c.get(second)![0]!.text.en).toBe(TRANSITION_HANDLE_WARNING.en);
  });
});
