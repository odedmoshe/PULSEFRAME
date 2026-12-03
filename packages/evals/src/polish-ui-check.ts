/**
 * One browser pass over the follow-up round's P1–P3 (whole-system audit 2026-12-02): the built editor in Hebrew at 1536×864, a fresh
 * data folder, the real server on port 0. LABELLED STAND-INS: two job rows written straight into the store (a model download of a
 * capability id that does not exist, ended `interrupted` by the start-up sweep, so «שוב» reaches the retry route and is refused in words
 * without any download or outside host; a generation that failed submission_unknown, which is never started again), two old files in
 * <data>/out and one in <data>/tmp, and a transcript written with set_transcript. Nothing here looks: it reads elements, revisions and files.
 *   pnpm build && tsx packages/evals/src/polish-ui-check.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer } from '@pulseframe/server';
import { sweepUnrecoveredJobs } from '../../../apps/server/src/jobRecovery.ts';
import { INTERRUPTED_STRINGS } from '../../../apps/web/src/editor/interruptedWork.ts';
import { DATA_FOLDER_STRINGS } from '../../../apps/web/src/editor/dataFolder.strings.ts';
import { CUE_NUDGE_STRINGS } from '../../../apps/web/src/editor/cueRetime.ts';

const R = { num: 30, den: 1 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rows: { name: string; ok: boolean; detail?: unknown }[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => { rows.push({ name, ok, detail }); console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail !== undefined ? `  ${JSON.stringify(detail).slice(0, 500)}` : ''}`); };
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
async function tabTo(page: Page, id: string, max = 400) { for (let i = 0; i < max; i++) { if ((await focused(page)) === id) return true; await page.keyboard.press('Tab'); } return false; }

async function main() {
  const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-polish-ui-'));
  const s = await startServer({ port: 0, dataDir: path.join(art, 'data') });
  const browser = await chromium.launch();
  const errors: string[] = [], http: string[] = [];
  try {
    const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]!;
    const owner = { origin: s.url, cookie, connection: 'close' };
    const call = async (method: string, p: string, body?: unknown) => { const r = await fetch(`${s.url}/api/v1${p}`, { method, headers: { ...owner, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null }; };
    const pid = (await call('POST', '/projects', { name: 'בדיקה', width: 640, height: 360, frameRate: R })).body.project.id as string;
    const rev = async () => (await call('GET', `/projects/${pid}`)).body.revision as number;
    // P1 stand-ins
    const dl = s.store.createJob(pid, 'model-download', 'user:local', { capabilityId: 'stand-in.missing', approvedBytes: 10 });
    sweepUnrecoveredJobs(s.store);
    const gen = s.store.createJob(pid, 'generate.run', 'user:local', { standIn: true });
    s.store.updateJob(gen.id, { status: 'failed', error: { code: 'submission_unknown', message: 'stand-in', retryable: true } });
    // P2 stand-ins: two exports 40 days old, one temp leftover two days old
    fs.mkdirSync(s.store.outDir, { recursive: true }); fs.mkdirSync(s.store.tmpDir, { recursive: true });
    const old = (file: string, bytes: number, days: number) => { fs.writeFileSync(file, Buffer.alloc(bytes)); const t = (Date.now() - days * 86400_000) / 1000; fs.utimesSync(file, t, t); };
    old(path.join(s.store.outDir, 'job_a.mp4'), 300_000, 40); old(path.join(s.store.outDir, 'job_b.mp4'), 200_000, 40); old(path.join(s.store.tmpDir, 'leftover.wav'), 100_000, 2);
    // P3: a clip, a transcript and a caption track that follows it
    const imp = await call('POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_text', args: { text: 'x', start: T.frameTime(0, R), duration: T.frameTime(10, R) } }] });
    void imp;

    const ctx = await browser.newContext({ viewport: { width: 1536, height: 864 }, reducedMotion: 'reduce' });
    await ctx.addInitScript('globalThis.__name = (f) => f');
    await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); } catch { /* storage unavailable */ } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    page.on('response', (r) => { if (r.status() >= 400) http.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    await page.goto(`${s.ownerUrl}&project=${pid}`);
    await page.getByTestId('timecode').waitFor({ timeout: 30_000 });

    // P1: the list under «פעילות», in words, «שוב» on the download only, reached by Tab and pressed with Enter
    // the list lives under «פעילות» on the «סקירה» page of the inspector (with proposals and approvals)
    await page.getByTestId('inspector-tab-review').click();
    const list = page.getByTestId('interrupted-work');
    await list.waitFor({ timeout: 10_000 });
    const rowsShown = await page.getByTestId('interrupted-row').evaluateAll((els) => els.map((e) => ({ id: (e as HTMLElement).dataset.jobId, type: (e as HTMLElement).dataset.jobType, text: e.textContent ?? '' })));
    const againCount = await page.getByTestId('interrupted-again').count();
    check('P1 «עבודה שנקטעה» lists both stand-in rows in Hebrew, «שוב» on the model download only', rowsShown.length === 2 && againCount === 1 && rowsShown.some((r) => r.text.includes(INTERRUPTED_STRINGS.he.type['model-download']!) && r.text.includes('השרת נעצר')) && (await list.textContent())!.includes(INTERRUPTED_STRINGS.he.notAgain), { rowsShown: rowsShown.map((r) => [r.type, r.text.slice(0, 80)]), againCount });
    await page.getByTestId('inspector-tab-review').focus();
    const reached = await tabTo(page, 'interrupted-again');
    if (reached) await page.keyboard.press('Enter');
    const note = page.getByTestId('interrupted-note');
    const noted = await note.waitFor({ timeout: 8000 }).then(() => true, () => false);
    const noteText = noted ? (await note.textContent()) ?? '' : '';
    const jobsNow = (await call('GET', `/jobs?projectId=${pid}`)).body.jobs as { type: string }[];
    check('P1 Tab reaches «שוב», Enter asks the retry route; the stand-in capability is refused in words in a status line and no new job starts', reached && noted && noteText.length > 5 && !/capability_not_found|stand-in/.test(noteText) && jobsNow.filter((j) => j.type === 'model-download').length === 1, { reached, noteText, dl: dl.id });

    // P2: Settings › the data folder row: the plan, the clean, what was freed
    await page.getByTestId('rail-settings').click();
    const df = page.getByTestId('data-folder');
    await df.waitFor({ timeout: 10_000 });
    const plan = (await page.getByTestId('data-folder-plan').textContent()) ?? '';
    const shownPath = (await page.getByTestId('data-folder-path').textContent()) ?? '';
    check('P2 the data folder row shows the path, the file system and the plan (two old exports and one leftover, about 586 KB) before the clean', shownPath === s.cfg.dataDir && plan.includes('3 פריטים') && !(await page.getByTestId('data-folder-warning').count()), { shownPath, plan, fs: await page.getByTestId('data-folder-fs').textContent() });
    await page.getByTestId('data-folder-clean').click();
    const done = page.getByTestId('data-folder-done');
    await done.waitFor({ timeout: 10_000 });
    const left = fs.readdirSync(s.store.outDir);
    check('P2 one click cleans: the freed amount in words, the files gone, the plan now empty', (await done.textContent())!.startsWith('פונו') && left.length === 0 && !fs.existsSync(path.join(s.store.tmpDir, 'leftover.wav')) && ((await page.getByTestId('data-folder-plan').textContent()) ?? '') === DATA_FOLDER_STRINGS.he.plan(0, 0), { done: await done.textContent(), left });
    await page.keyboard.press('Escape');
    await sleep(300);

    // P3: a transcript cue chosen; Alt+. moves its start one frame later through retime_transcript_phrase; the shortcuts list has it
    const asset = { kind: 'video', name: 'talk.mp4', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture', importedAt: '2026-12-02T00:00:00Z', importedBy: 'stand-in' } };
    s.store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, label: 'stand-in asset', ops: [{ op: 'import_asset', args: { asset } }] });
    const assetId = Object.keys((await call('GET', `/projects/${pid}`)).body.project.assets)[0]!;
    await call('POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId, start: T.frameTime(0, R), duration: T.frameTime(240, R) } }, { op: 'set_transcript', args: { assetId, language: 'he', origin: 'import', segments: [{ start: T.rt(2, 1), duration: T.rt(2, 1), text: 'שלום לכולם' }] } }] });
    await call('POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_caption_track', args: { mode: 'transcript' } }] });
    const cue = page.getByTestId('cue-auto').first();
    await cue.waitFor({ timeout: 10_000 });
    await cue.focus();
    await page.keyboard.press('Enter');
    await sleep(300);
    const r0 = await rev();
    await page.keyboard.press('Alt+Period');
    let moved = false;
    for (let i = 0; i < 40 && !moved; i++) { await sleep(150); moved = (await rev()) === r0 + 1; }
    const seg = ((await call('GET', `/projects/${pid}`)).body.project.transcripts[assetId].segments[0]) as { start: T.RationalTime };
    check('P3 with the cue chosen, Alt+. moves its start one frame later in one revision', moved && T.eq(seg.start, T.add(T.rt(2, 1), T.frameTime(1, R))), { moved, start: seg.start, keyshortcuts: await cue.getAttribute('aria-keyshortcuts') });
    await page.keyboard.press('Control+KeyK');
    await page.getByTestId('palette-shortcuts').click({ timeout: 8000 });
    const table = (await page.getByTestId('shortcut-table').textContent()) ?? '';
    check('P3 the shortcuts list names the cue-edge keys in Hebrew', table.includes(CUE_NUDGE_STRINGS.he.startLater) && table.includes(CUE_NUDGE_STRINGS.he.endEarlier5), { found: [CUE_NUDGE_STRINGS.he.startLater, CUE_NUDGE_STRINGS.he.endEarlier5].map((w) => table.includes(w)) });
    check('no page errors', errors.length === 0, errors);
    check('4xx/5xx answers: only the stand-in retry refusal', http.every((h) => /\/jobs\/[^/]+\/retry$/.test(h)), http);
    await ctx.close();
  } finally {
    await browser.close().catch(() => undefined);
    await s.close().catch(() => undefined);
    fs.rmSync(art, { recursive: true, force: true });
  }
  const failed = rows.filter((r) => !r.ok).length;
  console.log(`\n${rows.length - failed}/${rows.length} held`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
