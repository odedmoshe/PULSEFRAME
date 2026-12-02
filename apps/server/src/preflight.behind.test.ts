/**
 * Preflight rows of «מאחורי הדמות» (wave 8 behind; preflight.behind.ts). The builder's checks (W1), named after the plan's checks as
 * corrected by the verifier (C5, C6, C13, C2, C1). Synthetic documents built through the operations (core subject.testFixture.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { BEHIND_PREFLIGHT_CODES, BEHIND_PREFLIGHT_MESSAGES, BEHIND_PREFLIGHT_SEVERITY, lossFlags, ST, type OpCall, type ProjectDocument } from '@pulseframe/core';
import * as engine from '@pulseframe/engine';
import { BEHIND_HE } from '../../../packages/i18n/src/behind.ts';
import { behindSetup, f, tx } from '../../../packages/core/src/subject.testFixture.ts';
import type { Exporter } from './export.ts';
import { preflight } from './preflight.ts';
import { BEHIND_PREFLIGHT_BUILT, behindIssues, MAX_BEHIND_RUNS, outlinePastMask } from './preflight.behind.ts';

// a pass-through spy on the one evaluator, to count the frames the walk evaluates and see which tracks it keeps
vi.mock('@pulseframe/engine', async (orig) => { const m = await orig<typeof import('@pulseframe/engine')>(); return { ...m, evaluate: vi.fn(m.evaluate) }; });

const R = { num: 30, den: 1 };
const stubExporter = { plan: () => ({ blockers: [], warnings: [] }) } as unknown as Exporter;
const run = (doc: ProjectDocument, ops: OpCall[], internal = false) => tx(doc, ops, internal).doc;
const rect = (width = 0.2, height = 0.4, motionTrackId: string | null = null) => ({ source: 'shape' as const, shape: 'rect' as const, x: 0, y: 0, width, height, motionTrackId, feather: 0 });
const subj = (clipId: string, subject: ReturnType<typeof rect> | null = rect()): OpCall => ({ op: 'set_clip_subject', args: { clipId, subject } });
const behind = (clipIds: string[]): OpCall => ({ op: 'set_clip_behind', args: { clipIds, behind: true } });
const attach = (mtk: string, n: number): OpCall => ({ op: 'attach_motion_track', args: { motionTrackId: mtk, from: 1, x: Array.from({ length: n }, (_, k) => 5000 + 10 * k), y: Array.from({ length: n }, () => 5000), q: Array.from({ length: n }, () => 90), st: Array.from({ length: n }, () => ST.tracked), method: 'test', params: {}, createdAt: 'test' } });
const rows = (doc: ProjectDocument, code?: string) => behindIssues(doc, R).filter((i) => !code || i.code === code);
const ranges = (doc: ProjectDocument, code: string) => rows(doc, code).map((i) => [i.range!.startFrame, i.range!.endFrame]);
const toRanges = (flags: boolean[]) => flags.reduce<[number, number][]>((r, on, k) => { if (!on) return r; const last = r.at(-1); if (last && last[1] === k) last[1] = k + 1; else r.push([k, k + 1]); return r; }, []);
const secondHalf = (doc: ProjectDocument, V1: string, first: string) => doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.id === V1)!.clips.find((c) => c.id !== first)!.id;

describe('behind preflight rows: the contract', () => {
  it('five codes, all warnings (none blocks in shapes-only v1), each with an English message and a Hebrew title and line', () => {
    expect([...BEHIND_PREFLIGHT_CODES]).toEqual(['behind_no_subject', 'behind_in_transition', 'subject_track_loss', 'behind_covered', 'subject_masked']);
    for (const code of BEHIND_PREFLIGHT_CODES) {
      expect(BEHIND_PREFLIGHT_SEVERITY[code]).toBe('warning');
      expect(BEHIND_PREFLIGHT_MESSAGES[code]('the title "x"', 'frames 3–9')).toMatch(/^on frames 3–9 .*the title "x"/);
      expect((BEHIND_HE as Record<string, string>)[`behind.preflight.${code}`]).toBeTruthy();
    }
  });
  it('built, named in the scope sentence, and every row is a warning with no fix through preflight()', () => {
    expect(BEHIND_PREFLIGHT_BUILT).toBe(true);
    const s = behindSetup();
    const pf = preflight(stubExporter, run(s.doc, [behind([s.title])]), 1);
    expect(pf.scope).toMatch(/behind titles over pictures with no subject, in a transition, over a lost track, under a see-through picture, or over a shape past the picture's mask/);
    const mine = pf.issues.filter((i) => (BEHIND_PREFLIGHT_CODES as readonly string[]).includes(i.code));
    expect(mine.map((i) => [i.code, i.range])).toEqual([['behind_no_subject', { startFrame: 0, endFrame: 60 }]]);
    for (const i of mine) { expect(i.severity).toBe('warning'); expect('fix' in i).toBe(false); expect(i.ids).toEqual([s.title]); expect(i.message).toBe(BEHIND_PREFLIGHT_MESSAGES.behind_no_subject('the title "יום הולדת 5"', 'frames 0–59')); }
    expect(pf.blockers).toBe(0);
  });
  it('a document with no behind clip lists nothing (and evaluates nothing)', () => {
    const s = behindSetup();
    vi.mocked(engine.evaluate).mockClear();
    expect(rows(run(s.doc, [subj(s.pic)]))).toEqual([]);
    expect(vi.mocked(engine.evaluate)).not.toHaveBeenCalled();
  });
});

describe('behind preflight rows: the frame walk (C13)', () => {
  it('W1 check 11: a behind title over frames with no subject below lists behind_no_subject with exactly those frames; with the subject present, none', () => {
    const s = behindSetup();
    const doc = run(s.doc, [subj(s.stillClip), behind([s.title])]);
    expect(rows(doc)).toEqual([]);
    const short = run(doc, [{ op: 'trim_clip', args: { clipId: s.stillClip, edge: 'end', to: f(20) } }]);
    expect(rows(short).map((i) => [i.code, i.range])).toEqual([['behind_no_subject', { startFrame: 20, endFrame: 60 }]]);
  });

  it('W1 check 12: after a trim and a move of the title onto the uncovered part, behind_no_subject lists the uncovered frames; deleting the picture lists the whole title', () => {
    const s = behindSetup();
    const doc = run(s.doc, [subj(s.pic), behind([s.title]), { op: 'trim_clip', args: { clipId: s.pic, edge: 'end', to: f(30), includeLinked: false } }]);
    expect(ranges(doc, 'behind_no_subject')).toEqual([[30, 60]]);
    const moved = run(doc, [{ op: 'move_clip', args: { clipId: s.title, start: f(20) } }]);
    expect(ranges(moved, 'behind_no_subject')).toEqual([[30, 80]]);
    const gone = run(doc, [{ op: 'delete_clip', args: { clipId: s.pic } }]);
    expect(ranges(gone, 'behind_no_subject')).toEqual([[0, 60]]);
    expect(rows(gone).length).toBe(1);
  });

  it('W1 check 15 / C6: a transition on the subject picture lists behind_in_transition over its frames, the previous clip\'s out side included', () => {
    const s = behindSetup();
    let doc = run(s.doc, [subj(s.pic), behind([s.title]), { op: 'split_clip', args: { clipId: s.pic, at: f(30) } }]);
    const second = secondHalf(doc, s.V1, s.pic);
    doc = run(doc, [{ op: 'set_transition', args: { clipId: second, type: 'dissolve', frames: 10 } }]);
    const r = rows(doc);
    expect(r.map((i) => [i.code, i.range])).toEqual([['behind_in_transition', { startFrame: 30, endFrame: 40 }]]);
    expect(new Set(r[0]!.ids)).toEqual(new Set([s.title, s.pic, second]));
  });

  it('W1 C5: a track with a markLost span lists subject_track_loss over the timeline frames the closing filter flags (speed and reverse mapped as rendered)', () => {
    const s = behindSetup();
    let doc = run(s.doc, [attach(s.mtA, 239)], true);
    doc = run(doc, [subj(s.pic, rect(0.2, 0.2, s.mtA)), behind([s.title]), { op: 'edit_motion_track', args: { motionTrackId: s.mtA, markLost: { from: 40, to: 52 } } }]);
    const flags = lossFlags(doc.motionTracks[s.mtA]!, 30, false);
    // speed 1: timeline frame k shows source frame k
    const plain = toRanges(Array.from({ length: 60 }, (_, k) => flags[k] === 1));
    expect(plain.length).toBeGreaterThan(0);
    expect(ranges(doc, 'subject_track_loss')).toEqual(plain);
    expect(rows(doc, 'subject_track_loss')[0]!.ids).toEqual([s.title, s.pic, s.mtA]);
    expect(ranges(doc, 'behind_no_subject')).toEqual([]); // the lost frames have their own row
    // speed 2: frame k shows source frame 2k
    const fast = run(doc, [{ op: 'set_clip_speed', args: { clipId: s.pic, speed: 2, includeLinked: false } }]);
    expect(ranges(fast, 'subject_track_loss')).toEqual(toRanges(Array.from({ length: 60 }, (_, k) => flags[2 * k] === 1)));
    // reversed: whatever source frame the evaluator shows there
    const back = run(doc, [{ op: 'set_clip_reverse', args: { clipId: s.pic, reverse: true, includeLinked: false } }]);
    const shown = Array.from({ length: 60 }, (_, k) => (engine.evaluate(back, T.frameTime(k, R)).layers.find((l) => l.kind === 'video' && l.clipId === s.pic) as engine.VideoLayer).sourceFrameIndex);
    expect(shown[0]).toBeGreaterThan(shown[59]!);
    expect(ranges(back, 'subject_track_loss')).toEqual(toRanges(shown.map((src) => flags[src] === 1)));
  });

  it('W1 C2: a see-through (opacity < 1), masked or blended picture between lists behind_covered; an opaque one between lists nothing', () => {
    const s = behindSetup();
    const doc = run(s.doc, [subj(s.pic), behind([s.title])]); // B (V2) and the still (V3) lie between A and the title, both opaque
    expect(rows(doc)).toEqual([]);
    for (const op of [
      { op: 'set_clip_transform', args: { clipId: s.picB, transform: { opacity: 0.5 } } },
      { op: 'set_clip_mask', args: { clipId: s.picB, mask: { shape: 'ellipse' } } },
      { op: 'set_clip_blend', args: { clipId: s.picB, mode: 'multiply' } },
    ] as OpCall[]) {
      const r = rows(run(doc, [op]));
      expect(r.map((i) => [i.code, i.range])).toEqual([['behind_covered', { startFrame: 0, endFrame: 60 }]]);
      expect(r[0]!.ids).toEqual([s.title, s.pic, s.picB]);
    }
  });

  it('W1 C1: a shape past the subject picture\'s mask lists subject_masked', () => {
    const s = behindSetup();
    const doc = run(s.doc, [subj(s.pic, rect(0.5, 0.5)), behind([s.title])]);
    expect(rows(run(doc, [{ op: 'set_clip_mask', args: { clipId: s.pic, mask: { shape: 'rect', x: 0, y: 0, width: 0.9, height: 0.9 } } }]))).toEqual([]);
    const tight = rows(run(doc, [{ op: 'set_clip_mask', args: { clipId: s.pic, mask: { shape: 'rect', x: 0, y: 0, width: 0.3, height: 0.9 } } }]));
    expect(tight.map((i) => [i.code, i.range])).toEqual([['subject_masked', { startFrame: 0, endFrame: 60 }]]);
    expect(tight[0]!.ids).toEqual([s.title, s.pic]);
    // an inverted mask (a hole) inside the shape, and the rule of thumb's own geometry
    expect(rows(run(doc, [{ op: 'set_clip_mask', args: { clipId: s.pic, mask: { shape: 'ellipse', x: 0, y: 0, width: 0.1, height: 0.1, invert: true } } }]), 'subject_masked')).toHaveLength(1);
    const sq: [number, number][] = [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]];
    const m = { shape: 'rect' as const, x: 0, y: 0, width: 0.4, height: 0.4, radius: 0, feather: 0, invert: false };
    expect(outlinePastMask(sq, m, 100, 100)).toBe(false);
    expect(outlinePastMask(sq, { ...m, radius: 1 }, 100, 100)).toBe(true); // a fully rounded corner cuts the square's corner
    expect(outlinePastMask(sq, { ...m, shape: 'ellipse', width: 0.6, height: 0.6 }, 100, 100)).toBe(false); // corners at 0.283 < 0.3
    expect(outlinePastMask([], m, 100, 100)).toBe(false);
  });

  it('W1: the frame walk evaluates each frame once (like trackingIssues), keeps only the tracks it needs, and caps ranges at MAX_TRACK_RUNS', () => {
    const s = behindSetup();
    // subject on B only: V1 (below the lowest subject), the audio track and the tracks above the top overlay are left out
    let doc = run(s.doc, [subj(s.picB), { op: 'add_text', args: { text: 'שני', start: f(30), duration: f(60) } }]);
    const second = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text' && c.text === 'שני')!.id;
    doc = run(doc, [behind([s.title, second])]);
    const ev = vi.mocked(engine.evaluate);
    ev.mockClear();
    behindIssues(doc, R);
    expect(ev.mock.calls.map((c) => T.frameIndexAt(c[1], R))).toEqual(Array.from({ length: 90 }, (_, k) => k)); // 0–59 ∪ 30–89, each once
    const kept = ev.mock.calls[0]![0].sequences[doc.mainSequenceId]!.tracks.map((t) => t.id);
    const all = doc.sequences[doc.mainSequenceId]!.tracks;
    expect(kept).toEqual(all.filter((t) => t.clips.some((c) => c.id === s.picB || c.id === s.stillClip || c.type === 'text')).map((t) => t.id));
    expect(kept).not.toContain(s.V1);
    // 25 short subject pictures with gaps: 25 uncovered stretches → MAX_BEHIND_RUNS rows and one summing row
    expect(MAX_BEHIND_RUNS).toBe(20);
    let many = run(s.doc, [{ op: 'delete_clip', args: { clipId: s.pic } }, { op: 'delete_clip', args: { clipId: s.picB } }, { op: 'delete_clip', args: { clipId: s.stillClip } }, { op: 'add_text', args: { text: 'ארוך', start: f(0), duration: f(100) } }]);
    const long = many.sequences[many.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text' && c.text === 'ארוך')!.id;
    const r = tx(many, Array.from({ length: 25 }, (_, k) => ({ op: 'add_clip', args: { assetId: s.S, trackId: s.V1, start: f(4 * k), duration: f(2) } })));
    many = run(r.doc, [...r.results.map((x) => subj(x.output!.clipId as string)), behind([long])]);
    const none = rows(many, 'behind_no_subject').filter((i) => i.ids[0] === long);
    expect(none).toHaveLength(MAX_BEHIND_RUNS + 1);
    expect(none.slice(0, MAX_BEHIND_RUNS).map((i) => i.range)).toEqual(Array.from({ length: MAX_BEHIND_RUNS }, (_, k) => ({ startFrame: 4 * k + 2, endFrame: 4 * k + 4 })));
    expect(none.at(-1)!.range).toBeUndefined();
    expect(none.at(-1)!.message).toMatch(/^5 more stretch\(es\) of the same on the title "ארוך", 10 frame\(s\) in all, from frame 82 to frame 99$/);
  });
});
