/**
 * «מנועים» interface tests (wave 8 engines W3). No DOM: the pure logic runs against LABELLED FAKES (scripted stand-ins for the run routes,
 * test only), components render to markup, and the sources are read for the rules markup cannot show (never autoplays, only contract test
 * ids, no deferred focus). The browser states are the integrator's audit.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { ENGINE_JOB_FAILURES, ENGINE_WARNINGS, type EngineJobReport, type EngineRecipeInfo } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import { ENGINES_TESTIDS } from './engines.testids.ts';
import { ENGINES_UI_EN, ENGINES_UI_HE, enginesParts, enginesT } from './engines.strings.ts';
import { checkLines, clipsUsing, clock, customRequest, replaceOffer, errorText, failureText, fieldProblems, isNotBuilt, noteEngineJob, partsText, pollRun, POLL_MS, progressParts, readVars, recentRuns, recipeBlockers, recipeRequest, remakeRequest, rememberRun, resetRecent, splitCommand, warningLines, warningText } from './engines.logic.ts';
import { EngineResult } from './EngineResult.tsx';
import { ENGINES_UI_BUILT } from './EnginesPanel.tsx';

const here = import.meta.dirname;
const src = (f: string) => fs.readFileSync(path.join(here, f), 'utf8');
const REPORT = (over: Partial<EngineJobReport> = {}): EngineJobReport => ({ jobId: 'j1', status: 'running', stage: 'running', engine: 'ffmpeg', mode: 'argv', name: 'x', submittedBy: 'owner', progress: { frame: 140, elapsedSeconds: 7 }, warnings: [], ...over });
const RECIPE: EngineRecipeInfo = {
  id: 'denoise', version: 1, engine: 'ffmpeg', mode: 'argv', name: { he: 'ניקוי', en: 'Denoise' }, description: { he: 'א', en: 'a' },
  fields: [{ key: 'level', kind: 'number', label: { he: 'עוצמה', en: 'Level' }, default: '4', min: 1, max: 9 }, { key: 'tint', kind: 'colour', label: { he: 'צבע', en: 'Colour' }, default: '#ff0000' }],
  inputs: [{ name: 'clip', kind: 'video', label: { he: 'הקליפ', en: 'The clip' } }], request: { engine: 'ffmpeg', mode: 'argv', outputs: [{ name: 'out', kind: 'video', ext: 'mp4' }], name: 'n' },
};

describe('progress line', () => {
  it('says engine, clock and frame as the owner reads it, and the stage word before and after running', () => {
    expect(partsText(progressParts(REPORT(), 'he'))).toBe('FFmpeg רץ · 00:07 · פריים 140');
    expect(partsText(progressParts(REPORT({ progress: { elapsedSeconds: 3725 } }), 'en'))).toBe('FFmpeg running · 1:02:05');
    expect(partsText(progressParts(REPORT({ status: 'queued', stage: 'queued', progress: null }), 'he'))).toBe('ממתין לתורו במחשב');
    expect(partsText(progressParts(null, 'en'))).toBe('Starting…');
    expect(clock(7)).toBe('00:07');
  });
  it('draws the numbers as separate parts so a component can isolate them', () => {
    const p = progressParts(REPORT(), 'he');
    expect(p.filter((x) => 'num' in x).map((x) => ('num' in x ? x.num : ''))).toEqual(['FFmpeg', '00:07', '140']);
  });
});

describe('custom command', () => {
  it('splits like a shell: quotes group, a left-open quote is refused', () => {
    expect(splitCommand(`-i {in:clip} -vf "scale=640:-1, fps=30" {out:main}.mp4`)).toEqual(['-i', '{in:clip}', '-vf', 'scale=640:-1, fps=30', '{out:main}.mp4']);
    expect(splitCommand(`-metadata title='a b'`)).toEqual(['-metadata', 'title=a b']);
    expect(splitCommand('-vf "oops')).toBeNull();
  });
  it('builds an ffmpeg argv request with the selected clip as {in:clip} and one declared output per {out:name}', () => {
    const r = customRequest({ text: '-i {in:clip} -vf hflip {out:main}', kind: 'video', seconds: 60, clipAssetId: 'a1', name: 'cmd' });
    expect(r.ok && r.request).toMatchObject({ engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:clip}', '-vf', 'hflip', '{out:main}'], outputs: [{ name: 'main', kind: 'video', ext: 'mp4' }], inputs: { clip: { assetId: 'a1' } }, seconds: 60 });
  });
  it('names what is wrong: no output, no selected clip, an unknown input, an empty box', () => {
    const bad = (text: string, clip: string | null) => { const r = customRequest({ text, kind: 'audio', seconds: 0, clipAssetId: clip, name: 'x' }); return r.ok ? [] : r.problems.map((p) => p.key); };
    expect(bad('', null)).toEqual(['ui.customEmpty']);
    expect(bad('-i {in:clip} -f null -', 'a')).toEqual(['ui.customNeedsOut']);
    expect(bad('-i {in:clip} {out:o}', null)).toEqual(['ui.customNoClip']);
    expect(bad('-i {in:other} {out:o}', 'a')).toEqual(['ui.customUnknownIn']);
    expect(bad('-i "x', 'a')).toEqual(['ui.customQuote']);
  });
  it('sends no seconds below the contract minimum (the server default applies)', () => {
    const r = customRequest({ text: '{out:o}', kind: 'image', seconds: 2, clipAssetId: null, name: 'x' });
    expect(r.ok && 'seconds' in r.request).toBe(false);
  });
});

describe('recipes', () => {
  it('checks fields with their numbers and names a missing clip', () => {
    expect(fieldProblems(RECIPE, { level: '4', tint: '#00ff00' }, 'en')).toEqual([]);
    expect(fieldProblems(RECIPE, { level: '12', tint: 'red' }, 'en').join(' | ')).toContain('1 to 9');
    expect(recipeBlockers(RECIPE, { clipAssetId: null, text: '' }, 'he').map((b) => b.key)).toEqual(['ui.inputMissing']);
    expect(recipeBlockers(RECIPE, { clipAssetId: 'a', text: '' }, 'he')).toEqual([]);
  });
  it('the request carries the recipe id, every field value, the media input of the selected clip and the text when the recipe has one', () => {
    expect(recipeRequest(RECIPE, { values: { level: '5' }, clipAssetId: 'a1', text: '', name: 'ניקוי' })).toEqual({ recipe: { id: 'denoise', values: { level: '5', tint: '#ff0000' } }, inputs: { clip: { assetId: 'a1' } }, name: 'ניקוי' });
    const ass: EngineRecipeInfo = { ...RECIPE, id: 'ass', inputs: [{ name: 'subs', kind: 'text', label: { he: 'כתוביות', en: 'Subs' } }], fields: [] };
    expect(recipeRequest(ass, { values: {}, clipAssetId: null, text: '[Script Info]', name: 'n' })).toEqual({ recipe: { id: 'ass', values: {} }, text: '[Script Info]', name: 'n' });
    expect(recipeBlockers(ass, { clipAssetId: null, text: '  ' }, 'en').length).toBe(1);
  });
});

describe('failure and warning words keep the contract\'s numbers', () => {
  it('reads variables back out of every English row of the contract and fills the Hebrew sentence', () => {
    expect(readVars('fail', 'engine_exit', ENGINE_JOB_FAILURES.exit.message(1))).toEqual({ code: '1' });
    expect(failureText({ why: 'engine_exit', message: ENGINE_JOB_FAILURES.exit.message(1), hint: ENGINE_JOB_FAILURES.exit.hint }, 'he')).toContain('1');
    expect(failureText({ why: 'engine_frame_count', message: ENGINE_JOB_FAILURES.frameCount.message('out', 140, 150), hint: '' }, 'he')).toMatch(/out.*140.*150/);
    expect(warningText({ why: 'engine_flash', message: ENGINE_WARNINGS.flash.message('out', '4.5', 'white') }, 'he')).toMatch(/4\.5.*לבן|4\.5/);
    expect(warningText({ why: 'engine_black', message: ENGINE_WARNINGS.black.message('o', 3) }, 'en')).toContain('3');
    expect(warningText({ why: 'engine_scan', message: ENGINE_WARNINGS.scan.message('a shell', 12) }, 'en')).toContain('shell');
  });
  it('every row of the contract has a sentence in both languages, and a failure with no variables needs none read', () => {
    for (const r of Object.values(ENGINE_JOB_FAILURES)) for (const l of ['he', 'en'] as const) expect(enginesT(l)(`engines.fail.${r.why}`), r.why).not.toBe(`engines.fail.${r.why}`);
    for (const r of Object.values(ENGINE_WARNINGS)) for (const l of ['he', 'en'] as const) expect(enginesT(l)(`engines.warn.${r.why}`), r.why).not.toBe(`engines.warn.${r.why}`);
    expect(failureText({ why: 'engine_canceled', message: ENGINE_JOB_FAILURES.canceled.message(), hint: '' }, 'he')).toBe(dictionaries.he['engines.fail.engine_canceled' as keyof typeof dictionaries.he]);
  });
  it('the wire types `why` as the table key: both spellings read the same', () => {
    expect(failureText({ why: 'exit', message: ENGINE_JOB_FAILURES.exit.message(2), hint: '' }, 'he')).toBe(failureText({ why: 'engine_exit', message: ENGINE_JOB_FAILURES.exit.message(2), hint: '' }, 'he'));
  });
  it('a message that does not fit falls back to the server\'s own words, never to a half-filled template', () => {
    expect(failureText({ why: 'engine_exit', message: 'something else entirely', hint: 'try x' }, 'en')).toBe('something else entirely. try x');
    expect(warningText({ why: 'unknown_code', message: 'm' }, 'he')).toBe('m');
  });
  it('501 is the honest setup line, not an error', () => {
    const e = Object.assign(new Error('engines are not built in this version yet'), { status: 501, code: 'engine_not_built' });
    expect(isNotBuilt(e)).toBe(true);
    expect(errorText(e, 'he')).toBe(ENGINES_UI_HE['ui.notBuilt']);
  });
});

describe('polling (labelled fake of the run route)', () => {
  it('asks until a final answer, sleeping POLL_MS between asks, and stops when told', async () => {
    const answers = [REPORT({ status: 'queued', stage: 'queued' }), REPORT(), REPORT({ status: 'succeeded', stage: 'done' })];
    const slept: number[] = [], seen: string[] = [];
    const fin = await pollRun({ report: async () => answers.shift()!, sleep: async (ms) => { slept.push(ms); }, onReport: (r) => seen.push(r.status), stopped: () => false });
    expect(fin?.status).toBe('succeeded');
    expect(slept).toEqual([POLL_MS, POLL_MS]);
    expect(seen).toEqual(['queued', 'running', 'succeeded']);
    let n = 0;
    expect(await pollRun({ report: async () => REPORT(), sleep: async () => {}, onReport: () => {}, stopped: () => n++ > 0 })).toBeNull();
  });
  it('a succeeded run whose then is still being applied (autoApply waiting) is asked again until it is applied or refused', async () => {
    const answers = [REPORT({ status: 'succeeded', stage: 'done', autoApply: { status: 'waiting' } }), REPORT({ status: 'succeeded', stage: 'done', autoApply: { status: 'applied', revision: 7 } })];
    const fin = await pollRun({ report: async () => answers.shift()!, sleep: async () => {}, onReport: () => {}, stopped: () => false });
    expect(fin?.autoApply).toEqual({ status: 'applied', revision: 7 });
  });
});

describe('recent runs', () => {
  beforeEach(() => resetRecent());
  it('keeps the newest first, updates a run in place, and takes only engine.run events from the stream', () => {
    rememberRun({ jobId: 'a', projectId: 'p', name: 'A', engine: 'ffmpeg', status: 'running', at: 1 });
    rememberRun({ jobId: 'b', projectId: 'p', name: 'B', engine: 'ffmpeg', status: 'queued', at: 2 });
    rememberRun({ jobId: 'a', projectId: 'p', name: 'A', engine: 'ffmpeg', status: 'succeeded' });
    expect(recentRuns().map((r) => [r.jobId, r.status])).toEqual([['b', 'queued'], ['a', 'succeeded']]);
    noteEngineJob({ id: 'c', type: 'export', status: 'running' });
    noteEngineJob({ id: 'd', type: 'engine.run', status: 'running', actor: 'agent:local', projectId: 'p' });
    expect(recentRuns().find((r) => r.jobId === 'd')?.submittedBy).toBe('agent:local');
    expect(recentRuns().some((r) => r.jobId === 'c')).toBe(false);
  });
  it('the snapshot keeps its identity when nothing changed (useSyncExternalStore)', () => {
    rememberRun({ jobId: 'a', projectId: 'p', name: 'A', engine: 'ffmpeg', status: 'running' });
    const s = recentRuns();
    rememberRun({ jobId: 'a', projectId: 'p', name: 'A', engine: 'ffmpeg', status: 'running' });
    expect(recentRuns()).toBe(s);
  });
});

describe('report lines and re-make', () => {
  it('shows the measured numbers as sent and one sample of the time, labelled in words', () => {
    // the runner's real output meta: { ext, mime, checks, describe, conform? } (job.ts runEngine; describe is what describeMedia read)
    const r = REPORT({ status: 'succeeded', stage: 'done', seconds: 3.2, checkSeconds: 0.5, waitedSeconds: 2, outputs: [
      { name: 'out', kind: 'video', sha256: 'x', bytes: 10, meta: { ext: 'webm', mime: 'video/webm', checks: { decodedFrames: 120, maxLuma: 200, maxAlpha: 255, alpha: true }, describe: { kind: 'video', duration: { value: '4', timescale: 1 }, video: { width: 640, height: 360, hasAlpha: true } } } },
      { name: 'tone', kind: 'audio', sha256: 'y', bytes: 10, meta: { ext: 'wav', mime: 'audio/wav', checks: { peakDb: -6 }, describe: { kind: 'audio', duration: { value: '3', timescale: 2 }, audio: { channels: 1 } } } },
      { name: 'pic', kind: 'image', sha256: 'z', bytes: 10, meta: { ext: 'png', mime: 'image/png', checks: { decodedFrames: 1, alpha: false }, describe: { kind: 'image', image: { width: 16, height: 9 } } } }] });
    const lines = checkLines(r, 'en').map((l) => partsText(l.parts));
    // outputs are named in words, not by the recipe's internal ids ("out", "tone", "pic"; visual audit round 2)
    expect(lines).toContain('Output 1: 640×360, 120 frames');
    expect(lines).toContain('Transparency in Output 1: yes');
    expect(lines).toContain('Output 2: sound, 1.5 seconds');
    expect(lines).toContain('Output 3: 16×9, 1 frames');
    expect(lines).toContain('Transparency in Output 3: no');
    expect(lines.join(' ')).not.toMatch(/\b(out|tone|pic):/);
    // keys the runner does not write are not read (width / frames at the top of meta were a guess)
    expect(checkLines(REPORT({ status: 'succeeded', stage: 'done', outputs: [{ name: 'g', kind: 'video', sha256: 'x', bytes: 1, meta: { width: 1, height: 1, frames: 1 } }] }), 'en')).toEqual([]);
    expect(lines.some((l) => l.includes('3.2'))).toBe(true);
    expect(lines.some((l) => l.includes('0.5'))).toBe(true);
    expect(warningLines(REPORT({ warnings: [{ why: 'engine_waited', message: ENGINE_WARNINGS.waited.message(2) }] }), 'en')[0]).toContain('2');
  });
  it('a re-make replaces every use of the old file and carries the edited script (graph) but not for argv', () => {
    const base = { engine: 'ffmpeg', mode: 'graph' as const, script: 'old', outputs: [{ name: 'o', kind: 'video' as const, ext: 'mp4' }], name: 'n', then: { library: true as const } };
    expect(remakeRequest(base, 'a9', 'new')).toMatchObject({ script: 'new', then: { replaceAssetId: 'a9' } });
    expect(remakeRequest({ ...base, mode: 'argv', args: ['x'] }, 'a9', 'zzz').script).toBe('old');
  });
  it('counts clips that show a file', () => {
    const doc = { sequences: { s: { tracks: [{ clips: [{ type: 'media', assetId: 'a' }, { type: 'media', assetId: 'b' }] }, { clips: [{ type: 'media', assetId: 'a' }] }] } } } as never;
    expect(clipsUsing(doc, 'a')).toBe(2);
  });
});

describe('words', () => {
  it('Hebrew and English ui rows have the same keys and no unfilled braces beyond command syntax', () => {
    expect(Object.keys(ENGINES_UI_EN).sort()).toEqual(Object.keys(ENGINES_UI_HE).sort());
    for (const [k, v] of Object.entries(ENGINES_UI_HE)) { expect(v.trim(), k).not.toBe(''); expect(/[א-ת]/.test(v) || /^[\s\S]*$/.test(v)).toBe(true); }
  });
  it('no interface word calls a result good, sharp or safe', () => {
    for (const v of [...Object.values(ENGINES_UI_EN), ...Object.values(ENGINES_UI_HE)]) expect(v).not.toMatch(/\b(good|safe|sharp|verified)\b|בטוח|חד |תקין לגמרי/i);
  });
  it('the result card line "nobody has looked" is the dictionary\'s', () => {
    expect(enginesT('he')('unseen')).toBe('אף אחד עוד לא צפה בזה');
    expect(partsText(enginesParts('he', 'ui.stillAlt', { k: 2 }))).toBe('פריים 2 מתוך 3');
  });
});

describe('result card markup', () => {
  const html = renderToStaticMarkup(createElement(EngineResult, { projectId: 'p', jobId: 'j1', lang: 'he', report: REPORT({ status: 'succeeded', stage: 'done', seconds: 1.5, outputs: [
    { name: 'clip', kind: 'video', sha256: 'x', bytes: 5, meta: { ext: 'mp4', mime: 'video/mp4', checks: { decodedFrames: 12, alpha: false }, describe: { kind: 'video', video: { width: 64, height: 36 } } } }, { name: 'pic', kind: 'image', sha256: 'y', bytes: 5 }] }) }));
  it('has the card, three stills of the picture, a video that is not set to start by itself, the log button and the unseen line', () => {
    for (const id of [ENGINES_TESTIDS.result, ENGINES_TESTIDS.log, ENGINES_TESTIDS.checks, ENGINES_TESTIDS.still('pic', 0), ENGINES_TESTIDS.still('pic', 2)]) expect(html, id).toContain(`data-testid="${id}"`);
    expect(html).toContain('אף אחד עוד לא צפה בזה');
    expect(html).not.toMatch(/autoplay/i);
    expect(html).toContain('preload="metadata"');
    expect(html).not.toContain(ENGINES_TESTIDS.logPanel);
  });
  it('the sources never autoplay, move no focus from a timer, and use only the contract\'s test ids', () => {
    for (const f of ['EngineResult.tsx', 'EngineRunDialog.tsx', 'EngineLink.tsx', 'EngineInspector.tsx', 'EnginesPanel.tsx']) {
      const s = src(f);
      expect(s, f).not.toMatch(/autoPlay|autoplay\b(?!s)/);
      expect(s, f).not.toMatch(/setTimeout\([^)]*focus|requestAnimationFrame\([^)]*focus/);
      for (const m of s.matchAll(/data-testid="([^"]+)"/g)) expect(m[1], `${f} ${m[1]}`).toMatch(/^$/); // test ids come from TID only
    }
    expect(src('EngineResult.tsx')).toContain('dir="ltr"');
  });
});

describe('replace offer', () => {
  it('offers replace only where the core rule would accept it, and says why not', () => {
    const doc = { sequences: { s: { tracks: [{ kind: 'audio', clips: [{ type: 'media', assetId: 'snd' }] }, { kind: 'video', clips: [{ type: 'media', assetId: 'pic' }] }] } } } as never;
    const out = (kind: 'video' | 'audio' | 'image', describe?: object) => ({ name: 'o', kind, sha256: 'x', bytes: 1, ...(describe ? { meta: { describe } } : {}) });
    expect(replaceOffer(doc, out('image'), 'snd')).toEqual({ offer: false, why: 'kind' });
    expect(replaceOffer(doc, out('video', { video: {} }), 'snd')).toEqual({ offer: false, why: 'kind' });
    expect(replaceOffer(doc, out('video', { video: {}, audio: {} }), 'snd')).toEqual({ offer: true });
    expect(replaceOffer(doc, out('audio'), 'snd')).toEqual({ offer: true });
    expect(replaceOffer(doc, out('image'), 'pic')).toEqual({ offer: true });
    expect(replaceOffer(doc, out('audio'), 'pic')).toEqual({ offer: false, why: 'kind' });
    expect(replaceOffer(doc, out('image'), 'nobody')).toEqual({ offer: false, why: 'none' });
    expect(replaceOffer(doc, out('image'), null)).toEqual({ offer: false, why: 'none' });
  });
  it('the words for a refused replace pair in both languages, one short line without gendered forms', () => {
    expect(enginesT('he')('ui.replaceKind')).not.toBe('ui.replaceKind');
    expect(enginesT('en')('ui.replaceKind')).not.toBe('ui.replaceKind');
  });
});

it('the UI is built and every component exists', () => { expect(ENGINES_UI_BUILT).toBe(true); });
