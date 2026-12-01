// W1 detect (verify C5; enginesContracts.test.ts todo row "W1 detect"): an absolute path, the version, the sha256 cached by
// path+size+mtime, the states in words; the real FFmpeg of this machine; the stand-in only in test mode.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineDetector, type EngineExec } from './detect.ts';

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-detect-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const cfg = { ytDlpPath: null, enginesTest: false, toolsPython: null };

/** LABELLED STAND-IN for running programs: answers per program, counts calls. */
function fakeExec(answers: Record<string, (args: string[]) => { code: number | null; stdout?: string; stderr?: string }>) {
  const calls: string[] = [];
  const exec: EngineExec = async (file, args) => { calls.push(`${path.basename(file)} ${args.join(' ')}`); const a = answers[path.basename(file)]?.(args) ?? { code: 1 }; return { code: a.code, stdout: a.stdout ?? '', stderr: a.stderr ?? '' }; };
  return { exec, calls };
}

describe('EngineDetector', () => {
  it('not installed: nothing on PATH, and the answer says where it looked', async () => {
    const d = new EngineDetector({ cfg, exec: fakeExec({}).exec, platform: 'linux' });
    const list = await d.list();
    const ff = list.find((e) => e.id === 'ffmpeg')!;
    expect(ff.state).toBe('not_installed');
    expect(ff.looksAt).toContain('PATH');
    expect(list.find((e) => e.id === 'yt-dlp')!.looksAt).toContain('PF_YTDLP_PATH (not set)');
    expect(list.find((e) => e.id === 'manim')!.state).toBe('planned');
    expect(list.some((e) => e.id === 'test.stand-in')).toBe(false);
  });
  it('a configured yt-dlp that prints no version is not working, with the line it printed; one that does is ready with its sha256, cached', async () => {
    const bin = path.join(dir, 'yt-dlp');
    fs.writeFileSync(bin, 'binary v1');
    let answer = { code: 2, stderr: 'ERROR: this build needs Python 3.10\n' } as { code: number; stdout?: string; stderr?: string };
    const f = fakeExec({ 'yt-dlp': () => answer });
    const d = new EngineDetector({ cfg: { ...cfg, ytDlpPath: bin }, exec: f.exec, platform: 'linux' });
    const bad = (await d.get('yt-dlp'))!;
    expect(bad.info).toMatchObject({ state: 'not_working', path: bin, problem: 'ERROR: this build needs Python 3.10', looksAt: `PF_YTDLP_PATH=${bin}` });
    // replaced in place (new size): read again
    fs.writeFileSync(bin, 'binary v2, longer');
    answer = { code: 0, stdout: '2026.11.23\n' };
    const ok = (await d.get('yt-dlp'))!;
    expect(ok.info.state).toBe('ready');
    expect(ok.info.version).toBe('2026.11.23');
    expect(ok.sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(ok.program).toBe(bin);
    const n = f.calls.length;
    await d.get('yt-dlp');
    expect(f.calls.length).toBe(n); // cached by path + size + mtime
  });
  it('finds this machine\'s FFmpeg by its absolute path, with its version, its digest, its own licence lines and the graph script option', async () => {
    const d = new EngineDetector({ cfg });
    const ff = (await d.get('ffmpeg'))!;
    expect(ff.info.state).toBe('ready');
    expect(path.isAbsolute(ff.program!)).toBe(true);
    expect(ff.info.version).toMatch(/^\d+\.\d+/);
    expect(ff.sha256).toMatch(/^sha256:/);
    expect(ff.info.licence.readAt).toMatch(/ffmpeg -L/);
    // this machine's 6.1.1 lists -filter_complex_script in its `-h full` (read 2026-12-01)
    if (/^6\./.test(ff.info.version!)) expect(ff.graphMajor).toBe(6);
  });
  it('the labelled stand-in is registered only in test mode, run by Python with the worker flags', async () => {
    const d = new EngineDetector({ cfg: { ...cfg, enginesTest: true } });
    const s = (await d.get('test.stand-in'))!;
    expect(s.info.title.he).toBe('מנוע בדיקה — לא אמיתי');
    expect(s.info.state).toBe('test_only');
    expect(s.prefixArgs.slice(0, 3)).toEqual(['-I', '-X', 'utf8']);
    expect(s.prefixArgs[3]).toMatch(/packages\/evals\/fixtures\/engines\/standin\.py$/);
    expect(fs.readFileSync(s.prefixArgs[3]!, 'utf8').split('\n')[0]).toBe('# מנוע בדיקה — לא אמיתי');
    expect(s.sha256).toBeNull();
  });
});
