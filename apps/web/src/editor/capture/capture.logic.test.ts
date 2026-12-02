/**
 * The interface's pure logic (wave 8 capture, W3). STAND-IN, labelled: `takesPlacement` of core is W1's body (it throws CaptureNotBuilt in
 * the pre-pass), so the placement tests pass `STAND_IN_PLACE`, a plain version of its documented rule (every take at `at`; the take that
 * started last has sourceIn 0, each earlier one (latest − own offset) µs in); the real function is exercised by W1's property tests and
 * by proof:capture check 5. Nothing here calls a take good or in sync.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dictionaries, type Key } from '@pulseframe/i18n';
import * as T from '@pulseframe/time';
import { createProject, RECORDING_LIMITS, voiceOverFromAnchor, voiceOverPlacement, type ImportJobView, type ProjectDocument, type TakeTiming } from '@pulseframe/core';
import {
  barWarnings, choiceBitsPerSecond, defaultChoices, defaultScreenRate, formatBytes, formatClock, interruptedText, layoutFor, minutesFitText, needsReload, placeArgs, problemText, sessionOutcome, sessionRemainingSeconds, takeKinds, toOptions, waitingLine,
  type PlaceDeps, type SessionTake,
} from './capture.logic.ts';

const say = (lang: 'he' | 'en') => (k: Key): string => dictionaries[lang][k];
const R30 = { num: 30, den: 1 };
const STAND_IN_PLACE: PlaceDeps = {
  takesPlacement(takes: readonly TakeTiming[], at: number, rate) {
    const latest = Math.max(...takes.map((t) => t.startOffsetUs));
    return { takes: takes.map((t) => ({ assetId: t.assetId, role: t.role, start: T.frameTime(at, rate), sourceIn: T.fromMicros(latest - t.startOffsetUs) })), skipped: [] };
  },
};
const room = (free: number | null, reserve = 2 * 1024 ** 3, ceiling: number | null = null) => ({ freeDiskBytes: free, reserveBytes: reserve, ceilingRoomBytes: ceiling, maxFileBytes: 0 });

describe('the choices', () => {
  it('the screen rate is the project\'s when it is exactly 30 or 60, else 30', () => {
    expect([R30, { num: 60, den: 1 }, { num: 25, den: 1 }, { num: 30000, den: 1001 }, { num: 24, den: 1 }].map(defaultScreenRate)).toEqual([30, 60, 30, 30, 30]);
    expect(defaultChoices({ num: 60, den: 1 }).rate).toBe(60);
  });
  it('the takes a choice makes, and the sum of their asked bitrates', () => {
    expect(takeKinds({ mode: 'screen', microphone: false })).toEqual(['screen']);
    expect(takeKinds({ mode: 'screen-camera', microphone: true })).toEqual(['screen', 'camera', 'voice']);
    const b = RECORDING_LIMITS.bitsPerSecond;
    expect(choiceBitsPerSecond({ mode: 'screen', microphone: false, rate: 30 })).toBe(b.screen30);
    expect(choiceBitsPerSecond({ mode: 'screen', microphone: false, rate: 60 })).toBe(b.screen60);
    expect(choiceBitsPerSecond({ mode: 'screen-camera', microphone: true, rate: 60 })).toBe(b.screen60 + b.camera + b.voice48k);
    expect(choiceBitsPerSecond({ mode: 'camera', microphone: false, rate: 60 })).toBe(b.camera);
  });
  it('computer sound is asked only with a screen', () => {
    expect(toOptions({ ...defaultChoices(R30), mode: 'camera', computerSound: true }).computerSound).toBe(false);
    expect(toOptions({ ...defaultChoices(R30), mode: 'screen', computerSound: true }).computerSound).toBe(true);
  });
});

describe('minutes that fit', () => {
  it('says the estimate with the core function\'s number, never a guess', () => {
    const bps = choiceBitsPerSecond({ mode: 'screen', microphone: false, rate: 30 });
    const free = 2 * 1024 ** 3 + 35 * 60 * (bps / 8) * 3.5;
    const he = minutesFitText(room(free), bps, say('he')), en = minutesFitText(room(free), bps, say('en'));
    expect(he).toBe('מקום לכ־35 דקות הקלטה בדיסק הזה (הערכה)');
    expect(en).toBe('Room for about 35 minutes of recording on this disk (estimate)');
  });
  it('unreadable space is said, not invented; a full disk says 0, not a negative number', () => {
    expect(minutesFitText(room(null), 8e6, say('he'))).toBe(dictionaries.he['capture.minutesUnknown']);
    expect(minutesFitText(null, 8e6, say('en'))).toBe(dictionaries.en['capture.minutesUnknown']);
    expect(minutesFitText(room(1024), 8e6, say('en'))).toContain('about 0 minutes');
  });
});

describe('words', () => {
  it('every problem has a sentence in both languages; the denied one names what, lower case in English', () => {
    const ps = [{ kind: 'denied', what: 'screen' }, { kind: 'denied', what: 'camera' }, { kind: 'denied', what: 'microphone' }, { kind: 'busy' }, { kind: 'no-codec' }, { kind: 'insecure' }, { kind: 'no-api' }, { kind: 'no-computer-sound' }, { kind: 'backlog-warn' }, { kind: 'backlog-stop' }, { kind: 'cap-reached' }, { kind: 'disk-full' }, { kind: 'no-device', what: 'camera' }, { kind: 'no-device', what: 'microphone' }, { kind: 'no-device', what: 'screen' }] as const;
    for (const lang of ['he', 'en'] as const) for (const p of ps) { const s = problemText(p, say(lang), lang); expect(s.length).toBeGreaterThan(10); expect(s).not.toContain('{'); }
    expect(problemText({ kind: 'denied', what: 'microphone' }, say('en'), 'en')).toBe('The browser was not allowed to use the microphone. Allow it from the lock icon beside the address, then try again.');
    expect(problemText({ kind: 'denied', what: 'camera' }, say('he'), 'he')).toContain('למצלמה');
    expect(problemText({ kind: 'no-device', what: 'microphone' }, say('he'), 'he')).toBe(dictionaries.he['capture.noDevice'].replace('{what}', 'מיקרופון'));
    expect(problemText({ kind: 'no-device', what: 'camera' }, say('en'), 'en')).toContain('no camera');
  });
  it('a route code uses its error.code line, an unknown one its own message', () => {
    expect(problemText({ kind: 'server', code: 'recording_closed', message: 'x' }, say('he'), 'he')).toBe(dictionaries.he['error.code.recording_closed']);
    expect(problemText({ kind: 'server', code: 'something_new', message: 'plain words' }, say('he'), 'he')).toBe('plain words');
  });
  it('a problem kind added later falls back to its own sentence, never blank', () => {
    expect(problemText({ kind: 'no_device', message: 'No camera found' } as never, say('en'), 'en')).toBe('No camera found');
    expect(problemText({ kind: 'mystery' } as never, say('en'), 'en')).toBe('mystery');
  });
  it('the interrupted line carries the time that arrived', () => { expect(interruptedText(say('en'), 83_000)).toBe('The recording was cut off; what arrived up to 1:23 was kept.'); });
  it('clock and size', () => {
    expect([0, 999, 61_000, 3_725_000].map(formatClock)).toEqual(['0:00', '0:00', '1:01', '1:02:05']);
    expect([0, 2048, 5 * 1024 ** 2, 2.5 * 1024 ** 3].map(formatBytes)).toEqual(['0 KB', '2 KB', '5.0 MB', '2.50 GB']);
  });
  it('each warning shows once', () => {
    const w = barWarnings({ kind: 'recording', elapsedMs: 1, savedBytes: 1, backlogBytes: 1, warnings: [{ kind: 'backlog-warn' }, { kind: 'backlog-warn' }, { kind: 'disk-full' }] }, say('en'), 'en');
    expect(w.map((x) => x.key)).toEqual(['backlog-warn', 'disk-full']);
  });
});

const voiceFromAnchor = voiceOverFromAnchor; // W3's duplicate was dropped (integrator): its property test now runs on the core rule
describe('a voice-over lands where its anchor says', () => {
  it('start is a frame boundary at or after max(0, anchor); sourceIn is never negative; start − sourceIn is the anchor exactly (property)', () => {
    fc.assert(fc.property(fc.integer({ min: -480_000, max: 48_000 * 3600 }), fc.constantFrom({ num: 30, den: 1 }, { num: 30000, den: 1001 }, { num: 25, den: 1 }, { num: 60, den: 1 }), (samples, rate) => {
      const anchor = T.rt(samples, 48_000);
      const { start, sourceIn } = voiceFromAnchor(anchor, rate);
      expect(T.isFrameAligned(start, rate)).toBe(true);
      expect(T.isNegative(sourceIn)).toBe(false);
      expect(T.isNegative(start)).toBe(false);
      if (!T.isNegative(anchor)) { expect(T.eq(T.sub(start, sourceIn), anchor)).toBe(true); expect(T.lt(sourceIn, T.frameTime(1, rate))).toBe(true); }
      else { expect(T.isZero(start)).toBe(true); expect(T.eq(sourceIn, T.sub(T.ZERO, anchor))).toBe(true); }
    }), { numRuns: 300 });
  });
  it('the engine\'s placement (voiceOverPlacement from m0, K, latency) is the core rule applied to its anchor (property)', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 40 }), fc.integer({ min: -(2 ** 40), max: 2 ** 40 }), fc.integer({ min: 0, max: 96_000 }), fc.constantFrom(R30, { num: 30000, den: 1001 }, { num: 25, den: 1 }), (m0, K, latencySamples, rate) => {
      const p = voiceOverPlacement({ m0, K, latencySamples, sampleRate: 48_000 }, rate);
      expect(voiceOverFromAnchor(p.anchor, rate)).toEqual(p);
    }), { numRuns: 300 });
  });
  it('placeArgs uses done.placement for the take of that anchor, and the record\'s anchor otherwise (the same rule)', () => {
    const anchor = T.rt(48_000 * 3 + 7, 48_000);
    const v = take('aV', 'voice', 0, { voiceOver: { anchor, sampleRate: 48_000, latencySamples: 0, latencySource: 'stated' } });
    const viaRecord = placeArgs([v], 0, R30, 'he', STAND_IN_PLACE)!.args.takes[0]!;
    const viaDone = placeArgs([v], 0, R30, 'he', STAND_IN_PLACE, voiceOverFromAnchor(anchor, R30))!.args.takes[0]!;
    expect(viaDone).toEqual(viaRecord);
    // a placement of ANOTHER anchor (another take) is not used for this one
    const other = placeArgs([v], 0, R30, 'he', STAND_IN_PLACE, voiceOverFromAnchor(T.rt(0, 1), R30))!.args.takes[0]!;
    expect(other).toEqual(viaRecord);
  });
  it('an anchor exactly on a frame starts there with sourceIn 0', () => {
    const r = voiceFromAnchor(T.frameTime(90, R30), R30);
    expect(T.eq(r.start, T.frameTime(90, R30)) && T.isZero(r.sourceIn)).toBe(true);
  });
});

function docWith(recs: Record<string, object | null>): ProjectDocument {
  const d = createProject({ id: 'prj_cap', name: 'C', width: 640, height: 360, frameRate: R30 });
  for (const [id, rec] of Object.entries(recs)) {
    const voice = (rec as { kind?: string } | null)?.kind === 'voice';
    d.assets[id] = { id, kind: voice ? 'audio' : 'video', name: `${id}.bin`, contentHash: `sha256:${id.padEnd(64, '0')}`, byteSize: 1, container: 'x', mimeType: 'x', duration: T.rt(90, 30), provenance: { origin: 'upload', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', upload: { via: 'browser', ...(rec ? { recording: rec } : {}) } } } as never;
  }
  return d;
}
const job = (jobId: string, state: ImportJobView['state'], assetId: string | null): ImportJobView => ({ jobId, projectId: 'prj_cap', name: jobId, byteSize: 1, via: 'browser', state, waitingFor: null, percent: null, queuePosition: null, reasons: [], assetId, deduplicated: false, error: null, batchId: null, dropId: null, retryOf: null, attempt: 1, createdAt: '', updatedAt: '' });
const rec = (kind: string, startOffsetUs: number, more: object = {}) => ({ kind, session: 'rec_abcdefgh', mime: kind === 'voice' ? 'audio/wav' : 'video/webm', startOffsetUs, ...more });

describe('the session\'s import jobs', () => {
  const d = docWith({ aS: rec('screen', 0, { rate: { num: 30, den: 1 } }), aC: rec('camera', 120_000, { rate: { num: 30, den: 1 } }), aV: null });
  it('waits until every job has finished, however many are ready', () => {
    const seen = new Map([['j1', job('j1', 'ready', 'aS')], ['j2', job('j2', 'converting', null)]]);
    expect(sessionOutcome(['j1', 'j2'], seen, d)).toEqual({ state: 'waiting', done: 1, total: 2 });
    expect(sessionOutcome(['j1', 'j2', 'j3'], seen, d)).toMatchObject({ state: 'waiting', total: 3 });
  });
  it('a ready job whose asset the document does not hold yet keeps waiting, and asks for a reload', () => {
    const seen = new Map([['j1', job('j1', 'ready', 'aS')], ['j2', job('j2', 'ready', 'aGone')]]);
    expect(sessionOutcome(['j1', 'j2'], seen, d).state).toBe('waiting');
    expect(needsReload(['j1', 'j2'], seen, d)).toBe(true);
    expect(needsReload(['j1'], seen, d)).toBe(false);
  });
  it('all finished: the takes come from the asset\'s record, a failed job is counted, never hidden', () => {
    const seen = new Map([['j1', job('j1', 'ready', 'aS')], ['j2', job('j2', 'ready', 'aC')], ['j3', job('j3', 'failed', null)], ['j4', job('j4', 'ready', 'aV')]]);
    const o = sessionOutcome(['j1', 'j2', 'j3', 'j4'], seen, d);
    expect(o.state).toBe('ready');
    if (o.state !== 'ready') return;
    expect(o.takes.map((t) => [t.kind, t.startOffsetUs])).toEqual([['screen', 0], ['camera', 120_000]]);
    expect(o.failed).toBe(1);
    expect(o.missingRecord).toBe(1);
  });
});

const take = (assetId: string, kind: SessionTake['kind'], startOffsetUs: number, more: Partial<SessionTake> = {}): SessionTake => ({ jobId: `j_${assetId}`, assetId, kind, startOffsetUs, duration: T.rt(90, 30), interrupted: false, ...more });
describe('the time left while the files convert (W1 remainingSeconds)', () => {
  it('the most any unfinished job reports, null when none does; the line says it with the measured-pace label and that the take is on disk', () => {
    const j = (id: string, state: ImportJobView['state'], remainingSeconds?: number) => ({ ...job(id, state, null), ...(remainingSeconds !== undefined ? { remainingSeconds } : {}) });
    const seen = new Map([['a', j('a', 'converting', 130)], ['b', j('b', 'converting', 20)], ['c', j('c', 'ready', 999)]]);
    expect(sessionRemainingSeconds(['a', 'b', 'c'], seen)).toBe(130);
    expect(sessionRemainingSeconds(['c'], seen)).toBeNull();
    expect(sessionRemainingSeconds(['x'], new Map([['x', j('x', 'converting')]]))).toBeNull();
    expect(waitingLine(say('he'), 'W', 1, 3, 130)).toBe(`W (1/3) · ${dictionaries.he['capture.remaining'].replace('{n}', '2')} · ${dictionaries.he['capture.savedOnDisk']}`);
    expect(waitingLine(say('en'), 'W', 0, 1, null)).toBe(`W (0/1) · ${dictionaries.en['capture.savedOnDisk']}`);
    expect(waitingLine(say('en'), 'W', 0, 1, 10)).toContain('Less than a minute left');
  });
});
describe('the place_recording call', () => {
  it('screen + camera: the layout follows the language, lanes are named in it, every take starts at the playhead frame', () => {
    const takes = [take('aS', 'screen', 0), take('aC', 'camera', 120_000)];
    const he = placeArgs(takes, 45, R30, 'he', STAND_IN_PLACE)!, en = placeArgs(takes, 45, R30, 'en', STAND_IN_PLACE)!;
    expect(he.args.layoutId).toBe('layout.pip-bottom-left');
    expect(en.args.layoutId).toBe('layout.pip-bottom-right');
    expect(layoutFor('he')).toBe(he.args.layoutId);
    expect(he.args.laneNames?.screen).toBe('מסך');
    expect(en.args.laneNames?.camera).toBe('Camera');
    expect(he.args.takes.every((t) => T.eq(t.start, T.frameTime(45, R30)))).toBe(true);
    expect(he.args.takes.find((t) => t.role === 'screen')!.sourceIn).toEqual(T.fromMicros(120_000));
  });
  it('no layout unless exactly one screen and one camera', () => {
    expect(placeArgs([take('aS', 'screen', 0)], 0, R30, 'he', STAND_IN_PLACE)!.args.layoutId).toBeUndefined();
    expect(placeArgs([take('aS', 'screen', 0), take('aV', 'voice', 5)], 0, R30, 'he', STAND_IN_PLACE)!.args.layoutId).toBeUndefined();
    expect(placeArgs([take('aC', 'camera', 0)], 0, R30, 'en', STAND_IN_PLACE)!.args.layoutId).toBeUndefined();
  });
  it('a voice-over is placed by its anchor, whatever the playhead frame was', () => {
    const anchor = T.rt(48_000 * 2 + 1234, 48_000); // 2 s and 1234 samples
    const v = take('aV', 'voice', 0, { voiceOver: { anchor, sampleRate: 48_000, latencySamples: 480, latencySource: 'stated' } });
    const a = placeArgs([v], 999, R30, 'he', STAND_IN_PLACE)!.args.takes[0]!;
    const b = placeArgs([v], 0, R30, 'he', STAND_IN_PLACE)!.args.takes[0]!;
    expect(a).toEqual(b);
    expect(T.eq(T.sub(a.start, a.sourceIn!), anchor)).toBe(true);
    expect(a.role).toBe('voice');
  });
  it('nothing to place is null; a take the placement left out is reported', () => {
    expect(placeArgs([], 0, R30, 'he', STAND_IN_PLACE)).toBeNull();
    const none: PlaceDeps = { takesPlacement: () => ({ takes: [], skipped: [{ assetId: 'aS', why: 'shorter_than_a_frame' }] }) };
    expect(placeArgs([take('aS', 'screen', 0)], 0, R30, 'he', none)).toBeNull();
  });
});

describe('the session\'s import jobs from their job rows (integrator, after the first browser run)', () => {
  it('a finished row is a view sessionOutcome reads; an open row says nothing; a finished view never goes back', async () => {
    const { viewFromJobRow, mergeSeen } = await import('./capture.logic.ts');
    expect(viewFromJobRow('j1', { status: 'succeeded', output: { assetId: 'aS' } })).toMatchObject({ jobId: 'j1', state: 'ready', assetId: 'aS' });
    expect(viewFromJobRow('j1', { status: 'succeeded', output: {} })).toBeNull();
    expect(viewFromJobRow('j1', { status: 'failed' })).toMatchObject({ state: 'failed', assetId: null });
    expect(viewFromJobRow('j1', { status: 'running' })).toBeNull();
    expect(viewFromJobRow('j1', null)).toBeNull();
    const ready = viewFromJobRow('j1', { status: 'succeeded', output: { assetId: 'aS' } })!;
    const open = { ...ready, state: 'converting' as const, assetId: null };
    expect(mergeSeen(ready, open)).toBe(ready);
    expect(mergeSeen(open, ready)).toBe(ready);
    const d = createProject({ id: 'prj_cap', name: 'C', width: 640, height: 360, frameRate: { num: 30, den: 1 } });
    d.assets.aS = { id: 'aS', kind: 'video', name: 'a', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'x', mimeType: 'x', duration: T.rt(3, 1), provenance: { origin: 'upload', importedAt: '', importedBy: 't', upload: { via: 'browser', recording: { kind: 'screen', session: 'rec_abcdefgh', mime: 'video/webm', startOffsetUs: 0 } } } } as never;
    expect(sessionOutcome(['j1'], new Map([['j1', ready]]), d)).toMatchObject({ state: 'ready', takes: [{ assetId: 'aS', kind: 'screen' }] });
  });
});
