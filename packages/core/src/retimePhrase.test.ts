/**
 * retime_transcript_phrase (journey audit 2026-12-02, round 3; owner decision on the J7 proposal): a cue that follows an imported
 * transcript is retimed by changing its phrase, in SOURCE time, exact rationals. Neighbouring phrases are never overlapped; word
 * times inside the phrase are scaled and marked approximate; undo is the transaction.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, OpError, validateProject, getOp, type OpCall, type ProjectDocument } from './index.ts';
import { ASSISTANT_EXCLUDED_OPS } from './assistantContract.ts';

let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `rt${n++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'d'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: { num: 30, den: 1 }, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance };
const ms = (x: number) => T.rt(x, 1000);
function setup() {
  const r0 = tx(createProject({ id: 'prj_r', name: 'r', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
  const assetId = r0.results[0]!.output!.assetId as string;
  const r = tx(r0.doc, [{ op: 'set_transcript', args: { assetId, language: 'he', origin: 'import', segments: [
    { start: ms(0), duration: ms(2500), text: 'שלום לכולם' },
    { start: ms(2600), duration: ms(2400), text: 'היום נלמד', words: [{ text: 'היום', start: ms(2600), duration: ms(1000) }, { text: 'נלמד', start: ms(3800), duration: ms(1000) }] },
    { start: ms(5100), duration: ms(2800), text: 'בואו נתחיל' },
  ] } }]);
  const segs = r.doc.transcripts[assetId]!.segments.map((s) => s.id);
  return { doc: r.doc, assetId, segs };
}
const retime = (assetId: string, segmentId: string, start: T.RationalTime, duration: T.RationalTime): OpCall => ({ op: 'retime_transcript_phrase', args: { assetId, segmentId, start, duration } });

describe('retime_transcript_phrase', () => {
  it('sets the phrase times exactly; words are scaled inside it and marked approximate; the document validates', () => {
    const { doc, assetId, segs } = setup();
    const r = tx(doc, [retime(assetId, segs[1]!, ms(2700), ms(2000))]);
    const seg = r.doc.transcripts[assetId]!.segments[1]!;
    expect([seg.start, seg.duration].map(T.normalize)).toEqual([ms(2700), ms(2000)].map(T.normalize));
    expect(seg.timing).toBe('approximate');
    expect(T.eq(seg.words[0]!.start, ms(2700))).toBe(true);
    expect(T.lte(T.add(seg.words[1]!.start, seg.words[1]!.duration), ms(4700))).toBe(true);
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('a phrase without words keeps its timing kind', () => {
    const { doc, assetId, segs } = setup();
    expect(tx(doc, [retime(assetId, segs[0]!, ms(100), ms(2000))]).doc.transcripts[assetId]!.segments[0]!.timing).toBe('segment');
  });
  it('refuses to overlap the phrase before or after it, with its own code and a next step', () => {
    const { doc, assetId, segs } = setup();
    for (const [start, dur, side] of [[2400, 1000, 'before'], [3000, 2500, 'after']] as const) {
      try { tx(doc, [retime(assetId, segs[1]!, ms(start), ms(dur))]); expect.unreachable(); } catch (e) {
        expect(e).toBeInstanceOf(OpError);
        expect((e as OpError).code).toBe('overlap');
        expect((e as OpError).message).toBe(`the phrase would overlap the phrase ${side} it`);
        expect((e as OpError).hint).toBeTruthy();
      }
    }
  });
  it('refuses a phrase outside the file, without length, or not found', () => {
    const { doc, assetId, segs } = setup();
    expect(() => tx(doc, [retime(assetId, segs[2]!, ms(9000), ms(2000))])).toThrow(/outside the file/);
    expect(() => tx(doc, [retime(assetId, segs[2]!, ms(5100), ms(0))])).toThrow(/positive/);
    expect(() => tx(doc, [retime(assetId, 'seg_gone', ms(0), ms(10))])).toThrow(/not found/);
  });
  it('is described for agents (every clip of the file follows), and is not offered to the assistant', () => {
    expect(getOp('retime_transcript_phrase')!.description).toMatch(/every clip/i);
    expect(ASSISTANT_EXCLUDED_OPS).toContain('retime_transcript_phrase');
  });
});

