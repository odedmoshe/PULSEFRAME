/**
 * The body of apply_timeline_import (wave 8 interchange, verify C10): each skip reason provoked, a failing clip / transition /
 * crossfade / link / marker skipped (never the whole import), ix_empty only when nothing was placed, affectedIds complete, undo exact.
 * Also relink (hash, then exactly one name, then none) and the reader's refusals.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { findClip, OpError, type MediaClip } from '../index.ts';
import { InterchangeError, IX_SKIP_REASONS, TIMELINE_IMPORT_OP_BUILT, type ApplyTimelineImportArgs, type ApplyTimelineImportOutput, type IxMediaRef, type IxPlannedClip } from './index.ts';
import { readOtio } from './otioRead.ts';
import { suggestBindings } from './relink.ts';
import { audioAsset, imageAsset, lutAsset, projectWith, tx, undone, videoAsset } from './ixSupport.testing.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const setup = () => projectWith(R, [videoAsset('v.mov', 10, R), audioAsset('a.wav', 10), imageAsset('p.png'), lutAsset('look.cube'), videoAsset('mute.mov', 10, R, false)]);
const clip = (key: string, assetId: string, start: number, dur: number, extra: Partial<IxPlannedClip> = {}): IxPlannedClip => ({ key, assetId, start: f(start), duration: f(dur), sourceIn: T.ZERO, gain: 1, ...extra });
const args = (tracks: ApplyTimelineImportArgs['tracks'], markers: ApplyTimelineImportArgs['markers'] = []): ApplyTimelineImportArgs => ({ name: 'imp', fileName: 'x.otio', tracks, markers, steps: [] });
const run = (doc: Parameters<typeof tx>[0], a: ApplyTimelineImportArgs) => { const r = tx(doc, [{ op: 'apply_timeline_import', args: a }], true); return { r, out: r.results[0]!.output as unknown as ApplyTimelineImportOutput }; };

describe('apply_timeline_import body', () => {
  it('is built', () => expect(TIMELINE_IMPORT_OP_BUILT).toBe(true));

  it('skips each failing clip with its reason and places the rest; every skip reason can be provoked', () => {
    const { doc, ids } = setup();
    const v = ids['v.mov']!, a = ids['a.wav']!;
    const a1 = args([
      { kind: 'video', name: 'V1', clips: [
        clip('ok', v, 0, 30),
        clip('missing', 'ast_none', 30, 10),
        clip('lut', ids['look.cube']!, 40, 10),
        clip('outside', v, 50, 10, { sourceIn: f(295) }),
        clip('overlap', v, 20, 20),
        clip('offgrid', v, 100, 10, { start: T.add(f(100), T.rt(1, 1000)) }),
        clip('revstill', ids['p.png']!, 120, 10, { reverse: true }),
        clip('nohandle', v, 200, 30, { sourceIn: f(270), transitionIn: { type: 'dissolve', frames: 10 } }),
        clip('nohandle2', v, 230, 10, { transitionIn: { type: 'dissolve', frames: 10 } }),
      ] },
      { kind: 'audio', name: 'A1', clips: [
        clip('freeze', v, 0, 10, { freeze: true }),
        clip('nopic', a, 0, 30, { linkKey: 'k1' }),
        clip('xf', a, 60, 30, { crossfadeIn: f(10) }),
        clip('linkbad', a, 100, 20, { linkKey: 'k2' }),
      ] },
      { kind: 'video', name: 'V2', clips: [clip('mutevid', ids['mute.mov']!, 0, 30, { linkKey: 'k1' }), clip('linkbad2', v, 100, 10, { linkKey: 'k2' })] },
    ], [{ time: f(5), label: 'ok', color: 'green' }, { time: T.rt(1, 1000), label: 'off', color: 'blue' }]);
    const { r, out } = run(doc, a1);
    const reason = (k: string) => out.skipped.find((s) => s.key === k)?.reason;
    expect(reason('missing')).toBe('asset_missing');
    expect(reason('lut')).toBe('asset_kind');
    expect(reason('revstill')).toBe('asset_kind');
    expect(reason('outside')).toBe('source_outside');
    expect(reason('overlap')).toBe('overlap');
    expect(reason('offgrid')).toBe('not_aligned');
    expect(reason('freeze')).toBe('freeze_rule');
    expect(reason('m1')).toBe('not_aligned');
    const part = (k: string) => out.partial.filter((s) => s.key === k).map((s) => s.reason);
    // nohandle: the clip before it on V1 ('ok') ends at 30, not at 200: no previous clip, a reveal is allowed; nohandle2 follows nohandle
    // whose source ends at 300 = the file's end: no handle → the transition alone is left off
    expect(part('nohandle2')).toEqual(['transition_handle']);
    expect(part('xf')).toEqual(['crossfade_handle']);
    expect(part('linkbad')).toEqual(['link_rule']);
    expect(part('linkbad2')).toEqual(['link_rule']);
    const seen = new Set([...out.skipped, ...out.partial].map((s) => s.reason));
    for (const why of IX_SKIP_REASONS) expect(seen.has(why), why).toBe(true);
    // placed: ok, nohandle, nohandle2, nopic, xf, linkbad, mutevid, linkbad2
    const seq = r.doc.sequences[out.sequenceId]!;
    expect(seq.tracks.flatMap((t) => t.clips).length).toBe(Object.keys(out.clipIds).length);
    expect(Object.keys(out.clipIds).sort()).toEqual(['linkbad', 'linkbad2', 'mutevid', 'nohandle', 'nohandle2', 'nopic', 'ok', 'xf']);
    // k1 linked a picture-only clip with a sound clip of the same length on another track
    const nopic = findClip(r.doc, out.clipIds['nopic']!)!.clip as MediaClip, mutevid = findClip(r.doc, out.clipIds['mutevid']!)!.clip as MediaClip;
    expect(nopic.linkGroupId).not.toBeNull();
    expect(nopic.linkGroupId).toBe(mutevid.linkGroupId);
    expect((findClip(r.doc, out.clipIds['nohandle2']!)!.clip as MediaClip).transition).toBeUndefined();
    expect(out.markerIds.length).toBe(1);
    // affectedIds: the sequence, its track order, its tracks, clips and markers
    expect(new Set(r.results[0]!.affectedIds)).toEqual(new Set([out.sequenceId, `order:${out.sequenceId}`, ...out.trackIds, ...Object.values(out.clipIds), ...out.markerIds]));
    expect(undone(doc, r.doc)).toEqual(doc);
  });

  it('a sound file without picture on a picture track is asset_kind; an off track is hidden / muted', () => {
    const { doc, ids } = setup();
    const { r, out } = run(doc, args([{ kind: 'video', name: 'V', off: true, clips: [clip('snd', ids['a.wav']!, 0, 10), clip('pic', ids['v.mov']!, 10, 10)] }, { kind: 'audio', name: 'A', off: true, clips: [clip('s', ids['a.wav']!, 0, 10)] }]));
    expect(out.skipped).toEqual([expect.objectContaining({ key: 'snd', reason: 'asset_kind' })]);
    expect(r.doc.sequences[out.sequenceId]!.tracks.map((t) => [t.kind, t.hidden, t.muted])).toEqual([['video', true, false], ['audio', false, true]]);
  });

  it('refuses ix_empty only when no clip and no marker was placed, and changes nothing', () => {
    const { doc } = setup();
    const e = (() => { try { run(doc, args([{ kind: 'video', name: 'V', clips: [clip('x', 'ast_none', 0, 10)] }])); } catch (x) { return x; } return null; })();
    expect(e).toBeInstanceOf(OpError);
    expect((e as OpError).details.reason).toBe('ix_empty');
    // one marker alone is an import
    expect(run(doc, args([], [{ time: f(3), label: 'only', color: 'red' }])).out.markerIds.length).toBe(1);
  });

  it('speed: the source span is duration × speed, checked against the file; reverse and freeze kept', () => {
    const { doc, ids } = setup();
    const v = ids['v.mov']!;
    const { r, out } = run(doc, args([{ kind: 'video', name: 'V', clips: [
      clip('fast', v, 0, 150, { speed: { num: 2, den: 1 } }), // 5 s × 2 = 10 s: exactly the file
      clip('tooFast', v, 150, 151, { speed: { num: 2, den: 1 } }),
      clip('rev', v, 400, 30, { reverse: true, speed: { num: 1, den: 2 } }),
      clip('hold', v, 500, 90, { freeze: true, sourceIn: f(299) }),
    ] }]));
    expect(out.skipped.map((s) => [s.key, s.reason])).toEqual([['tooFast', 'source_outside']]);
    const rev = findClip(r.doc, out.clipIds['rev']!)!.clip as MediaClip;
    expect([rev.reverse, rev.speed]).toEqual([true, { num: 1, den: 2 }]);
    expect((findClip(r.doc, out.clipIds['hold']!)!.clip as MediaClip).freeze).toBe(true);
  });
});

describe('relink (hash, then exactly one name, then none)', () => {
  it('binds by hash first, by a unique case-insensitive name second, never a LUT, never an ambiguous name', () => {
    const { doc, ids } = projectWith(R, [videoAsset('Clip.MOV', 10, R), videoAsset('dup.mov', 10, R), videoAsset('dup.mov', 10, R), lutAsset('look.cube')]);
    const hashOf = (id: string) => doc.assets[id]!.contentHash;
    const m = (ref: string, name: string, extra: Partial<IxMediaRef> = {}): IxMediaRef => ({ ref, name, ...extra });
    const b = suggestBindings(doc, [
      m('m0', 'other-name.mov', { hash: hashOf(ids['Clip.MOV']!) }),
      m('m1', 'clip.mov'),
      m('m2', 'dup.mov'),
      m('m3', 'look.cube'),
      m('m4', 'clip.mov', { availableDuration: T.rt(12, 1) }),
    ]);
    expect(b.map((x) => [x.ref, x.how])).toEqual([['m0', 'hash'], ['m1', 'name'], ['m2', 'none'], ['m3', 'none'], ['m4', 'name']]);
    expect(b[4]!.durationOffFrames).toBe(60);
    expect(b[1]!.durationOffFrames).toBeUndefined();
  });
});

describe('reader refusals and caps', () => {
  const tl = (children: unknown[]) => JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: 'x', tracks: { OTIO_SCHEMA: 'Stack.1', children } });
  const key = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof InterchangeError ? e.key : String(e); } return 'read'; };
  it('not a Timeline, bad JSON, depth 65, Infinity → unreadable; more than 2,000 clips → tooManyClips', () => {
    const P = { projectRate: R };
    expect(key(() => readOtio('{"OTIO_SCHEMA": "Python.1"}', P))).toBe('unreadable');
    expect(key(() => readOtio('[]', P))).toBe('unreadable');
    expect(key(() => readOtio('{"OTIO_SCHEMA":"Timeline.1","x":' + '['.repeat(65) + ']'.repeat(65) + '}', P))).toBe('unreadable');
    expect(key(() => readOtio('{"OTIO_SCHEMA":"Timeline.1","x": Infinity}', P))).toBe('unreadable');
    const t = (v: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: 30, value: v });
    const c = { OTIO_SCHEMA: 'Clip.2', name: 'c', source_range: { start_time: t(0), duration: t(1) } };
    expect(key(() => readOtio(tl([{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: Array(2001).fill(c) }]), P))).toBe('tooManyClips');
    expect(key(() => readOtio(tl([{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: Array(2000).fill(c) }]), P))).toBe('read');
  });
  it('a time value of 1e400 is unreadable, never Infinity in arithmetic', () => {
    const bad = { OTIO_SCHEMA: 'Clip.2', name: 'c', source_range: { start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 30, value: 0 }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 30, value: 1 } } };
    const text = tl([{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [bad] }]).replace('"value":1}', '"value":1e400}');
    expect(key(() => readOtio(text, { projectRate: R }))).toBe('unreadable');
  });
  it('a URL or path in the file is only a name: never fetched, never opened', () => {
    const t = (v: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: 30, value: v });
    const c = (url: string) => ({ OTIO_SCHEMA: 'Clip.2', name: 'c', source_range: { start_time: t(0), duration: t(10) }, media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: url } }, active_media_reference_key: 'DEFAULT_MEDIA' });
    const { timeline } = readOtio(tl([{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [c('http://127.0.0.1:1/x'), c('../../etc/passwd')] }]), { projectRate: R });
    expect(timeline.media.map((m) => m.name)).toEqual(['x', 'passwd']);
  });
});
