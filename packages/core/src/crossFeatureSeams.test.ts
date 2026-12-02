/**
 * Seams between features found by the whole-system audit of 2026-12-02 (part xfeat), each with the case that showed it. Synthetic
 * documents built through the operations (subject.testFixture.ts); the derived video is a hand-built fixture standing in for a tool's
 * result (labelled: no provider ran).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { OpError, validateProject, type ProjectDocument } from './index.ts';
import { behindSetup, tx } from './subject.testFixture.ts';

const refusal = (fn: () => unknown): OpError => { try { fn(); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('not refused'); };
/** behindSetup with a time-preserving derived copy of video A in the library (an "enhanced" picture). */
function withDerived() {
  const s = behindSetup();
  const A = s.doc.assets[s.A]!;
  const copy: Record<string, unknown> = { ...A, name: 'a-enhanced.mp4', contentHash: `sha256:${'9'.repeat(64)}`, provenance: { origin: 'derived', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', derived: { jobId: 'job_fixture', capabilityId: 'fixture.enhance', capabilityVersion: '0.1.0', graphDigest: `sha256:${'a'.repeat(64)}`, params: {}, sourceAssetIds: [s.A], outputName: 'video', outputRole: 'primary', encoding: 'display', provider: { id: 'fixture' }, sourceRangeStart: T.ZERO } } };
  delete copy.id;
  const r = tx(s.doc, [{ op: 'import_asset', args: { asset: copy } }], true);
  return { ...s, doc: r.doc as ProjectDocument, derived: r.results[0]!.output!.assetId as string };
}

describe('replace_clip_asset and privacy regions (ADR-0015: a motion track belongs to one file)', () => {
  it('a region that follows a motion track of the current file is refused in plain words with the way out, as replace_clip_media does (was: the generic invalid_result)', () => {
    const s = withDerived();
    const doc = tx(s.doc, [{ op: 'set_redact_region', args: { clipId: s.pic, region: { x: 0.45, y: 0.4, width: 0.3, height: 0.3, motionTrackId: s.mtA } } }]).doc;
    const e = refusal(() => tx(doc, [{ op: 'replace_clip_asset', args: { clipId: s.pic, assetId: s.derived } }]));
    expect([e.code, e.message, e.details.clipId]).toEqual(['incompatible', 'a privacy region of this clip follows a motion track of its current file', s.pic]);
    expect(e.hint).toMatch(/set_redact_region/);
  });
  it('a fixed region is kept and the result validates', () => {
    const s = withDerived();
    const doc = tx(s.doc, [{ op: 'set_redact_region', args: { clipId: s.pic, region: { x: 0.45, y: 0.4, width: 0.3, height: 0.3 } } }]).doc;
    const r = tx(doc, [{ op: 'replace_clip_asset', args: { clipId: s.pic, assetId: s.derived } }]);
    expect(validateProject(r.doc)).toEqual([]);
  });
});
