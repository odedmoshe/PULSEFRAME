/**
 * Owner report 2026-12-01 (Hebrew UI, a 1080×1920 clip with automatic captions), three rows seen in a real browser:
 *  A  a click on the caption drawn on the picture chooses it: the inspector opens on its style tab with every style control of its
 *     track, says the change applies to every caption of the track, and its words edit the transcript phrase (correct_transcript);
 *  B  a cue of a transcript-following caption lane is clickable and keyboard-selectable, looks like a clip (not grey and dashed),
 *     moves the playhead to it, and says why it cannot be dragged;
 *  C  a project made before the fix, with three caption tracks following the same transcript (two hidden, named «דובר …»): the
 *     lanes say what they are, the hidden ones look hidden, the copies are named, «איחוד כתוביות כפולות» merges them in ONE commit
 *     that one undo gives back; and adding captions again (REST, as the agent and MCP do) reuses the track;
 *  D  per-caption style (owner 2026-12-01): a caption chosen on the picture gets a colour of its own (its neighbour keeps the track
 *     style, compared in the still's pixels), one undo takes it back, and «החלה על כל הכתוביות במסלול» gives it to the whole track.
 * Runs on its own server and browser. Called by editor-interactions-proof.ts; alone:
 *   pnpm build && tsx --import ./packages/evals/src/proof-mode.ts packages/evals/src/caption-select.ui.ts
 * The transcript is typed (a fixture): no speech model ran.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import * as T from '@pulseframe/time';
import { startServer } from '@pulseframe/server';
import { seekTo } from './seek.ts';
import { settleImports } from './settle-understand.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runCaptionSelectUi(check: (name: string, ok: boolean, detail?: unknown) => void, artDir = path.join(root, '.artifacts/caption-select')): Promise<void> {
  fs.rmSync(artDir, { recursive: true, force: true });
  fs.mkdirSync(artDir, { recursive: true });
  const talk = path.join(artDir, 'talk.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-t', '4', '-i', 'testsrc2=s=360x640:r=30', '-f', 'lavfi', '-t', '4', '-i', 'sine=frequency=330:sample_rate=48000', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', '-shortest', talk]);
  const s = await startServer({ port: 0, dataDir: path.join(artDir, 'data') });
  const h = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
  const call = async (p: string, body?: unknown) => {
    const r = await fetch(`${s.url}/api/v1${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : null } as { status: number; body: any };
  };
  const txs = async (pid: string, ops: unknown[]) => { const r = await call(`/projects/${pid}/transactions`, { ops }); if (r.status !== 200) throw new Error(`tx failed: ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
  const browser = await chromium.launch();
  try {
    // a portrait project with one talking clip and its typed transcript, captions from the transcript (the button's op)
    const base = (await call('/projects', { name: 'captions', width: 360, height: 640 })).body.project.id as string;
    const up = (await (await fetch(`${s.url}/api/v1/projects/${base}/assets`, { method: 'POST', headers: { ...h, 'x-filename': 'talk.mp4' }, body: fs.readFileSync(talk) })).json()) as any; await settleImports({ origin: s.url, headers: h }, base);
    await txs(base, [
      { op: 'add_clip', args: { assetId: up.assetId, start: f(0) } },
      { op: 'set_transcript', args: { assetId: up.assetId, language: 'he', segments: [{ start: T.rt(0, 1), duration: T.rt(2, 1), text: 'שלום לכולם' }, { start: T.rt(2, 1), duration: T.rt(2, 1), text: 'זה הטיול שלנו' }] } },
      { op: 'add_caption_track', args: { mode: 'transcript' } },
    ]);
    // the owner's project as it was made before the fix: two more transcript tracks with the same cues, hidden, named «דובר …»
    const made = (await call(`/projects/${base}`)).body.project;
    const seq = made.sequences[made.mainSequenceId];
    const c1 = seq.tracks.find((t: any) => t.kind === 'caption');
    c1.caption.style.color = '#FFCC00';
    seq.tracks.push({ ...structuredClone(c1), id: 'trk_dup2', name: 'דובר 1', hidden: true, caption: { ...structuredClone(c1.caption), style: { ...c1.caption.style, color: '#FFFFFF' } } });
    seq.tracks.push({ ...structuredClone(c1), id: 'trk_dup3', name: 'דובר 2', hidden: true, caption: { ...structuredClone(c1.caption), style: { ...c1.caption.style, color: '#FFFFFF' } } });
    const pid = s.store.importProject(made).doc.id;
    const doc = async () => (await call(`/projects/${pid}`)).body as { project: any; revision: number };
    const capTracks = (d: any) => d.sequences[d.mainSequenceId].tracks.filter((t: any) => t.kind === 'caption');

    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce', colorScheme: 'dark' });
    await ctx.addInitScript(() => { try { localStorage.setItem('pf.lang', 'he'); localStorage.setItem('pf.workspace.v1', 'pro'); localStorage.removeItem('pf.inspector.tab.v1'); } catch { /* storage unavailable */ } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${s.ownerUrl}&project=${pid}`);
    await page.locator('[data-testid=cue-auto]').first().waitFor({ timeout: 20000 });

    // ---- C: what the lanes say before the merge ----
    const lanes = await page.locator('[data-testid=caption-lane-name]').allTextContents();
    const copiesShown = await page.getByTestId('caption-lane-copy').count();
    const hiddenShown = await page.getByTestId('caption-lane-hidden').count();
    const opacity = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.track.caption')].map((t) => ({ off: t.dataset.off === 'true', o: Number(getComputedStyle(t.querySelector('.cue-auto')!).opacity) })));
    check('C1 a project with three caption tracks following one transcript: each lane says «כתוביות מהתמלול» (with its own name after it), the two hidden ones say «מוסתרת» and are drawn dimmed, the two copies are named «עותק»',
      lanes.length === 3 && lanes.every((x) => x.startsWith('כתוביות מהתמלול')) && lanes.some((x) => x.includes('דובר 1')) && hiddenShown === 2 && copiesShown === 2
        && opacity.filter((x) => x.off).every((x) => x.o < 0.6) && opacity.filter((x) => !x.off).every((x) => x.o === 1) && opacity.filter((x) => x.off).length === 2,
      { lanes, hiddenShown, copiesShown, opacity });

    // ---- B: a cue of the visible lane, chosen by a click; it looks like a clip and moves the playhead ----
    const visibleCues = page.locator('.track.caption:not([data-off=true]) [data-testid=cue-auto]');
    const second = visibleCues.nth(1);
    const want = Number(await second.getAttribute('data-frame'));
    const look = await second.evaluate((el) => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, border: cs.borderStyle, cursor: cs.cursor, color: cs.color }; });
    const tip = await second.getAttribute('title');
    await second.click();
    await page.locator('[data-testid=insp-header][data-kind=caption-auto]').waitFor({ timeout: 8000 }).catch(() => {});
    const playhead = Number(await page.getByTestId('playhead').getAttribute('data-frame'));
    const chosen = await second.getAttribute('data-selected');
    const header = await page.getByTestId('insp-header').textContent();
    check('B1 a click on a cue of the transcript caption lane chooses it like a clip: the inspector names «כתובית מהתמלול» with its phrase, the cue is drawn selected, the playhead moves to the cue; the cue is filled like a clip (not dashed), with a pointer, and its tooltip says its edges retime the transcript phrase',
      chosen === 'true' && playhead === want && /כתובית מהתמלול/.test(header ?? '') && /זה הטיול שלנו/.test(header ?? '') && look.bg !== 'rgba(0, 0, 0, 0)' && look.border !== 'dashed' && look.cursor === 'pointer' && /זמני המשפט בתמלול/.test(tip ?? ''), // INTENDED CHANGE (journey audit round 3): the cue's edges retime its phrase (retime_transcript_phrase); was «הזמנים עוקבים אחרי התמלול»
      { want, playhead, chosen, header, look, tip });
    // keyboard: Tab focus on the first cue, Enter chooses it
    const first = visibleCues.nth(0);
    await first.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.track.caption:not([data-off=true]) [data-testid=cue-auto]')?.getAttribute('data-selected') === 'true', undefined, { timeout: 5000 }).catch(() => {});
    const kbd = { selected: await first.getAttribute('data-selected'), playhead: Number(await page.getByTestId('playhead').getAttribute('data-frame')), want: Number(await first.getAttribute('data-frame')), focusable: await first.getAttribute('tabindex') };
    check('B2 keyboard only: the focused cue chosen with Enter is selected and the playhead goes to it', kbd.selected === 'true' && kbd.playhead === kbd.want && kbd.focusable === '0', kbd);

    // ---- C: the duplicates line in the chosen caption's style tab, ONE commit, one undo ----
    const r0 = (await doc()).revision;
    await page.getByTestId('caption-merge-duplicates').click();
    let d1 = await doc(); for (let i = 0; i < 50 && d1.revision === r0; i++) { await sleep(100); d1 = await doc(); }
    const kept = capTracks(d1.project);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=caption-lane-name]').length === 1, undefined, { timeout: 5000 }).catch(() => {});
    const lanesAfter = await page.locator('[data-testid=caption-lane-name]').count();
    const lineGone = (await page.getByTestId('caption-duplicates').count()) === 0;
    await page.keyboard.press('Control+z');
    let d2 = await doc(); for (let i = 0; i < 50 && capTracks(d2.project).length !== 3; i++) { await sleep(100); d2 = await doc(); }
    check('C2 «איחוד כתוביות כפולות» is ONE commit that leaves only the visible caption track with its own style (yellow) and removes the two copies; the timeline shows one caption lane and the line goes; one Ctrl+Z gives the three tracks back',
      d1.revision === r0 + 1 && kept.length === 1 && kept[0].id === c1.id && kept[0].caption.style.color === '#FFCC00' && !kept[0].hidden && lanesAfter === 1 && lineGone && capTracks(d2.project).length === 3,
      { revisions: [r0, d1.revision, d2.revision], kept: kept.map((t: any) => [t.id, t.caption.style.color]), lanesAfter, lineGone, afterUndo: capTracks(d2.project).length });
    // merge again (so the rest runs on one track), then «add captions» from REST, as the agent and MCP send it: the track is reused
    await page.getByTestId('caption-merge-duplicates').click();
    let d3 = await doc(); for (let i = 0; i < 50 && capTracks(d3.project).length !== 1; i++) { await sleep(100); d3 = await doc(); }
    const again = await txs(pid, [{ op: 'add_caption_track', args: { mode: 'transcript' } }]);
    const d4 = await doc();
    check('C3 captions added again for the same transcript (REST, the path of the agent and MCP) reuse the existing track: still one caption track, output.reused is true',
      capTracks(d4.project).length === 1 && again.results[0].output.reused === true && again.results[0].output.trackId === c1.id, { tracks: capTracks(d4.project).length, output: again.results[0].output });

    // ---- A: a click on the caption on the picture opens every style control of its track ----
    await seekTo(page, 75);
    await page.getByTestId('caption-on-picture').click();
    await page.locator('[data-testid=insp-header][data-kind=caption-auto]').waitFor({ timeout: 8000 }).catch(() => {});
    const ids = ['caption-preset', 'caption-look', 'caption-font', 'caption-weight', 'caption-size', 'caption-color', 'caption-highlight', 'caption-bg-on', 'caption-bg-color', 'caption-bg-opacity', 'caption-outline-on', 'caption-align', 'caption-position', 'caption-margin', 'caption-lines', 'caption-chars', 'caption-direction', 'caption-entrance'];
    const shown: Record<string, string> = {};
    for (const id of ids) { const l = page.getByTestId(id); shown[id] = `${await l.count()}/${(await l.count()) === 1 && (await l.isVisible()) ? 'v' : '-'}`; }
    // per-caption style (owner 2026-12-01): the chosen caption's panel opens on «הכתובית הזו»; these rows style the whole track
    const scopeDefault = await page.getByTestId('caption-scope-choice').getAttribute('data-scope').catch(() => null);
    const cueLine = await page.getByTestId('caption-scope-line').textContent().catch(() => null);
    await page.getByTestId('caption-scope-track').click();
    const scope = await page.getByTestId('caption-scope-line').textContent().catch(() => null);
    const pic = await page.getByTestId('caption-on-picture').getAttribute('data-chosen');
    const picBg = await page.getByTestId('caption-on-picture').evaluate((el) => { const cs = getComputedStyle(el); return cs.backgroundColor; });
    await page.screenshot({ path: path.join(artDir, 'caption-selected-panel.png') });
    check('A1 a click on the caption on the picture chooses it (drawn chosen, its box stays see-through so the caption is seen) and the inspector opens on its style tab with every style control of the track, each once and visible (look, behaviour, font, weight, size, colours, background and its opacity, outline, alignment, position, margin, lines, line length, direction, word entrance), opened on «הכתובית הזו» (its line says the change is this caption\'s only); «כל הכתוביות במסלול» gives the line «השינויים כאן חלים על כל הכתוביות במסלול…»',
      pic === 'true' && picBg === 'rgba(0, 0, 0, 0)' && Object.values(shown).every((v) => v === '1/v') && scopeDefault === 'cue' && /רק על הכתובית הזו/.test(cueLine ?? '') && /כל הכתוביות במסלול/.test(scope ?? ''), { pic, picBg, shown, scopeDefault, cueLine, scope });
    // a colour and a weight: each one set_caption_style commit on the track
    const r5 = (await doc()).revision;
    await page.getByTestId('caption-weight').selectOption('900');
    let d5 = await doc(); for (let i = 0; i < 50 && d5.revision === r5; i++) { await sleep(100); d5 = await doc(); }
    await page.getByTestId('caption-color').fill('#00ff88');
    await page.getByTestId('caption-color').blur();
    let d6 = await doc(); for (let i = 0; i < 50 && d6.revision === d5.revision; i++) { await sleep(100); d6 = await doc(); }
    const st = capTracks(d6.project)[0].caption.style;
    check('A2 from the chosen caption\'s panel the weight and the text colour change, each ONE commit on the caption track (set_caption_style)', d5.revision === r5 + 1 && d6.revision === r5 + 2 && st.fontWeight === 900 && st.color === '#00FF88', { revisions: [r5, d5.revision, d6.revision], weight: st.fontWeight, color: st.color });
    // its words: the transcript phrase, corrected in one commit
    await page.getByTestId('insp-tab-cue').click();
    const field = page.getByTestId('caption-phrase-text');
    await field.waitFor({ timeout: 5000 });
    const before = await field.inputValue();
    const r7 = (await doc()).revision;
    await field.fill('זה הטיול הגדול שלנו');
    await field.blur();
    let d7 = await doc(); for (let i = 0; i < 50 && d7.revision === r7; i++) { await sleep(100); d7 = await doc(); }
    const segs = d7.project.transcripts[up.assetId].segments.map((x: any) => x.text);
    const follows = await page.getByTestId('caption-follows-transcript').isVisible();
    check('A3 the chosen caption\'s words tab shows its transcript phrase; an edit there is ONE correct_transcript commit (the transcript stays the one source) and the tab says the times follow the transcript',
      before === 'זה הטיול שלנו' && d7.revision === r7 + 1 && segs[1] === 'זה הטיול הגדול שלנו' && follows, { before, revisions: [r7, d7.revision], segs, follows });
    // the screenshot again, on the style tab, for the report
    await page.getByTestId('inspector-tab-clip').click().catch(() => {});
    await page.screenshot({ path: path.join(artDir, 'caption-selected-style.png') });

    // ---- D: per-caption style (owner 2026-12-01): one caption's colour, its neighbour unchanged, undo, then every caption ----
    // pixels from the still route (render_frame: the same evaluate + compositor as preview and export), decoded to RGBA
    const rgba = async (index: number) => {
      const r = await fetch(`${s.url}/api/v1/projects/${pid}/frame?index=${index}`, { headers: h });
      if (r.status !== 200) throw new Error(`still ${index}: ${r.status}`);
      return execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { input: Buffer.from(await r.arrayBuffer()), maxBuffer: 1 << 26 });
    };
    const differ = (a: Buffer, b: Buffer) => { let k = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) k++; return a.length === b.length ? k : -1; };
    const waitRev = async (after: number) => { let d = await doc(); for (let i = 0; i < 50 && d.revision === after; i++) { await sleep(100); d = await doc(); } return d; };
    const segId = (await doc()).project.transcripts[up.assetId].segments[1].id as string;
    const NEIGHBOUR = 15, STYLED = 75; // the first phrase (0–2 s) and the second (2–4 s)
    const still0 = { n: await rgba(NEIGHBOUR), s: await rgba(STYLED) };
    await seekTo(page, STYLED);
    await page.getByTestId('caption-on-picture').click();
    await page.getByTestId('inspector-tab-clip').click().catch(() => {});
    await page.getByTestId('caption-scope-choice').waitFor({ timeout: 5000 });
    // the panel keeps the choice made for this caption in A1 («כל הכתוביות במסלול»); back to «הכתובית הזו»
    await page.getByTestId('caption-scope-cue').click();
    const dScope = await page.getByTestId('caption-scope-choice').getAttribute('data-scope');
    const r8 = (await doc()).revision;
    await page.getByTestId('caption-color').fill('#ff3366');
    await page.getByTestId('caption-color').blur();
    const d8 = await waitRev(r8);
    const t8 = capTracks(d8.project)[0];
    await page.getByTestId('caption-own-style').waitFor({ timeout: 5000 }).catch(() => {});
    const ownShown = await page.getByTestId('caption-own-style').isVisible().catch(() => false);
    const still1 = { n: await rgba(NEIGHBOUR), s: await rgba(STYLED) };
    check('D1 a click on a caption on the picture opens its panel; with «הכתובית הזו» chosen, a new text colour there is ONE commit (set_caption_cue_style) on that caption only: the track keeps its colour, the panel says the caption has a style of its own, and in the still (render_frame, the shared compositor) the styled caption\'s frame changes while its neighbour\'s frame is byte-identical',
      dScope === 'cue' && d8.revision === r8 + 1 && t8.caption.style.color === '#00FF88' && t8.caption.cueStyles?.[segId]?.color === '#FF3366' && Object.keys(t8.caption.cueStyles ?? {}).length === 1 && ownShown
        && differ(still0.s, still1.s) > 0 && differ(still0.n, still1.n) === 0,
      { dScope, revisions: [r8, d8.revision], track: t8.caption.style.color, cueStyles: t8.caption.cueStyles, ownShown, styledDiff: differ(still0.s, still1.s), neighbourDiff: differ(still0.n, still1.n) });
    // one undo gives the caption its track style back (the still is the one before, byte for byte)
    await page.keyboard.press('Control+z');
    let d9 = await doc(); for (let i = 0; i < 50 && capTracks(d9.project)[0].caption.cueStyles; i++) { await sleep(100); d9 = await doc(); }
    const still2 = await rgba(STYLED);
    check('D2 one Ctrl+Z takes the caption\'s own colour away: no caption has a style of its own and the styled frame is byte-identical to the frame before',
      !capTracks(d9.project)[0].caption.cueStyles && differ(still0.s, still2) === 0, { cueStyles: capTracks(d9.project)[0].caption.cueStyles ?? null, styledDiff: differ(still0.s, still2) });
    // the colour again, then «החלה על כל הכתוביות במסלול»: ONE commit, the track takes it and the caption keeps nothing of its own
    await page.getByTestId('caption-scope-cue').click().catch(() => {});
    const r10 = (await doc()).revision;
    await page.getByTestId('caption-color').fill('#ff3366');
    await page.getByTestId('caption-color').blur();
    const d10 = await waitRev(r10);
    await page.getByTestId('caption-apply-all').click({ timeout: 5000 });
    const d11 = await waitRev(d10.revision);
    const t11 = capTracks(d11.project)[0];
    await page.waitForFunction(() => !document.querySelector('[data-testid=caption-own-style]'), undefined, { timeout: 5000 }).catch(() => {});
    const ownGone = (await page.getByTestId('caption-own-style').count()) === 0;
    const still3 = { n: await rgba(NEIGHBOUR), s: await rgba(STYLED) };
    check('D3 «החלה על כל הכתוביות במסלול» is ONE commit: the track wears the caption\'s colour, no caption keeps a style of its own, the line goes; in the still the neighbour now changes too and the styled caption looks as it did with its own colour',
      d10.revision === r10 + 1 && d11.revision === d10.revision + 1 && t11.caption.style.color === '#FF3366' && !t11.caption.cueStyles && ownGone && differ(still0.n, still3.n) > 0 && differ(still1.s, still3.s) === 0,
      { revisions: [r10, d10.revision, d11.revision], track: t11.caption.style.color, cueStyles: t11.caption.cueStyles ?? null, ownGone, neighbourDiff: differ(still0.n, still3.n), styledVsOwn: differ(still1.s, still3.s) });
    await page.screenshot({ path: path.join(artDir, 'caption-own-style.png') });
    check('no page errors in the caption rows', errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
    await s.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows: { name: string; ok: boolean }[] = [];
  runCaptionSelectUi((name, ok, detail) => { rows.push({ name, ok }); console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail !== undefined ? `  ${JSON.stringify(detail)}` : ''}`); })
    .then(() => { const bad = rows.filter((r) => !r.ok).length; console.log(`\n${rows.length - bad}/${rows.length} caption rows passed`); if (bad) process.exitCode = 1; })
    .catch((e) => { console.error(e); process.exit(1); });
}
