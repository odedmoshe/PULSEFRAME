/**
 * pathScrub.ts (whole-system audit 2026-12-02, round 2): this machine's folders leave tool text before it is shown, at every kind
 * of place that shows it: an API error (REST and MCP use ApiError.toJSON), a job row (REST, MCP and the event stream read it), a
 * derivative row; plus a static guard that these sinks keep the scrubber and that no route builds an error answer by hand from
 * tool text.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { scrubDeep, scrubPaths, setScrubRoots, type ScrubRoots } from './pathScrub.ts';
import { ApiError, Store } from './store.ts';
import { Derivatives } from './derive.ts';

const WIN: ScrubRoots = { data: 'D:\\PULSEFRAME-Tools\\app\\.data', library: ['E:\\PULSEFRAME-Library'], tmp: 'C:\\Users\\Noa\\AppData\\Local\\Temp', home: 'C:\\Users\\Noa' };
const POSIX: ScrubRoots = { data: '/home/noa/pf/.data', library: ['/media/noa/lib'], tmp: '/tmp', home: '/home/noa' };

describe('the scrubber', () => {
  it('Windows forms: any letter case, either slash, the \\\\?\\ prefix; the file name is kept', () => {
    expect(scrubPaths("D:\\PULSEFRAME-Tools\\app\\.data\\blobs\\ab12: Invalid data found", WIN)).toBe('<data>\\blobs\\ab12: Invalid data found');
    expect(scrubPaths('d:/pulseframe-tools/APP/.data/tmp/x.wav', WIN)).toBe('<data>/tmp/x.wav');
    expect(scrubPaths('\\\\?\\D:\\PULSEFRAME-Tools\\app\\.data\\out', WIN)).toBe('<data>\\out');
    expect(scrubPaths("Error opening input 'E:\\PULSEFRAME-Library\\סרטים\\טיול.mp4'", WIN)).toBe("Error opening input '<library>\\סרטים\\טיול.mp4'");
    expect(scrubPaths('C:\\Users\\Noa\\AppData\\Local\\Temp\\pf-1 and C:\\Users\\Noa\\Videos', WIN)).toBe('<tmp>\\pf-1 and <home>\\Videos');
  });
  it('POSIX forms are case-sensitive and stop at a name boundary; longest root first', () => {
    expect(scrubPaths('/home/noa/pf/.data/blobs/x: No such file', POSIX)).toBe('<data>/blobs/x: No such file');
    expect(scrubPaths('/home/noa/Documents and /home/noah/x and /Home/noa', POSIX)).toBe('<home>/Documents and /home/noah/x and /Home/noa');
    expect(scrubPaths('/tmpfoo /tmp/a', POSIX)).toBe('/tmpfoo <tmp>/a');
    expect(scrubPaths('nothing here', POSIX)).toBe('nothing here');
    // a data folder inside the system temp folder (every test's): <data>/tmp/…, never <data><tmp>/… (found by synthRoutes.test.ts)
    expect(scrubPaths('Error opening output /tmp/pf-x/tmp/sfx.wav', { data: '/tmp/pf-x', tmp: '/tmp' })).toBe('Error opening output <data>/tmp/sfx.wav');
    expect(scrubPaths('/srv/tmp/a', { tmp: '/tmp' })).toBe('/srv/tmp/a');
  });
  it('deep: every string of an object', () => {
    expect(scrubDeep({ a: ['/tmp/x', 3], b: { c: '/home/noa/y' }, d: null }, POSIX)).toEqual({ a: ['<tmp>/x', 3], b: { c: '<home>/y' }, d: null });
  });
});

describe('the places that show tool text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-scrub-'));
  afterAll(() => { setScrubRoots(() => ({ tmp: os.tmpdir(), home: os.homedir() })); fs.rmSync(dir, { recursive: true, force: true }); });
  const store = new Store(dir);
  afterAll(() => store.close());
  setScrubRoots(() => ({ data: dir, tmp: os.tmpdir(), home: os.homedir() }));
  const blob = path.join(dir, 'blobs', 'a'.repeat(64));

  it('an API error (REST and MCP answer with toJSON): message, details and hint', () => {
    const e = new ApiError(422, 'analysis_failed', `could not read ${blob}`, { tail: `${blob}: Invalid data found when processing input` }, `look at ${dir}`);
    const j = JSON.stringify(e.toJSON());
    expect(j).not.toContain(dir);
    expect(e.toJSON().error.details.tail).toBe(`<data>/blobs/${'a'.repeat(64)}: Invalid data found when processing input`);
  });
  it('a job row (REST, MCP and the event stream read it): error and stage; the event carries the scrubbed row', () => {
    const pid = store.createProject({ name: 'scrub' }).doc.id;
    const job = store.createJob(pid, 'export', 'user:local', {});
    const seen: unknown[] = [];
    store.events.on('job', (j) => seen.push(j));
    store.updateJob(job.id, { status: 'failed', stage: `writing ${dir}/out/x.mp4`, error: { code: 'x', message: `ffmpeg exited 1: ${blob}: Permission denied` } });
    const row = store.getJob(job.id);
    expect(JSON.stringify([row, seen])).not.toContain(dir);
    expect((row.error as any).message).toBe(`ffmpeg exited 1: <data>/blobs/${'a'.repeat(64)}: Permission denied`);
  });
  it('a derivative row', () => {
    const d = new Derivatives(store);
    d.markOutside(`sha256:${'b'.repeat(64)}`, 'envelope' as never, 'failed', `ffmpeg exited 1: ${blob}: moov atom not found`);
    expect(d.get(`sha256:${'b'.repeat(64)}`, 'envelope' as never)!.error).toBe(`ffmpeg exited 1: <data>/blobs/${'a'.repeat(64)}: moov atom not found`);
  });
});

describe('static guard', () => {
  const SRC = path.dirname(fileURLToPath(import.meta.url));
  const read = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');
  it('the sinks keep the scrubber', () => {
    expect(read('store.ts')).toMatch(/toJSON\(\) \{\s*return \{ error: scrubDeep\(/);
    expect(read('store.ts')).toMatch(/updateJob\([^)]*\) \{[\s\S]{0,400}scrubDeep\(patch\.error\)/);
    expect(read('derive.ts')).toMatch(/p\.error \? scrubPaths\(p\.error\)/);
    expect(read('engines/routes.ts')).toMatch(/scrubPaths\(fs\.readFileSync\(f\.path/);
  });
  it('no server module answers an error by hand with tool text (every error answer goes through ApiError.toJSON)', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [path.join(d, e.name)] : []));
    const bad: string[] = [];
    for (const f of walk(SRC)) for (const [i, line] of fs.readFileSync(f, 'utf8').split('\n').entries()) {
      if (/json\(\{ error:/.test(line) && /\$\{|stderr|\.message\b|String\(e/.test(line)) bad.push(`${path.relative(SRC, f)}:${i + 1}`);
    }
    expect(bad).toEqual([]);
  });
});
