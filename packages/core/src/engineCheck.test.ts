// engineCheck bodies (wave 8 engines W1): substituteArgs, engineGraphArgv (the -i order and [name] pads, C9), scanScript (warnings only,
// C15), readExactSeconds (decimal seconds read exactly, C11). Pure: nothing runs, nothing touches the disk.
import { describe, expect, it } from 'vitest';
import { engineGraphArgv, readExactSeconds, scanScript, substituteArgs, type EngineSubstituteContext } from './engineCheck.ts';

const ctx: EngineSubstituteContext = {
  inputs: { clip: { file: 'in/clip.mp4' }, subs: { file: 'in/subs.ass' } },
  outputs: { out: { file: 'out/out.webm' } },
  script: 'script.txt',
  sequence: { width: 1920, height: 1080, fps: { num: 30000, den: 1001 }, frames: 300 },
};

describe('substituteArgs', () => {
  it('substitutes every known placeholder inside each item, in one pass, never quoting', () => {
    const r = substituteArgs(['-i', '{in:clip}', '-vf', "ass={in:subs}:fontsdir={fonts},scale={w}:{h},fps={fps}", '-frames:v', '{frames}', '{out:out}', '{script}'], ctx);
    expect(r).toEqual({ argv: ['-i', 'in/clip.mp4', '-vf', 'ass=in/subs.ass:fontsdir=fonts,scale=1920:1080,fps=30000/1001', '-frames:v', '300', 'out/out.webm', 'script.txt'] });
  });
  it('a placeholder naming nothing is a problem with its item index; other braces stay as they are', () => {
    expect(substituteArgs(['{in:nope}', 'x', '{out:missing}'], ctx)).toEqual({ problems: [{ placeholder: '{in:nope}', item: 0 }, { placeholder: '{out:missing}', item: 2 }] });
    expect(substituteArgs(['{script}'], { ...ctx, script: undefined })).toEqual({ problems: [{ placeholder: '{script}', item: 0 }] });
    expect(substituteArgs(['{{w}}', '{x}', '{in:Bad}', 'drawtext=text={hello}'], ctx)).toEqual({ argv: ['{1920}', '{x}', '{in:Bad}', 'drawtext=text={hello}'] });
  });
  it('a substituted value is not substituted again (one pass)', () => {
    expect(substituteArgs(['{in:clip}'], { ...ctx, inputs: { clip: { file: '{w}' } } })).toEqual({ argv: ['{w}'] });
  });
});

describe('engineGraphArgv (C9 written down)', () => {
  const req = {
    inputs: { song: { assetId: 'a1' }, subs: { text: '[Script Info]', ext: 'ass' }, face: { font: 'Heebo' }, picture: { assetId: 'a2' } },
    outputs: [
      { name: 'wave', kind: 'video' as const, ext: 'webm', expect: { alpha: true } },
      { name: 'plate', kind: 'video' as const, ext: 'mp4' },
      { name: 'sound', kind: 'audio' as const, ext: 'wav' },
      { name: 'still', kind: 'image' as const, ext: 'png' },
      { name: 'facts', kind: 'json' as const, ext: 'json' },
    ],
  };
  it('media inputs become -i in the order of inputs (text and font skipped); each output pad is mapped by its name', () => {
    const { argv, graphInputs } = engineGraphArgv(req, { ffmpegMajor: 6, inputExt: { song: 'wav', picture: 'png' } });
    expect(graphInputs).toEqual(['song', 'picture']);
    expect(argv.slice(0, 12)).toEqual(['-hide_banner', '-nostdin', '-progress', 'progress.txt', '-i', 'in/song.wav', '-i', 'in/picture.png', '-filter_complex_script', 'script.txt', '-map', '[wave]']);
    const at = (name: string) => argv.indexOf(`[${name}]`);
    expect(argv.slice(at('wave'), argv.indexOf('out/wave.webm') + 1)).toEqual(['[wave]', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-crf', '20', '-b:v', '0', '-metadata:s:v:0', 'alpha_mode=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', 'out/wave.webm']);
    expect(argv.slice(at('plate'), argv.indexOf('out/plate.mp4') + 1)).toContain('libx264');
    expect(argv.slice(at('sound'), argv.indexOf('out/sound.wav') + 1)).toEqual(['[sound]', '-c:a', 'pcm_s24le', 'out/sound.wav']);
    expect(argv.slice(at('still'), argv.indexOf('out/still.png') + 1)).toEqual(['[still]', '-frames:v', '1', '-c:v', 'png', 'out/still.png']);
    expect(argv).not.toContain('[facts]');
  });
  it('alphaOutputs marks a transparent output; major 7 uses the -/filter_complex file form', () => {
    const { argv } = engineGraphArgv({ outputs: [{ name: 'o', kind: 'video', ext: 'webm' }] }, { ffmpegMajor: 7, inputExt: {}, alphaOutputs: ['o'] });
    expect(argv).toContain('-/filter_complex');
    expect(argv).not.toContain('-filter_complex_script');
    expect(argv).toContain('yuva420p');
  });
});

describe('scanScript (a text check, never a gate)', () => {
  const whats = (t: string, mode: 'argv' | 'graph' | 'script' = 'argv') => scanScript(t, mode).map((f) => `${f.kind}:${f.what}@${f.at}`);
  it('flags .., C:/, C:\\, /home, UNC, file:, and the data folder names as path findings with offsets', () => {
    expect(whats('-i ../../../blobs/abc')).toEqual(['path:..@3', 'path:..@6', 'path:..@9', 'path:blobs@12']);
    expect(whats('-i C:/x.mp4 D:\\y.mp4')).toEqual(['path:C:/@3', 'path:D:\\@12']);
    expect(whats('/home/me /Users/me \\\\server\\share file:///etc pulseframe.sqlite tokens.json')).toEqual([
      'path:/home@0', 'path:/Users@9', 'path:\\\\@19', 'path:file:@34', 'path:pulseframe.sqlite@46', 'path:tokens.json@64',
    ]);
  });
  it('does not flag relative paths, https:// as a drive, or a file name with dots', () => {
    expect(whats('-i in/a.mp4 out/b..c.webm ./x')).toEqual([]);
    expect(whats('https://example.com')).toEqual(['scan:https:@0']);
  });
  it('flags FFmpeg sources that read outside the run folder; Python calls only in script mode', () => {
    expect(whats('movie=x.mp4[m];amovie=y;frei0r;ladspa;lv2;drawtext=textfile=t.txt', 'graph').map((s) => s.split('@')[0])).toEqual(['scan:movie', 'scan:amovie', 'scan:frei0r', 'scan:ladspa', 'scan:lv2', 'scan:textfile=']);
    expect(whats('import subprocess; os.system("x"); shutil.rmtree("y"); urllib; requests', 'script').map((s) => s.split('@')[0])).toEqual(['scan:subprocess', 'scan:os.system', 'scan:shutil.rmtree', 'scan:urllib', 'scan:requests']);
    expect(whats('subprocess', 'argv')).toEqual([]);
    expect(whats('movie', 'script')).toEqual([]);
  });
});

describe('readExactSeconds (C11)', () => {
  it('reads 12.48 from its literal source text exactly, not as the float', () => {
    // JSON.parse with a reviver hands the literal text over (Node >= 22.12): the float would be 12.480000000000001 after arithmetic
    let source = '';
    JSON.parse('{"t": 12.48}', function (this: unknown, k: string, v: unknown, c?: { source?: string }) { if (k === 't') source = c?.source ?? ''; return v; } as never);
    expect(source).toBe('12.48');
    expect(readExactSeconds(source, { num: 25, den: 1 })).toEqual({ frame: 312, shiftSeconds: '0' });
    expect(readExactSeconds(source, { num: 100, den: 1 })).toEqual({ frame: 1248, shiftSeconds: '0' });
  });
  it('snaps to the nearest frame and reports the shift; ties go to the earlier frame', () => {
    // 12.48 s × 30000/1001 = 374.0259… → frame 374 (12.479133 s): shift 0.000867
    expect(readExactSeconds('12.48', { num: 30000, den: 1001 })).toEqual({ frame: 374, shiftSeconds: '0.000867' });
    // 0.02 s at 25 fps = frame 0.5: the tie goes to frame 0
    expect(readExactSeconds('0.02', { num: 25, den: 1 })).toEqual({ frame: 0, shiftSeconds: '0.02' });
    expect(readExactSeconds('0.020000001', { num: 25, den: 1 })).toEqual({ frame: 1, shiftSeconds: '0.02' });
    expect(readExactSeconds('1.248e1', { num: 25, den: 1 })).toEqual({ frame: 312, shiftSeconds: '0' });
    expect(readExactSeconds('-0.04', { num: 25, den: 1 })).toEqual({ frame: -1, shiftSeconds: '0' });
  });
  it('only a value that is not a number is a fact', () => {
    for (const bad of ['"12.48"', 'abc', '', '1.', '.5', '01', 'NaN', 'Infinity', '1e99999']) expect(readExactSeconds(bad, { num: 25, den: 1 })).toEqual({ problem: 'not_a_number' });
  });
});
