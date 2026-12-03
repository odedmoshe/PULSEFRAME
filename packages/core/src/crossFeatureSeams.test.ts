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

describe('the clip-local clock (D1, clipClock.ts)', () => {
  it('split of a looping title stores the offset on the right part only; trim start moves it; a title without a loop stores nothing; zero is never stored', async () => {
    const { kitchenSink, f: F, tx: X } = await import('./crossFeature.testFixture.ts');
    const { findClip } = await import('./index.ts');
    const w = kitchenSink();
    const r = X(w.doc, [{ op: 'split_clip', args: { clipId: w.title, at: F(77) } }]);
    const right = findClip(r.doc, r.results[0]!.output!.rightClipId as string)!.clip;
    expect([findClip(r.doc, w.title)!.clip.clockOffset, right.clockOffset]).toEqual([undefined, F(67)]);
    const t = X(r.doc, [{ op: 'trim_clip', args: { clipId: right.id, edge: 'start', to: F(80) } }]);
    expect(findClip(t.doc, right.id)!.clip.clockOffset).toEqual(F(70));
    const back = X(t.doc, [{ op: 'delete_clip', args: { clipId: w.title } }, { op: 'trim_clip', args: { clipId: right.id, edge: 'start', to: F(10) } }]);
    expect(findClip(back.doc, right.id)!.clip.clockOffset).toBeUndefined(); // back at the whole title's start: 0, not stored
    expect(validateProject(back.doc)).toEqual([]);
    const plain = X(w.doc, [{ op: 'set_text_animation', args: { clipId: w.title, animation: null } }, { op: 'split_clip', args: { clipId: w.title, at: F(77) } }]);
    expect(findClip(plain.doc, plain.results[1]!.output!.rightClipId as string)!.clip.clockOffset).toBeUndefined();
  });
  it('a split long cue: both parts spread their pages over the whole cue', async () => {
    const { kitchenSink, f: F, tx: X } = await import('./crossFeature.testFixture.ts');
    const { findClip } = await import('./index.ts');
    const w = kitchenSink();
    const r = X(w.doc, [{ op: 'split_clip', args: { clipId: w.longCue, at: F(170) } }]);
    const left = findClip(r.doc, w.longCue)!.clip, right = findClip(r.doc, r.results[0]!.output!.rightClipId as string)!.clip;
    expect([left.clockOffset, left.type === 'caption' && left.clockTotal, right.clockOffset, right.type === 'caption' && right.clockTotal]).toEqual([undefined, F(120), F(50), F(120)]);
  });
  it('validation: a zero offset is not canonical', () => {
    const s = behindSetup();
    const d = structuredClone(s.doc);
    for (const t of Object.values(d.sequences)[0]!.tracks) for (const c of t.clips) if (c.id === s.title) c.clockOffset = T.ZERO;
    expect(validateProject(d).map((i) => i.code)).toEqual(['clip_clock']);
  });
});

describe('audience versions reach captions with their own style (D3)', () => {
  it('grandparents: a cue styled small and bare is enlarged and given a background like the track style, with a row each', async () => {
    const { kitchenSink, tx: X } = await import('./crossFeature.testFixture.ts');
    const { findClip, projectVariant, audienceChanges } = await import('./index.ts');
    const w = kitchenSink();
    const trk = findClip(w.doc, w.cue)!.track.id;
    const r = X(w.doc, [{ op: 'set_caption_cue_style', args: { trackId: trk, cueId: w.cue, style: { sizeFrac: 0.03, background: null } } }, { op: 'add_audience_version', args: { profile: 'grandparents' } }]);
    const v = r.results[1]!.output!.variantId as string;
    const cue = findClip(projectVariant(r.doc, v), w.cue)!.clip;
    expect(cue.type === 'caption' && cue.style).toMatchObject({ background: '#000000B3' });
    expect(cue.type === 'caption' && cue.style!.sizeFrac!).toBeGreaterThan(0.03);
    const rows = audienceChanges(r.doc, v, 1).changes.filter((c) => c.clipId === w.cue);
    expect(rows.map((c) => [c.rule, c.before])).toEqual([['caption_look', 0.03], ['caption_look', null]]);
    // the master is untouched
    expect(findClip(r.doc, w.cue)!.clip).toMatchObject({ style: { sizeFrac: 0.03, background: null } });
  });
});

describe('freeze_frame holds a keyed channel (D4, freezeHold.ts holdChannel)', () => {
  it('every curve: before the point unchanged, flat through the hold, after it the same curve later; exact or flagged approximate as documented', async () => {
    const { holdChannel, sampleKeyframes, TRANSFORM_RANGE } = await import('./index.ts');
    const R = { num: 30000, den: 1001 }, F = (k: number) => T.frameTime(k, R);
    const exactCurves = ['linear', 'hold', 'gentle', 'sharp'] as const, near = ['ease-in', 'ease-out'] as const, approx = ['ease-in-out', 'smooth', 'bounce'] as const;
    for (const easing of [...exactCurves, ...near, ...approx]) {
      const close = !(approx as readonly string[]).includes(easing); // the v1 cubics are divided through their handles: flagged, within float rounding
      const keys = [{ time: F(0), value: 0.2, easing }, { time: F(40), value: 0.9, easing: 'linear' as const }, { time: F(60), value: 0.5, easing: 'linear' as const }];
      const r = holdChannel(keys, F(17), F(9), R, TRANSFORM_RANGE.x);
      const v = (ks: typeof keys | typeof r.keys, k: number) => sampleKeyframes(ks, F(k), TRANSFORM_RANGE.x);
      expect([easing, r.exact]).toEqual([easing, (exactCurves as readonly string[]).includes(easing)]);
      for (let k = 0; k <= 17; k++) if (close) expect([easing, k, Math.abs(v(r.keys, k) - v(keys, k)) < 1e-9]).toEqual([easing, k, true]);
      for (let k = 17; k <= 26; k++) expect([easing, k, v(r.keys, k)]).toEqual([easing, k, v(keys, 17)]);
      for (let k = 26; k <= 80; k++) if (close) expect([easing, k, Math.abs(v(r.keys, k) - v(keys, k - 9)) < 1e-9]).toEqual([easing, k, true]);
    }
  });
});

describe('a transition left without enough handle: warn, never refuse (D5)', () => {
  it('slip, trim and move of the previous clip succeed and their output names the transition; an edit that leaves it whole says nothing', async () => {
    const { kitchenSink, f: F, tx: X } = await import('./crossFeature.testFixture.ts');
    const { TRANSITION_HANDLE_WARNING } = await import('./index.ts');
    const w = kitchenSink(); // pre (0–30, source 0–30 of a 600-frame file) then pic with a 10-frame dissolve
    const warned = (ops: Parameters<typeof X>[1]) => { const r = X(w.doc, ops); expect(validateProject(r.doc)).toEqual([]); return (r.results.at(-1)!.output?.warnings ?? []) as { code: string; clipId: string; needFrames: number; haveFrames: number }[]; };
    expect(warned([{ op: 'slip_clip', args: { clipId: w.pre, by: F(565) } }])).toEqual([{ code: TRANSITION_HANDLE_WARNING.code, clipId: w.pic, previousClipId: w.pre, needFrames: 10, haveFrames: 5 }]);
    expect(warned([{ op: 'slip_clip', args: { clipId: w.pre, by: F(100) } }])).toEqual([]);
    expect(warned([{ op: 'move_clip', args: { clipId: w.pre, start: F(0) } }, { op: 'trim_clip', args: { clipId: w.pre, edge: 'start', to: F(1) } }])).toEqual([]);
    expect(TRANSITION_HANDLE_WARNING.he).toMatch(/קצרו את המעבר או הזיזו את החיתוך/);
    expect(TRANSITION_HANDLE_WARNING.en).toMatch(/Shorten the transition or move the cut/);
  });
});

describe('merge_cues keeps the first cue and says what of the second goes (D6)', () => {
  it('the first cue\'s own style and format wording stay; the second\'s style and format wording are named in a warning', async () => {
    const { kitchenSink, f: F, tx: X } = await import('./crossFeature.testFixture.ts');
    const { findClip, MERGE_CUES_DROPPED } = await import('./index.ts');
    const w = kitchenSink();
    const trk = findClip(w.doc, w.cue)!.track.id;
    const r0 = X(w.doc, [{ op: 'add_cue', args: { trackId: trk, start: F(80), duration: F(20), text: 'שני' } }]);
    const second = r0.results[0]!.output!.clipId as string;
    const r1 = X(r0.doc, [
      { op: 'set_caption_cue_style', args: { trackId: trk, cueId: second, style: { color: '#00FF00' } } },
      { op: 'set_variant_override', args: { variantId: w.fmt, clipId: w.cue, text: 'ראשון בפורמט' } },
      { op: 'set_variant_override', args: { variantId: w.fmt, clipId: second, text: 'שני בפורמט' } },
    ]);
    const r = X(r1.doc, [{ op: 'merge_cues', args: { clipId: w.cue } }]);
    expect(validateProject(r.doc)).toEqual([]);
    const merged = findClip(r.doc, w.cue)!.clip;
    expect(merged.type === 'caption' && merged.style).toEqual({ color: '#FF0000' });
    expect(r.doc.variants[w.fmt]!.overrides[w.cue]!.text).toBe('ראשון בפורמט');
    expect(r.results[0]!.output!.warnings).toEqual([{ code: MERGE_CUES_DROPPED.code, clipId: second, dropped: ['style', 'format_text'], variantIds: [w.fmt] }]);
    // nothing of the second set: no warning
    const plain = X(r0.doc, [{ op: 'merge_cues', args: { clipId: w.cue } }]);
    expect(plain.results[0]!.output).toBeUndefined();
  });
  it('no locale-dependent case mapping or ordering in core or engine (a Turkish system would lowercase I to ı; X5: localeCompare orders by the machine\'s language)', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const hits: string[] = [];
    for (const dir of ['packages/core/src', 'packages/engine/src']) {
      const walk = (p: string) => { for (const e of readdirSync(p, { withFileTypes: true })) { const q = join(p, e.name); if (e.isDirectory()) walk(q); else if (q.endsWith('.ts') && !q.includes('.test.')) { if (/\.toLocale(Lower|Upper)Case\(|\.localeCompare\(/.test(readFileSync(q, 'utf8'))) hits.push(q); } } };
      walk(join(new URL('../../..', import.meta.url).pathname, dir));
    }
    expect(hits).toEqual([]);
  });
});

describe('a cue keeps its pages through an end trim (X3)', () => {
  it('trimming the end of a long cue: every remaining frame shows the page it showed; a one-page cue stores nothing', async () => {
    const { kitchenSink, f: F, tx: X } = await import('./crossFeature.testFixture.ts');
    const { findClip } = await import('./index.ts');
    const w = kitchenSink();
    const r = X(w.doc, [{ op: 'trim_clip', args: { clipId: w.longCue, edge: 'end', to: F(200) } }]);
    const cue = findClip(r.doc, w.longCue)!.clip;
    expect([cue.clockOffset, cue.type === 'caption' && cue.clockTotal]).toEqual([undefined, F(120)]);
    expect(validateProject(r.doc)).toEqual([]);
    const short = X(w.doc, [{ op: 'trim_clip', args: { clipId: w.cue, edge: 'end', to: F(60) } }]);
    expect(findClip(short.doc, w.cue)!.clip).not.toHaveProperty('clockTotal');
  });
});
