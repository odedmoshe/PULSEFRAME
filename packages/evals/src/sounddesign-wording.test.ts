/**
 * Keeps the Hebrew of «הצעות סאונד» (packages/i18n/src/soundDesign.ts HE_SOUND_DESIGN) in step with the fixed English of core
 * SOUND_DESIGN_REFUSALS (the op) and SOUND_DESIGN_API (the routes): every sentence is worded in Hebrew with a next step, and every
 * pattern of the table is used. Also: the shared strings exist in both languages with the same keys, counts have one/other forms, and
 * nothing calls a suggestion fitting or good (verify C12). Pre-pass: the op refusals other than notBuilt are worded from the table's
 * own sentences; W1's row provokes each op refusal through apply_sound_suggestions (notBuilt cannot be provoked once the body is built).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, OpError, SOUND_DESIGN_API, SOUND_DESIGN_REFUSALS, soundGainCap, type ProjectDocument } from '@pulseframe/core';
import { dictionaries, HE_SOUND_DESIGN, SOUND_DESIGN_EN, SOUND_DESIGN_HE, SOUND_DESIGN_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [
  SOUND_DESIGN_REFUSALS.notBuilt.message(), SOUND_DESIGN_REFUSALS.notBuiltin.message('sfx.boom'), SOUND_DESIGN_REFUSALS.assetMissing.message('sfx.pop'),
  SOUND_DESIGN_REFUSALS.tooLoud.message('title:clp_a'), SOUND_DESIGN_REFUSALS.duplicateKey.message('title:clp_a'), SOUND_DESIGN_REFUSALS.served.message('title:clp_a'),
  SOUND_DESIGN_REFUSALS.trackNotOurs.message('trk_a'), SOUND_DESIGN_REFUSALS.runNotOurs.message('rrn_a'), SOUND_DESIGN_REFUSALS.anchorMissing.message('clp_a'),
];
const apiSentences = [
  SOUND_DESIGN_API.notBuilt.message(), SOUND_DESIGN_API.ownerRequired.message(), SOUND_DESIGN_API.proposeOnly.message(), SOUND_DESIGN_API.staleRevision.message(3, 5),
  SOUND_DESIGN_API.unknownSuggestion.message('title:clp_a'), SOUND_DESIGN_API.notAlternative.message('title:clp_a', 'sfx.riser'), SOUND_DESIGN_API.notHeard.message('Thud'),
  SOUND_DESIGN_API.markedBad.message('Thud'), SOUND_DESIGN_API.nothingChosen.message(),
];

describe('sounddesign refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = SOUND_DESIGN_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_SOUND_DESIGN[i]![1](HE_SOUND_DESIGN[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(SOUND_DESIGN_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(SOUND_DESIGN_REFUSALS).length + Object.keys(SOUND_DESIGN_API).length);
  });
  it('a route refusal a guarded-mode agent can get names no booth answer', () => {
    for (const en of [SOUND_DESIGN_API.ownerRequired.message(), SOUND_DESIGN_API.proposeOnly.message()]) {
      expect(en).not.toMatch(/booth|heard|marked/i);
      expect(translateRefusal('he', en)).not.toMatch(/תא הבדיקה|„טוב“/);
    }
  });
  it('W1: each op refusal provoked through apply_sound_suggestions is worded by the same pattern', () => {
    const R = { num: 30, den: 1 }, f = (k: number) => T.frameTime(k, R);
    const made = (id: string, k: number) => ({ kind: 'audio' as const, name: `${id}.wav`, contentHash: `sha256:${k.toString(16).padStart(64, '0')}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(4, 10), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } });
    let doc: ProjectDocument = createProject({ id: 'prj_sdw', name: 'W', width: 640, height: 360, frameRate: R });
    const t1 = applyTransaction(doc, [{ op: 'add_text', args: { text: 'א', start: f(0), duration: f(30) } }], { idSeed: 'a_', actor: 'test' });
    doc = t1.doc;
    const anchor = t1.results[0]!.output!.clipId as string;
    const own = applyTransaction(doc, [{ op: 'add_track', args: { kind: 'audio' } }], { idSeed: 'b_', actor: 'test' });
    const ownTrack = own.results[0]!.output!.trackId as string;
    doc = own.doc;
    const pl = (key: string, at: number, extra: Record<string, unknown> = {}) => ({ key, kind: 'title', anchorClipId: anchor, cueAt: f(at), sfxId: 'sfx.thud', start: f(at), gain: 0.2, ...extra });
    const call = (d: ProjectDocument, args: Record<string, unknown>) => applyTransaction(d, [{ op: 'apply_sound_suggestions', args: { duck: null, steps: [], assets: [{ sfxId: 'sfx.thud', asset: made('sfx.thud', 1), peakDbfs: -3 }], track: { create: true, name: 'FX' }, ...args } }], { idSeed: 's_', actor: 'user:local', allowInternal: true });
    const first = call(doc, { placements: [pl('k1', 0)] });
    const run = first.results[0]!.output as { runId: string; trackId: string };
    const provoke: Record<string, () => unknown> = {
      notBuiltin: () => call(doc, { assets: [{ sfxId: 'sfx.thud', asset: made('sfx.boom', 2), peakDbfs: -3 }], placements: [pl('k1', 0)] }),
      assetMissing: () => call(doc, { placements: [pl('k1', 0, { sfxId: 'sfx.pop' })] }),
      tooLoud: () => call(doc, { assets: [{ sfxId: 'sfx.thud', asset: made('sfx.thud', 1), peakDbfs: -1 }], placements: [pl('k1', 0, { gain: soundGainCap(-1) + 0.001 })] }),
      duplicateKey: () => call(doc, { placements: [pl('k1', 0), pl('k1', 60)] }),
      served: () => call(first.doc, { runId: run.runId, track: { trackId: run.trackId }, placements: [pl('k1', 60)] }),
      trackNotOurs: () => call(first.doc, { runId: run.runId, track: { trackId: ownTrack }, placements: [pl('k2', 60)] }),
      runNotOurs: () => call(first.doc, { runId: 'run_x', track: { trackId: run.trackId }, placements: [pl('k2', 60)] }),
      anchorMissing: () => call(doc, { placements: [pl('k1', 0, { anchorClipId: 'clp_gone' })] }),
    };
    expect(Object.keys(provoke).sort()).toEqual(Object.keys(SOUND_DESIGN_REFUSALS).filter((k) => k !== 'notBuilt').sort());
    for (const [key, fn] of Object.entries(provoke)) {
      let err: OpError | null = null;
      try { fn(); } catch (e) { if (e instanceof OpError) err = e; else throw e; }
      expect(err, key).not.toBeNull();
      expect(err!.details.reason, key).toBe(SOUND_DESIGN_REFUSALS[key as keyof typeof SOUND_DESIGN_REFUSALS].reason);
      const i = SOUND_DESIGN_REFUSAL_PATTERNS.findIndex((re) => re.test(err!.message));
      expect(i, `${key}: ${err!.message}`).toBeGreaterThanOrEqual(0);
      const he = translateRefusal('he', err!.message) ?? '';
      expect(HEBREW.test(he), `${err!.message} → ${he}`).toBe(true);
      expect(he).toBe(HE_SOUND_DESIGN[i]![1](HE_SOUND_DESIGN[i]![0].exec(err!.message)!));
    }
  });
});

describe('sounddesign strings', () => {
  it('he and en have the same keys, all in the dictionaries; counts have one/other forms; nothing says fitting or good about a suggestion', () => {
    expect(Object.keys(SOUND_DESIGN_EN).sort()).toEqual(Object.keys(SOUND_DESIGN_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(SOUND_DESIGN_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    for (const [one, many] of [['sounddesign.foundOne', 'sounddesign.foundMany'], ['sounddesign.droppedOne', 'sounddesign.droppedMany']] as const) {
      expect(SOUND_DESIGN_HE[one]).not.toContain('{n}');
      expect(SOUND_DESIGN_HE[many]).toContain('{n}');
    }
    for (const v of Object.values(SOUND_DESIGN_HE)) expect(v).not.toMatch(/מתאים|מושלם/);
    for (const v of Object.values(SOUND_DESIGN_EN)) expect(v).not.toMatch(/\bfits?\b|\bperfect\b/i);
    expect(SOUND_DESIGN_HE['sounddesign.notHeardInFilm']).toBe('ההצעות האלה עוד לא נשמעו בתוך הסרט — הקשיבו במקום לפני הקבלה');
  });
});
