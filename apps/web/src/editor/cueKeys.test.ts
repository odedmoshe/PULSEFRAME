/**
 * The cue-edge keys (follow-up round P3): eight commands in the registry with their chords, words in both languages for the
 * palette and the shortcuts list, no chord shared with any other command, and one retime_transcript_phrase through the editor's
 * commit when a transcript cue is chosen (nothing otherwise, nothing on a locked caption track).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { COMMANDS, Keymap } from './commands.ts';
import { CUE_NUDGE_KEYS } from './cueRetime.ts';

const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `ck${n++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'d'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance };
function world(locked = false) {
  const r0 = tx(createProject({ id: 'prj_k', name: 'k', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
  const assetId = r0.results[0]!.output!.assetId as string;
  const r1 = tx(r0.doc, [{ op: 'add_clip', args: { assetId, start: f(0), sourceIn: f(0), duration: f(240) } }, { op: 'set_transcript', args: { assetId, language: 'he', origin: 'import', segments: [{ start: T.rt(2, 1), duration: T.rt(2, 1), text: 'שלום' }] } }]);
  const r2 = tx(r1.doc, [{ op: 'add_caption_track', args: { mode: 'transcript' } }]);
  const trackId = r2.results[0]!.output!.trackId as string;
  let doc = r2.doc;
  if (locked) doc = tx(doc, [{ op: 'update_track', args: { trackId, locked: true } }]).doc;
  const seg = doc.transcripts[assetId]!.segments[0]!;
  return { doc, trackId, seg, assetId };
}
const fakeStorage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('cue-edge keys', () => {
  it('eight commands with their chords, words in Hebrew and English, and each chord bound to that command only', () => {
    const km = new Keymap(fakeStorage());
    for (const k of CUE_NUDGE_KEYS) {
      const c = COMMANDS.find((x) => x.id === k.id)!;
      expect(c.keys).toEqual([k.key]);
      expect(c.text?.he).toMatch(/כתובית/);
      expect(c.text?.en).toMatch(/Caption/);
      expect(km.lookupAll(k.key).map((x) => x.id)).toEqual([k.id]);
    }
  });
  it('with a transcript cue chosen: one retime through commit; nothing chosen or a locked track: off', async () => {
    for (const locked of [false, true]) {
      const w = world(locked);
      const commits: OpCall[][] = [];
      const editor = (pick: unknown) => ({ doc: w.doc, getState: () => ({ captionPick: pick }), commit: async (ops: OpCall[] | (() => OpCall[] | null)) => { const o = typeof ops === 'function' ? ops() : ops; if (o) commits.push(o); return null; } }) as never;
      const later = COMMANDS.find((c) => c.id === 'cue.startLater')!;
      expect(later.enabled!(editor(null))).toBe(false);
      const e = editor({ trackId: w.trackId, sourceId: w.seg.id, frame: 60 });
      if (locked) { expect(later.enabled!(e)).toBe(false); continue; }
      expect(later.enabled!(e)).toBe(true);
      await later.run(e);
      expect(commits).toHaveLength(1);
      expect(commits[0]![0]!.op).toBe('retime_transcript_phrase');
      expect(T.eq((commits[0]![0]!.args as { start: T.RationalTime }).start, f(61))).toBe(true);
    }
  });
});
