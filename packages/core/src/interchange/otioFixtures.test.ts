/**
 * The hand-written OTIO fixtures (packages/fixtures/otio, verify C15): each `.otio` is ours, tiny, written from the published schema,
 * and carries an `.expected.json` beside it whose positions were computed by hand from OTIO's own rules (never by our writer). The
 * reader, the planner and the op must land where those files say (C1 speed, C2 audio crossfade, C3 centred transition, C4d clip
 * markers, C11 disabled track, C12 unknown schema / __proto__ / bidi names).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { findClip, type MediaClip } from '../index.ts';
import { readOtio } from './otioRead.ts';
import { writeOtio } from './otioWrite.ts';
import { suggestBindings } from './relink.ts';
import { planImport } from './planImport.ts';
import type { ApplyTimelineImportOutput } from './contract.ts';
import { audioAsset, projectWith, tx, undone, videoAsset } from './ixSupport.testing.ts';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/otio');
const read = (name: string) => fs.readFileSync(path.join(DIR, name), 'utf8');
const rate = (s: string) => { const [num, den] = s.split('/').map(Number); return { num: num!, den: den! }; };
interface ExpClip { track: number; name: string; media?: string; atFrames: number; durationFrames: number; sourceIn: { value: string; timescale: number }; speed?: { num: number; den: number }; transitionIn?: { inOffsetFrames: number; outOffsetFrames: number } }
const codes = (notes: { code: string }[]) => notes.map((n) => n.code).sort();

function checkClips(name: string, projectRate: { num: number; den: number }, clips: ExpClip[]) {
  const { timeline } = readOtio(read(name), { projectRate });
  const fr = (n: number) => T.frameTime(n, projectRate);
  const media = new Map(timeline.media.map((m) => [m.ref, m.name]));
  const got = timeline.tracks.flatMap((t, ti) => t.items.map((c) => ({ ti, c })));
  expect(got.length, name).toBe(clips.length);
  clips.forEach((e, i) => {
    const { ti, c } = got[i]!;
    expect(ti, `${name} ${e.name} track`).toBe(e.track);
    expect(c.name).toBe(e.name);
    if (e.media) expect(media.get(c.media!)).toBe(e.media);
    expect(c.at, `${e.name} at`).toEqual(fr(e.atFrames));
    expect(c.duration, `${e.name} duration`).toEqual(fr(e.durationFrames));
    expect(T.eq(c.sourceIn, e.sourceIn), `${e.name} sourceIn ${JSON.stringify(c.sourceIn)}`).toBe(true);
    expect(c.speed).toEqual(e.speed);
    if (e.transitionIn) {
      expect(c.transitionIn?.inOffset).toEqual(fr(e.transitionIn.inOffsetFrames));
      expect(c.transitionIn?.outOffset).toEqual(fr(e.transitionIn.outOffsetFrames));
    } else expect(c.transitionIn).toBeUndefined();
  });
  return timeline;
}

describe('hand-written OTIO fixtures', () => {
  it('every fixture has its expected-facts file, and nothing else is in the folder', () => {
    const files = fs.readdirSync(DIR).sort();
    const otio = files.filter((f) => f.endsWith('.otio'));
    expect(otio.length).toBeGreaterThanOrEqual(4);
    for (const f of otio) expect(files, f).toContain(f.replace(/\.otio$/, '.expected.json'));
    expect(files.every((f) => f.endsWith('.otio') || f.endsWith('.expected.json'))).toBe(true);
    for (const f of files) expect(fs.statSync(path.join(DIR, f)).size, f).toBeLessThan(16 * 1024);
  });

  it('C1: a 2× clip followed by a clip lands where OTIO\'s summing rule puts it, at 24 and at 30 fps', () => {
    const e = JSON.parse(read('speed_c1.expected.json')) as { projectRates: Record<string, { clips: ExpClip[]; maxShiftFrames: number }>; sourceSpanSeconds: Record<string, number> };
    for (const [r, x] of Object.entries(e.projectRates)) {
      checkClips('speed_c1.otio', rate(r), x.clips);
      expect(readOtio(read('speed_c1.otio'), { projectRate: rate(r) }).maxShiftFrames).toBe(x.maxShiftFrames);
    }
    // placed in a project: the 2× clip shows 4 s of its file (source span = duration × speed), the next clip starts at 2 s
    const { doc, ids } = projectWith({ num: 24, den: 1 }, [videoAsset('fast.mov', 10), videoAsset('after.mov', 10)]);
    const { timeline } = readOtio(read('speed_c1.otio'), { projectRate: doc.settings.frameRate });
    const plan = planImport(doc, timeline, suggestBindings(doc, timeline.media), { name: 'c1', fileName: 'speed_c1.otio', markMissing: true, lang: 'en' });
    const r = tx(doc, [{ op: 'apply_timeline_import', args: plan.args }], true);
    const out = r.results[0]!.output as unknown as ApplyTimelineImportOutput;
    expect(out.skipped).toEqual([]);
    const fast = findClip(r.doc, out.clipIds['t0c0']!)!.clip as MediaClip, after = findClip(r.doc, out.clipIds['t0c1']!)!.clip as MediaClip;
    expect(fast.assetId).toBe(ids['fast.mov']);
    expect(T.toSeconds(fast.duration) * (fast.speed!.num / fast.speed!.den)).toBe(e.sourceSpanSeconds.fast);
    expect(after.start).toEqual(T.rt(2, 1));
  });

  it('C3: a centred dissolve keeps the cut and becomes our dissolve of in+out frames at the cut', () => {
    const e = JSON.parse(read('transition_c3.expected.json')) as { projectRate: string; clips: ExpClip[]; planned: { B: { transitionIn: { type: string; frames: number } } }; notes: string[] };
    const projectRate = rate(e.projectRate);
    const timeline = checkClips('transition_c3.otio', projectRate, e.clips);
    const { doc } = projectWith(projectRate, [videoAsset('A.mov', 10), videoAsset('B.mov', 10)]);
    const plan = planImport(doc, timeline, suggestBindings(doc, timeline.media), { name: 'c3', fileName: 'transition_c3.otio', markMissing: true, lang: 'en' });
    expect(plan.args.tracks[0]!.clips[1]!.transitionIn).toEqual(e.planned.B.transitionIn);
    for (const c of e.notes) expect(codes(plan.notes)).toContain(c);
    const r = tx(doc, [{ op: 'apply_timeline_import', args: plan.args }], true);
    const out = r.results[0]!.output as unknown as ApplyTimelineImportOutput;
    expect(out.partial).toEqual([]);
    const b = findClip(r.doc, out.clipIds['t0c1']!)!.clip as MediaClip;
    expect(b.start).toEqual(T.rt(2, 1));
    expect(b.transition).toEqual({ type: 'dissolve', frames: 12 });
  });

  it('C2: an audio-track transition becomes our crossfade (the earlier clip lengthened into its handle), never set_transition', () => {
    const e = JSON.parse(read('crossfade_c2.expected.json')) as { projectRate: string; clips: ExpClip[]; planned: { voice: { crossfadeIn: number } }; afterImport: Record<string, { atFrames: number; durationFrames: number; fadeOutFrames?: number; fadeInFrames?: number }> };
    const projectRate = rate(e.projectRate);
    const fr = (n: number) => T.frameTime(n, projectRate);
    const timeline = checkClips('crossfade_c2.otio', projectRate, e.clips);
    const { doc } = projectWith(projectRate, [audioAsset('music.wav', 10), audioAsset('voice.wav', 10)]);
    const plan = planImport(doc, timeline, suggestBindings(doc, timeline.media), { name: 'c2', fileName: 'crossfade_c2.otio', markMissing: true, lang: 'en' });
    const voice = plan.args.tracks[0]!.clips[1]!;
    expect(voice.crossfadeIn).toEqual(fr(e.planned.voice.crossfadeIn));
    expect(voice.transitionIn).toBeUndefined();
    const r = tx(doc, [{ op: 'apply_timeline_import', args: plan.args }], true);
    const out = r.results[0]!.output as unknown as ApplyTimelineImportOutput;
    expect(out.partial).toEqual([]);
    const m = findClip(r.doc, out.clipIds['t0c0']!)!.clip as MediaClip, v = findClip(r.doc, out.clipIds['t0c1']!)!.clip as MediaClip;
    expect([m.start, m.duration, m.fadeOut]).toEqual([fr(e.afterImport.music!.atFrames), fr(e.afterImport.music!.durationFrames), fr(e.afterImport.music!.fadeOutFrames!)]);
    expect([v.start, v.duration, v.fadeIn]).toEqual([fr(e.afterImport.voice!.atFrames), fr(e.afterImport.voice!.durationFrames), fr(e.afterImport.voice!.fadeInFrames!)]);
    expect(m.transition).toBeUndefined();
    expect(undone(doc, r.doc)).toEqual(doc);
  });

  it('NTSC, float noise, clip markers, a Python.1 item, a disabled track, bidi names and a __proto__ key', () => {
    const e = JSON.parse(read('misc_ntsc.expected.json')) as { projectRate: string; clips: ExpClip[]; tracksEnabled: boolean[]; markers: { atFrames: number; label: string; color: string }[]; notes: string[]; noHash: boolean; maxShiftFrames: number };
    const projectRate = rate(e.projectRate);
    const timeline = checkClips('misc_ntsc.otio', projectRate, e.clips);
    const res = readOtio(read('misc_ntsc.otio'), { projectRate });
    expect(timeline.rate).toEqual({ num: 24000, den: 1001 });
    expect(timeline.tracks.map((t) => t.enabled)).toEqual(e.tracksEnabled);
    expect(timeline.markers).toEqual(e.markers.map((m) => ({ at: T.frameTime(m.atFrames, projectRate), label: m.label, color: m.color })));
    expect(codes(res.notes)).toEqual([...e.notes].sort());
    expect(timeline.media.some((m) => m.hash)).toBe(!e.noHash);
    expect(res.maxShiftFrames).toBe(e.maxShiftFrames);
    expect(timeline.media.every((m) => !m.name.includes('/') && !m.name.includes('\\'))).toBe(true);
    // the disabled track imports hidden; the MissingReference with no file leaves a red «חסר» marker
    const { doc } = projectWith(projectRate, [videoAsset('A one.mov', 200, projectRate), videoAsset('b.mov', 10, projectRate)]);
    const plan = planImport(doc, timeline, suggestBindings(doc, timeline.media), { name: 'misc', fileName: 'misc_ntsc.otio', markMissing: true, lang: 'he' });
    expect(plan.args.tracks.map((t) => t.off ?? false)).toEqual([false, true]);
    expect(plan.missing).toBe(1);
    expect(plan.args.markers.at(-1)).toEqual({ time: T.ZERO, label: 'חסר: IMG_2041.MOV', color: 'red' });
    const r = tx(doc, [{ op: 'apply_timeline_import', args: plan.args }], true);
    const out = r.results[0]!.output as unknown as ApplyTimelineImportOutput;
    expect(r.doc.sequences[out.sequenceId]!.tracks.map((t) => [t.kind, t.hidden])).toEqual([['video', false], ['video', true]]);
    expect(out.markerIds.length).toBe(3);
  });

  it('a timeline read from a foreign file writes back to the same facts (available ranges that do not start at 0 kept)', () => {
    for (const [name, r] of [['misc_ntsc.otio', { num: 24000, den: 1001 }], ['speed_c1.otio', { num: 24, den: 1 }], ['transition_c3.otio', { num: 24, den: 1 }], ['crossfade_c2.otio', { num: 24, den: 1 }]] as const) {
      const once = readOtio(read(name), { projectRate: r });
      const { doc } = projectWith(r, []);
      const twice = readOtio(writeOtio(once.timeline, doc), { projectRate: r });
      expect(twice.timeline.tracks, name).toEqual(once.timeline.tracks);
      expect(twice.timeline.markers, name).toEqual(once.timeline.markers);
      expect(twice.timeline.media.map((m) => [m.name, m.availableStart, m.availableDuration]), name).toEqual(once.timeline.media.map((m) => [m.name, m.availableStart, m.availableDuration]));
    }
  });
});
