// W1 validation (verify C12, C13; enginesContracts.test.ts todo row "W1 validation"): synthetic FFmpeg fixtures made in a temp folder
// at test time (deleted after). Facts fail, the rest warns with numbers.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineOutput } from '@pulseframe/core';
import { checkOutputs, ENGINE_SILENCE_DBFS, undeclaredFiles } from './validate.ts';

let run: string;
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { stdio: 'ignore' });
const out = (n: string) => path.join(run, 'out', n);
beforeAll(() => {
  run = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-validate-'));
  for (const d of ['in', 'out', 'tmp']) fs.mkdirSync(path.join(run, d));
  const vp9a = ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-metadata:s:v:0', 'alpha_mode=1', '-deadline', 'realtime', '-cpu-used', '8'];
  // fully transparent, colour planes WHITE (C12: must fail as empty, not pass as "not black")
  ff('-f', 'lavfi', '-i', 'color=white@0.0:s=64x48:r=10:d=1,format=yuva420p', ...vp9a, out('clear.webm'));
  // transparent with a drawn square (drawbox does not write the alpha plane: geq does)
  ff('-f', 'lavfi', '-i', "color=black@0.0:s=64x48:r=10:d=1,format=yuva420p,geq=lum=235:cb=128:cr=128:a='if(between(X\\,8\\,23)*between(Y\\,8\\,23)\\,255\\,0)'", ...vp9a, out('drawn.webm'));
  ff('-f', 'lavfi', '-i', 'color=black:s=64x48:r=10:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out('black.mp4'));
  ff('-f', 'lavfi', '-i', 'color=red:s=64x48:r=10:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out('red.mp4'));
  ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', '-c:a', 'pcm_s24le', out('quiet.wav'));
  ff('-f', 'lavfi', '-i', 'sine=f=440:d=1', '-c:a', 'pcm_s24le', out('tone.wav'));
  // a codec the editor does not decode directly: conformed inside the job (C13)
  ff('-f', 'lavfi', '-i', 'testsrc=s=64x48:r=10:d=1', '-c:v', 'mpeg4', out('old.mp4'));
  // a full-frame strobe (black / white every frame at 10 fps)
  ff('-f', 'lavfi', '-i', 'color=white:s=64x48:r=10:d=2', '-vf', "geq=lum='if(mod(N\\,2)\\,255\\,0)':cb=128:cr=128", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out('strobe.mp4'));
  fs.writeFileSync(out('junk.mp4'), 'not a video');
  fs.writeFileSync(out('facts.json'), '{"a":1}');
});
afterAll(() => fs.rmSync(run, { recursive: true, force: true }));

const rate = { num: 10, den: 1 };
/** every fixture sits in one out/ folder, so the others are "files nobody declared": that warning is tested on its own below */
const check = async (outputs: EngineOutput[], inputDurations: Record<string, T.RationalTime> = {}) => { const r = await checkOutputs({ runDir: run, outputs, inputDurations, rate }); return { ...r, all: r.warnings, warnings: r.warnings.filter((w) => w.key !== 'extraFiles') }; };

describe('checkOutputs', () => {
  it('fact: a fully transparent output (max alpha ≤ 2) fails even when its colour planes are white', async () => {
    const r = await check([{ name: 'clear', kind: 'video', ext: 'webm' }]);
    expect(r.failure).toEqual({ key: 'outputEmpty', args: ['clear'] });
  });
  it('a transparent output with something drawn passes: alpha kept (libvpx), frames counted, three stills', async () => {
    const r = await check([{ name: 'drawn', kind: 'video', ext: 'webm', expect: { alpha: true, frames: 10 } }]);
    expect(r.failure).toBeUndefined();
    const o = r.outputs[0]!;
    expect(o.checks).toMatchObject({ decodedFrames: 10, alpha: true, maxAlpha: 255 });
    expect(o.stills).toHaveLength(3);
    for (const s of o.stills) expect(fs.readFileSync(s).subarray(1, 4).toString()).toBe('PNG');
    expect(r.warnings).toEqual([]);
  });
  it('warning, not a fact: an opaque all-black plate, with its brightest pixel', async () => {
    const r = await check([{ name: 'black', kind: 'video', ext: 'mp4' }]);
    expect(r.failure).toBeUndefined();
    expect(r.warnings).toEqual([{ key: 'black', args: ['black', 0] }]);
  });
  it('warning, not a fact: digital silence, with its peak', async () => {
    const r = await check([{ name: 'quiet', kind: 'audio', ext: 'wav' }, { name: 'tone', kind: 'audio', ext: 'wav' }]);
    expect(r.failure).toBeUndefined();
    expect(r.warnings).toEqual([{ key: 'silent', args: ['quiet', '-inf'] }]);
    expect(Number(r.outputs[1]!.checks.peakDb)).toBeGreaterThan(ENGINE_SILENCE_DBFS);
  });
  it('facts: missing, unreadable, the wrong kind, the wrong frame count, transparency other than declared', async () => {
    expect((await check([{ name: 'nothing', kind: 'video', ext: 'mp4' }])).failure).toEqual({ key: 'outputMissing', args: ['nothing'] });
    expect((await check([{ name: 'junk', kind: 'video', ext: 'mp4' }])).failure?.key).toBe('outputInvalid');
    expect((await check([{ name: 'tone', kind: 'video', ext: 'wav' }])).failure).toMatchObject({ key: 'outputInvalid', detail: 'declared video, the file is audio' });
    expect((await check([{ name: 'red', kind: 'video', ext: 'mp4', expect: { frames: 12 } }])).failure).toEqual({ key: 'frameCount', args: ['red', 10, 12] });
    expect((await check([{ name: 'red', kind: 'video', ext: 'mp4', expect: { alpha: true } }])).failure).toEqual({ key: 'alphaMismatch', args: ['red', true] });
  });
  it('sameLengthAs: within one frame of the input passes, more fails', async () => {
    expect((await check([{ name: 'red', kind: 'video', ext: 'mp4', expect: { sameLengthAs: 'src' } }], { src: T.frameTime(11, rate) })).failure).toBeUndefined();
    expect((await check([{ name: 'red', kind: 'video', ext: 'mp4', expect: { sameLengthAs: 'src' } }], { src: T.frameTime(13, rate) })).failure).toEqual({ key: 'sameLength', args: ['red', 'src'] });
  });
  it('an output in a codec the editor does not decode is conformed inside the job (warning engine_conformed, the original kept)', async () => {
    const r = await check([{ name: 'old', kind: 'video', ext: 'mp4' }]);
    expect(r.failure).toBeUndefined();
    const o = r.outputs[0]!;
    expect(o.file).not.toBe(out('old.mp4'));
    expect(o.meta?.video?.codec).toBe('h264');
    expect(o.conform?.originalFile).toBe(out('old.mp4'));
    expect(o.conform?.record('sha256:' + '0'.repeat(64), 1).reasons).toContain('codec');
    expect(r.warnings).toContainEqual({ key: 'conformed', args: ['old'] });
  });
  it('warning: a full-frame strobe flashes above 3 a second (the export flash analyser), with its rate', async () => {
    const r = await check([{ name: 'strobe', kind: 'video', ext: 'mp4' }]);
    expect(r.failure).toBeUndefined();
    const w = r.warnings.find((x) => x.key === 'flash');
    expect(w?.args[0]).toBe('strobe');
    expect(Number(w?.args[1])).toBeGreaterThan(3);
  });
  it('json outputs parse and are kept; files nobody declared are a warning with their names', async () => {
    const r = await check([{ name: 'facts', kind: 'json', ext: 'json' }]);
    expect(r.failure).toBeUndefined();
    expect(r.outputs[0]).toMatchObject({ name: 'facts', mime: 'application/json' });
    expect(r.all.at(-1)!.key).toBe('extraFiles');
    expect(undeclaredFiles(run, [{ name: 'facts', ext: 'json' }])).toContain('out/red.mp4');
    expect(undeclaredFiles(run, [{ name: 'facts', ext: 'json' }])).not.toContain('out/facts.json');
  });
});
