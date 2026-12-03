/**
 * The creator journey nobody ran (whole-system audit 2026-12-02, follow-up round, P4), once, in the BUILT editor: Hebrew, 1536×864,
 * a fresh data folder, headless Chromium, the real server on port 0. SYNTHETIC fixtures made at run time and deleted after: the
 * tracking fixture of packages/fixtures (a textured disc moving over noise, 1280×720, 30 fps, 8 s) and a voice-like clip made by
 * ffmpeg (a 220 Hz tone with a 50 Hz hum and noise, 6 s). Nothing here looks or listens: it counts revisions, compares hashes and
 * bytes, and reads ffprobe. Each step says whether it went through the editor (ui) or through the owner's REST session (rest) where
 * the editor's way there was not driven; both commit through Store.commit as the owner.
 *   pnpm build && tsx packages/evals/src/creator-journey-proof.ts
 * Exit 0 = every check held, 1 = a check failed (the numbers are printed and written to .artifacts/creator-journey/result.json).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import * as T from '@pulseframe/time';
import { canonical, type ProjectDocument } from '@pulseframe/core';
import { generateTrackingFixture, trackingTruth, TRACKING_FIXTURE } from '@pulseframe/fixtures';
import { startServer } from '@pulseframe/server';
import { BEHIND_TESTIDS as BID } from '../../../apps/web/src/editor/behind/behind.testids.ts';
import { SUBJECT_TESTIDS as SID } from '../../../apps/web/src/editor/subject/subject.testids.ts';
import { seekTo } from './seek.ts';
import { settleImports } from './settle-understand.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const ART = path.join(ROOT, '.artifacts/creator-journey');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const sha = (d: unknown) => createHash('sha256').update(canonical(d as ProjectDocument)).digest('hex').slice(0, 16);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rows: { step: string; via: 'ui' | 'rest' | 'read'; ok: boolean; detail?: unknown }[] = [];
const row = (step: string, via: 'ui' | 'rest' | 'read', ok: boolean, detail?: unknown) => { rows.push({ step, via, ok, detail }); console.log(`${ok ? '  ok  ' : ' FAIL '} [${via}] ${step}${detail !== undefined ? `  ${JSON.stringify(detail).slice(0, 600)}` : ''}`); };

async function main() {
  fs.rmSync(ART, { recursive: true, force: true });
  fs.mkdirSync(ART, { recursive: true });
  const disc = path.join(ART, 'disc.mp4'), voice = path.join(ART, 'voice.wav');
  await generateTrackingFixture({ out: disc });
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=6', '-f', 'lavfi', '-i', 'sine=f=50:r=48000:d=6', '-f', 'lavfi', '-i', 'anoisesrc=r=48000:a=0.04:d=6:seed=7',
    '-filter_complex', '[0]volume=0.5,tremolo=f=4:d=0.9[v];[1]volume=0.08[h];[v][h][2]amix=inputs=3:normalize=0', '-ac', '1', voice]);
  const s = await startServer({ port: 0, dataDir: path.join(ART, 'data') });
  const browser = await chromium.launch();
  const consoleErrors: string[] = [], pageErrors: string[] = [], http: string[] = [];
  try {
    const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]!;
    const owner = { origin: s.url, cookie, connection: 'close' };
    const call = async (method: string, p: string, body?: unknown) => {
      const r = await fetch(`${s.url}/api/v1${p}`, { method, headers: { ...owner, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
    };
    const pid = (await call('POST', '/projects', { name: 'מסע יוצר', width: 1280, height: 720, frameRate: R })).body.project.id as string;
    const get = async () => { const r = await call('GET', `/projects/${pid}`); return { doc: r.body.project as ProjectDocument, revision: r.body.revision as number }; };
    const tx = async (ops: unknown[], label: string) => { const r = await call('POST', `/projects/${pid}/transactions`, { ops, label }); if (r.status !== 200) throw new Error(`${label}: ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
    const waitJob = async (jobId: string, ms = 240_000) => { const t = Date.now(); for (;;) { const j = (await call('GET', `/jobs/${jobId}`)).body; if (['succeeded', 'failed', 'canceled'].includes(j.status)) return j; if (Date.now() - t > ms) return { status: 'timeout', stage: j.stage }; await sleep(300); } };
    const until = async (fn: () => Promise<boolean>, ms = 15_000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(150); } };
    const clips = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id, kind: t.kind })));
    /** what each user step left: the document hash after it, to walk undo back and redo forward against */
    const states: { step: string; hash: string; revision: number }[] = [];
    const docs = new Map<string, unknown>(); // hash → document, to name what differs when a step does not come back
    const diffPaths = (a: unknown, b: unknown, at = '', out: string[] = []): string[] => {
      if (out.length > 12) return out;
      if (JSON.stringify(a) === JSON.stringify(b)) return out;
      if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) { for (const k of new Set([...Object.keys(a as object), ...Object.keys(b as object)])) diffPaths((a as any)[k], (b as any)[k], `${at}.${k}`, out); return out; }
      out.push(`${at}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`); return out;
    };
    const settle = async () => { await settleImports({ origin: s.url, headers: owner }, pid); await sleep(400); };
    const mark = async (step: string) => { await settle(); const g = await get(); if (states.length && states[states.length - 1]!.revision === g.revision) return; states.push({ step, hash: sha(g.doc), revision: g.revision }); docs.set(sha(g.doc), g.doc); }; // a step that committed nothing adds no undo step

    const ctx = await browser.newContext({ viewport: { width: 1536, height: 864 }, reducedMotion: 'reduce' });
    await ctx.addInitScript('globalThis.__name = (f) => f');
    await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); } catch { /* storage unavailable */ } });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
    page.on('response', (r) => { if (r.status() >= 400) http.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    /** Bring a control into view the way a person does: its inspector tab (the first of `tabs` that is there), then its collapsed section. */
    const reveal = async (testId: string, tabs: string[]) => {
      for (const tab of tabs) { const t = page.getByTestId(tab); if (await t.isVisible().catch(() => false)) { await t.click(); break; } }
      await sleep(300);
      const toggle = await page.evaluate((id) => { const sec = document.querySelector(`[data-testid="${id}"]`)?.closest('section.pf-section'); return sec && sec.getAttribute('data-open') !== 'true' ? sec.getAttribute('data-testid') : null; }, testId);
      if (toggle) await page.locator(`[data-testid="${toggle}"] .pf-section-toggle`).first().click();
      await page.getByTestId(testId).waitFor({ state: 'visible', timeout: 8000 });
    };
    await page.goto(`${s.ownerUrl}&project=${pid}`);
    await page.getByTestId('timecode').waitFor({ timeout: 30_000 });
    row('the editor opens in Hebrew', 'read', (await page.evaluate(() => document.documentElement.lang)) === 'he');
    await mark('empty project');

    // 1 import the moving-subject clip through the media library's file input (the editor's own upload)
    await page.getByTestId('file-input').setInputFiles(disc);
    const imported = await until(async () => Object.keys((await get()).doc.assets).length === 1, 120_000);
    await settle();
    const assetId = Object.keys((await get()).doc.assets)[0]!;
    row('1 import: the clip arrives as one asset', 'ui', imported, { assetId });
    const placed = await tx([{ op: 'add_clip', args: { assetId, start: f(0) } }], 'Add clip');
    const videoClip = placed.results[0].output.clipId as string;
    row('1b the clip placed at the start of the timeline', 'rest', !!videoClip);
    await page.waitForFunction((id) => !!document.querySelector(`.clip[data-clip-id="${id}"]`), videoClip, { timeout: 15_000 });
    await mark('import + place');

    // 2 a 9:16 version
    const variant = (await tx([{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }], 'Add format')).results[0].output.variantId as string;
    row('2 a 9:16 version is added', 'rest', !!variant);
    await mark('9:16 version');

    // 3 tracking the subject (what «לחצו על הדמות» starts), then «עקבו אחרי הדמות» in the 9:16 view
    const t0 = trackingTruth(0), W = TRACKING_FIXTURE.width, H = TRACKING_FIXTURE.height;
    const mt = (await tx([{ op: 'create_motion_track', args: { assetId, kind: 'region', frame: 0, x: Math.round((t0.cx / W) * 1e4), y: Math.round((t0.cy / H) * 1e4), w: Math.round(((2 * t0.r) / W) * 1e4), h: Math.round(((2 * t0.r) / H) * 1e4), name: 'הדמות' } }], 'Track subject')).results[0].output.motionTrackId as string;
    await mark('motion track'); // proof step corrected after run 3: the tracking result is its own undoable step («Track …», the owner's job), so the track's creation is marked apart
    const run = await call('POST', `/projects/${pid}/motion-tracks/${mt}/track`, {});
    const tj = run.status === 202 ? await waitJob(run.body.jobId) : { status: `refused ${run.status}`, error: run.body };
    row('3a the subject is tracked (the real tracking job)', 'rest', tj.status === 'succeeded', { status: tj.status, counts: tj.output?.counts, error: tj.error });
    await mark('tracked');
    await page.locator(`[data-testid=format-chip][data-variant-id="${variant}"]`).click();
    await page.getByTestId('format-badge').waitFor({ timeout: 10_000 });
    await page.locator(`.clip[data-clip-id="${videoClip}"]`).click();
    const beforeFollow = await get();
    await page.getByTestId(SID.follow).click();
    const followed = await until(async () => (await get()).revision > beforeFollow.revision, 20_000);
    await sleep(600);
    const afterFollow = await get();
    const keys = (afterFollow.doc.variants[variant]?.overrides[videoClip] as { keyframes?: Record<string, unknown[]> } | undefined)?.keyframes ?? {};
    row('3b «עקבו אחרי הדמות» commits one transaction and writes format keys', 'ui', followed && afterFollow.revision === beforeFollow.revision + 1 && Object.values(keys).some((l) => l.length > 0),
      { revisions: afterFollow.revision - beforeFollow.revision, keys: Object.fromEntries(Object.entries(keys).map(([k, l]) => [k, l.length])), state: await page.getByTestId(SID.row).getAttribute('data-state') });
    await mark('follow');

    // 4 on the master: a title «מאחורי הדמות» over 2–6 s, then «סמנו את הדמות» (four points with the keyboard) puts it behind
    await page.locator('[data-testid=format-chip]').first().click();
    await sleep(500);
    const title = (await tx([{ op: 'add_text', args: { text: 'מאחורי הדמות', start: f(60), duration: f(120) } }], 'Add title')).results[0].output.clipId as string;
    row('4a the title «מאחורי הדמות» on the master', 'rest', !!title);
    await mark('title');
    await page.waitForFunction((id) => !!document.querySelector(`.clip[data-clip-id="${id}"]`), title, { timeout: 15_000 });
    await seekTo(page, 90);
    await page.locator(`.clip[data-clip-id="${title}"]`).click();
    let behindOk = false; let behindWhy: unknown = null;
    try {
      await page.getByTestId('insp-tab-place').click();
      const sec = page.getByTestId('section-behind');
      await sec.waitFor({ timeout: 8000 });
      if ((await sec.getAttribute('data-open')) !== 'true') await sec.locator('.pf-section-toggle').click();
      const b0 = await get();
      await page.getByTestId(BID.markOpen).click();
      await page.getByTestId('behind-picker').waitFor({ timeout: 8000 });
      // a box around the middle of the picture, ten Shift+arrow steps a side (proof step: six plain arrows made a shape under 1 % of a 1280×720 picture, refused 422)
      for (const key of ['', 'Shift+ArrowRight', 'Shift+ArrowDown', 'Shift+ArrowLeft']) { if (key) for (let k = 0; k < 10; k++) await page.keyboard.press(key); await page.keyboard.press('Space'); }
      await page.keyboard.press('Enter');
      behindOk = await until(async () => (await get()).revision === b0.revision + 1, 10_000);
      const d = (await get()).doc;
      const t = clips(d).find((c) => c.id === title) as { behind?: boolean } | undefined, v = clips(d).find((c) => c.id === videoClip) as { subject?: { shape: string } } | undefined;
      behindOk = behindOk && t?.behind === true && !!v?.subject;
      behindWhy = { behind: t?.behind, subject: v?.subject?.shape };
    } catch (e) { behindWhy = String(e).slice(0, 300); }
    row('4b «סמנו את הדמות»: one transaction, a subject shape on the picture and the title behind it', 'ui', behindOk, behindWhy);
    await mark('subject shape + behind');

    // 5 split the clip in the middle of the title (frame 120) with S
    await seekTo(page, 120);
    await page.locator(`.clip[data-clip-id="${videoClip}"]`).click();
    const s0 = await get();
    await page.keyboard.press('KeyS');
    const split = await until(async () => (await get()).revision === s0.revision + 1);
    const afterSplit = (await get()).doc;
    const parts = clips(afterSplit).filter((c) => c.kind === 'video' && c.type === 'media');
    row('5 S splits the picture at frame 120 (inside the title)', 'ui', split && parts.length === 2, { parts: parts.map((c) => [c.id, T.frameIndexAt(c.start, R), T.frameIndexAt(c.duration, R)]) });
    await mark('split');
    const second = parts.find((c) => T.frameIndexAt(c.start, R) === 120)?.id ?? parts[1]?.id;
    const first = parts.find((c) => c.id !== second)!.id;

    // 6 a freeze frame inside the title (frame 100, one second) from the clip's freeze field
    let freezeOk = false, freezeWhy: unknown = null;
    try {
      await seekTo(page, 100);
      await page.locator(`.clip[data-clip-id="${first}"]`).click();
      const fz = page.getByTestId('freeze-apply');
      await reveal('freeze-apply', ['insp-tab-speed']);
      const f0 = await get();
      await page.getByTestId('freeze-seconds').fill('1');
      await fz.click({ timeout: 8000 });
      freezeOk = await until(async () => (await get()).revision === f0.revision + 1);
      freezeWhy = { freezes: clips((await get()).doc).filter((c) => (c as { freeze?: unknown }).freeze).length };
      freezeOk = freezeOk && (freezeWhy as { freezes: number }).freezes === 1;
    } catch (e) { freezeWhy = String(e).slice(0, 300); }
    row('6 a one-second freeze frame at frame 100', 'ui', freezeOk, freezeWhy);
    await mark('freeze');

    // 7 an effect clip over the film, limited to the first part
    const fx0 = (await tx([{ op: 'add_adjustment', args: { span: 'edit', effects: [{ type: 'color.adjust', params: { saturation: 0.2 } }] } }], 'Add effect clip')).results[0].output.clipId as string;
    row('7a an effect clip over the whole edit', 'rest', !!fx0);
    await mark('effect clip');
    let targetOk = false, targetWhy: unknown = null;
    try {
      await page.waitForFunction((id) => !!document.querySelector(`.clip[data-clip-id="${id}"]`), fx0, { timeout: 10_000 });
      await page.locator(`.clip[data-clip-id="${fx0}"]`).click();
      const a0 = await get();
      await page.getByTestId('fx-target-clip').check({ timeout: 8000 });
      await sleep(400);
      const pick = page.getByTestId('fx-target-pick');
      if (await pick.isVisible().catch(() => false)) await pick.selectOption(first);
      targetOk = await until(async () => (await get()).revision > a0.revision);
      const fx = clips((await get()).doc).find((c) => c.id === fx0) as { target?: unknown } | undefined;
      targetWhy = { revisions: (await get()).revision - a0.revision, target: fx?.target };
      targetOk = targetOk && JSON.stringify(fx?.target ?? '').includes(first);
    } catch (e) { targetWhy = String(e).slice(0, 300); }
    row('7b «קליפ אחד»: the effect clip limited to the first part', 'ui', targetOk, targetWhy);
    await mark('effect limited');

    // 8 a transition from the freeze's clip to the next clip (the cut at the split)
    const d8 = (await get()).doc;
    const vparts = clips(d8).filter((c) => c.kind === 'video' && c.type === 'media').sort((a, b) => (T.lt(a.start, b.start) ? -1 : 1));
    const into = vparts[vparts.length - 1]!; // the transition belongs to the clip it leads into
    const tr = await call('POST', `/projects/${pid}/transactions`, { ops: [{ op: 'set_transition', args: { clipId: into.id, type: 'dissolve', frames: 10, makeRoom: true } }], label: 'Transition' });
    row('8 a dissolve of 10 frames into the next clip', 'rest', tr.status === 200, tr.status === 200 ? { clip: into.id } : tr.body);
    await mark('transition');

    // 9 scrub and compare the paused preview with the server's still at five frames
    const doc9 = (await get()).doc;
    const end9 = Math.max(...clips(doc9).map((c) => T.frameIndexAt(T.add(c.start, c.duration), R)));
    const diffs: unknown[] = [];
    for (const frame of [10, 75, 105, 125, Math.min(end9 - 5, 200)]) {
      await seekTo(page, frame);
      const shown = await page.evaluate(async () => {
        const cv = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
        const read = () => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
        let last = read();
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 400));
          const now = read();
          let same = now.length === last.length;
          for (let j = 0; same && j < now.length; j++) if (now[j] !== last[j]) same = false;
          if (cv.dataset.quality === 'full' && same) { (globalThis as any).__shown = Array.from(now); return { ok: true, w: cv.width, h: cv.height, frame: Number(cv.dataset.frame) }; }
          last = now;
        }
        return { ok: false, w: cv.width, h: cv.height, frame: Number(cv.dataset.frame) };
      });
      if (!shown.ok) { diffs.push({ frame, settled: false }); continue; }
      const r = await page.evaluate(async ({ pid, frame }) => {
        const res = await fetch(`/api/v1/projects/${pid}/frame?index=${frame}`);
        if (!res.ok) return { diff: -1, why: `still ${res.status}` };
        const bmp = await createImageBitmap(await res.blob());
        const mine = (globalThis as any).__shown as number[];
        if (bmp.width * bmp.height * 4 !== mine.length) return { diff: -1, why: `${bmp.width}x${bmp.height} vs ${mine.length / 4} px` };
        const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        o.drawImage(bmp, 0, 0);
        const a = o.getImageData(0, 0, bmp.width, bmp.height).data;
        let diff = 0, max = 0;
        for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i]! - mine[i]!); if (d) diff++; if (d > max) max = d; }
        return { diff, max, why: '' };
      }, { pid, frame: shown.frame });
      diffs.push({ frame: shown.frame, ...r });
    }
    row('9 the paused preview equals the server still byte for byte at five frames', 'read', diffs.every((d: any) => d.diff === 0), diffs);

    // 10 export both formats and read them with ffprobe
    const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,nb_frames,r_frame_rate:format=duration', '-of', 'json', file], { encoding: 'utf8' }));
    for (const v of [null, variant]) {
      const ex = await call('POST', `/projects/${pid}/exports`, { format: 'mp4-h264-aac', ...(v ? { variantId: v } : {}) });
      const job = ex.status === 202 ? await waitJob(ex.body.jobId, 600_000) : { status: `refused ${ex.status}`, error: ex.body };
      let p: any = null;
      if (job.status === 'succeeded') {
        const out = path.join(ART, `${v ? 'v916' : 'master'}.mp4`);
        fs.writeFileSync(out, Buffer.from(await (await fetch(`${s.url}/api/v1/jobs/${ex.body.jobId}/output`, { headers: owner })).arrayBuffer()));
        p = probe(out);
      }
      const vs = p?.streams?.find((x: any) => x.codec_type === 'video');
      // proof step corrected after run 1: the 9:16 profile renders 1080×1920 (its own size), not the master's height turned
      const want = v ? [1080, 1920] : [1280, 720];
      row(`10 export ${v ? '9:16' : 'master'}: ffprobe reads H.264 ${want.join('×')} with sound`, 'rest', !!vs && vs.width === want[0] && vs.height === want[1] && p.streams.some((x: any) => x.codec_type === 'audio'),
        { status: job.status, error: job.error, video: vs && [vs.codec_name, vs.width, vs.height, vs.nb_frames, vs.r_frame_rate], duration: p?.format?.duration });
    }

    // 11 undo every step back to the import with Ctrl+Z, then redo forward with Ctrl+Shift+Z, comparing documents
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const back = [...states].reverse();
    const undoTrail: unknown[] = [];
    let undoOk = true;
    for (let i = 1; i < back.length; i++) {
      if (back[i]!.step === 'empty project') break;
      const want = back[i]!.hash;
      const r0 = (await get()).revision;
      await page.keyboard.press('Control+z');
      await until(async () => (await get()).revision > r0, 8000);
      await sleep(300);
      const got = sha((await get()).doc);
      undoTrail.push({ to: back[i]!.step, same: got === want, ...(got === want ? {} : { diff: diffPaths(docs.get(want), (await get()).doc) }) });
      if (got !== want) { undoOk = false; break; }
    }
    row('11a Ctrl+Z step by step returns each earlier document exactly, back to the import', 'ui', undoOk, undoTrail);
    const fwd: unknown[] = [];
    let redoOk = undoOk;
    if (undoOk) {
      const start = states.findIndex((x) => x.step === 'import + place');
      for (let i = start + 1; i < states.length; i++) {
        const r0 = (await get()).revision;
        await page.keyboard.press('Control+Shift+z');
        await until(async () => (await get()).revision > r0, 8000);
        await sleep(300);
        const got = sha((await get()).doc);
        fwd.push({ to: states[i]!.step, same: got === states[i]!.hash });
        if (got !== states[i]!.hash) { redoOk = false; break; }
      }
    }
    row('11b Ctrl+Shift+Z redoes forward to the same documents', 'ui', redoOk, fwd);

    // 12 the voice cleaner on a voice clip, then an export of the sound
    await page.getByTestId('file-input').setInputFiles(voice);
    const voiced = await until(async () => Object.values((await get()).doc.assets).some((a) => a.name === 'voice.wav'), 60_000);
    await settle();
    const voiceAsset = Object.entries((await get()).doc.assets).find(([, a]) => a.name === 'voice.wav')?.[0];
    let cleanOk = false, cleanWhy: unknown = null;
    if (voiced && voiceAsset) {
      const vc = (await tx([{ op: 'add_clip', args: { assetId: voiceAsset, start: f(0) } }], 'Add voice')).results[0].output.clipId as string;
      try {
        await page.waitForFunction((id) => !!document.querySelector(`.clip[data-clip-id="${id}"]`), vc, { timeout: 10_000 });
        await page.locator(`.clip[data-clip-id="${vc}"]`).click();
        await reveal('voice-clean-run', ['insp-tab-soundfx', 'insp-tab-audio']);
        const c0 = await get();
        const vbtn = page.getByTestId('voice-clean-run');
        if (await vbtn.isDisabled()) throw new Error(`the button is disabled: ${await page.getByTestId('voice-clean-disabled').textContent().catch(() => '(no reason shown)')}`);
        await vbtn.scrollIntoViewIfNeeded();
        await vbtn.click({ timeout: 8000 });
        cleanOk = await until(async () => (await get()).revision > c0.revision, 30_000);
        const committedAt = Date.now();
        const c = clips((await get()).doc).find((x) => x.id === vc) as { audioFx?: { type: string }[] } | undefined;
        // proof step corrected (final audit F3b): the status line is read after the editor has the commit, not the moment the server
        // revision moves (the editor waits up to 1 s for its own event before re-reading); it must leave «מודד…» within 10 s
        // (and «מחיל…», said while the cleanup is committed since the audit follow-up of 2026-12-03: proof step kept in step)
        const statusText = () => page.getByTestId('voice-clean-status').textContent().then((t) => t ?? '');
        const settled = await until(async () => !/מודד|מחיל/.test(await statusText()), 10_000);
        cleanWhy = { effects: c?.audioFx?.map((x) => x.type), status: await statusText(), statusSettledMs: settled ? Date.now() - committedAt : null };
        cleanOk = cleanOk && settled && (c?.audioFx ?? []).some((x) => x.type.startsWith('cleanup.'));
      } catch (e) { cleanWhy = String(e).slice(0, 300); }
    }
    row('12a «נקה את הקול» on the voice clip: one commit with cleanup effects, and the status line reports it', 'ui', cleanOk, cleanWhy);
    const wav = await call('POST', `/projects/${pid}/exports`, { format: 'wav' });
    const wj = wav.status === 202 ? await waitJob(wav.body.jobId, 600_000) : { status: `refused ${wav.status}`, error: wav.body };
    let wp: any = null;
    if (wj.status === 'succeeded') { const out = path.join(ART, 'sound.wav'); fs.writeFileSync(out, Buffer.from(await (await fetch(`${s.url}/api/v1/jobs/${wav.body.jobId}/output`, { headers: owner })).arrayBuffer())); wp = probe(out); }
    row('12b the sound exported and read by ffprobe', 'rest', !!wp?.streams?.some((x: any) => x.codec_type === 'audio'), { status: wj.status, error: wj.error, streams: wp?.streams, duration: wp?.format?.duration });

    // what the browser said along the way
    const known = http.filter((h) => !/\/api\/v1\/(jobs|storage\/data-folder)/.test(h));
    row('the page threw nothing', 'read', pageErrors.length === 0, pageErrors);
    row('no console errors', 'read', consoleErrors.length === 0, consoleErrors.slice(0, 20));
    row('no unexplained 4xx/5xx answers', 'read', known.length === 0, http.slice(0, 30));
    await ctx.close();
  } finally {
    await browser.close().catch(() => undefined);
    await s.close().catch(() => undefined);
    fs.writeFileSync(path.join(ART, 'result.json'), JSON.stringify(rows, null, 2));
    for (const f of fs.readdirSync(ART)) if (f !== 'result.json') fs.rmSync(path.join(ART, f), { recursive: true, force: true });
  }
  const failed = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - failed.length}/${rows.length} held`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
