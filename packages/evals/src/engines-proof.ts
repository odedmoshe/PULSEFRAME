/**
 * proof:engines — «מנועים» end to end (wave 8 engines, round 1). Written by W2 from the CONTRACT ONLY (core engineContract.ts, server
 * engines/contract.ts, the REST routes and the MCP tools; engines-plan.md §5 as corrected by engines-verify.md C1–C18 and the cut list):
 * fixtures made by ffmpeg at proof time, small, deleted after; the labelled stand-in packages/evals/fixtures/engines/standin.py is W1's,
 * and the stand-in scripts below (STANDIN) follow its documented action list — the integrator aligns their spelling with W1's script.
 * Until ENGINE_BUILT.runner and ENGINE_BUILT.routes it prints every check as todo and exits 2 (blocked: not built). Needs `pnpm build`.
 * No model is called (paid or not). Exit 0 = every check passed or was skipped as said; 1 = a check failed; 2 = blocked.
 * The server starts on port 0 with PF_ENGINES_TEST=1 and PF_ENGINES_DIR under a folder whose path holds a space and Hebrew letters.
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/engines-proof.json; the stills of checks 2, 4 and 19 are
 * written for the integrator to look at (nothing is claimed about how they look).
 * Never downloads anything: check 22 (yt-dlp) runs only when PF_YTDLP_PATH names a binary, and is reported as skipped otherwise.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import { archiveLibraryPlan, collectCredits, ENGINE_BUILT, timingRelations, type EngineJobReport, type LibraryRecord } from '@pulseframe/core';
import { settleImports } from './settle-understand.ts';

export const ENGINES_PROOF_CHECKS = [
  '1 list_engines: ffmpeg ready with its version and a 64-hex digest of the binary that runs (absolute path); yt-dlp not_installed with where the editor looks (unless PF_YTDLP_PATH); manim/blender/remotion/hyperframes planned; test.stand-in labelled «מנוע בדיקה — לא אמיתי» and present only with PF_ENGINES_TEST=1',
  '2 graph mode showwaves over the fixture\'s sound (recipe engines.waveform) → succeeded; VP9 with hasAlpha, frames = expect.frames, not empty; three stills written',
  '3 then.place as an AGENT credential (open mode) → one new transaction committed as that agent; undo removes asset, track and clip; redo restores them byte-identically',
  '4 the ASS recipe with a Hebrew ASS file and {font: Heebo} staged into fonts/ (ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts) → non-empty pixels in the text box region; the run folder path held Hebrew and a space',
  '5 argv mode hqdn3d copy (recipe engines.denoise) with then.replaceClipId on a camera clip with linked sound → the picture clip shows the new file, same place and length; its sound clip follows when the output has sound (C2)',
  '6 a command that exits 1 → failed engine_exit with the last 20 log lines; the log blob kept 7 days; nothing imported; revision unchanged',
  '7 declared output missing → engine_output_missing; junk bytes as .mp4 → engine_output_invalid; a fully transparent video → engine_output_empty; an opaque all-black plate and digital silence SUCCEED with engine_black / engine_silent and their numbers (C12)',
  '8 the stand-in sleeps 30 s with seconds 5 → engine_timeout within 8 s; its grandchild pid is gone (/proc/<pid>); pid and start time were in pid.json and the job row (C5)',
  '9 cancel during a run (REST /jobs/:id/cancel and MCP cancel_job) → canceled; process group gone; in/ out/ tmp/ home/ fonts/ removed; log kept; capabilities.cancel never called (C14c)',
  '10 environment: the stand-in\'s printed environment has no PF_ name and no token value; HOME/TMP/APPDATA inside the run folder; XDG_CACHE_HOME in the persistent cache (C10)',
  '11 the stand-in overwrites in/src.mp4 → the source blob\'s sha256 is unchanged (inputs are copies)',
  '12 a server restart during a run → engine_restarted; no process left (the recorded pid with its start time is killed); not re-run',
  '13 re-make: GET recipe, change the colour in the graph, run with then.replaceAssetId → both clips that showed the old file (one in a second sequence, one a camera clip with linked sound) show the new; one undo restores both',
  '14 made from (C1): showwaves over a synthetic library-recorded NC sound → the credit line and the non-commercial mark appear; a shared archive leaves the engine copy out; a cut by the recording\'s times names it untimed_copy',
  '15 input copies deleted on success (C6): the run folder holds only the log until it is stored; EXDEV (another drive) handled by copy-while-hashing into the data tmp then putBlob (unit test, named here)',
  '16 output and log routes (C14d): never text/html or SVG; nosniff; json as an attachment; a .html output declared as video answers application/octet-stream as an attachment',
  '17 guarded mode: an agent credential is refused 403 engines_guarded on run, link and apply; the owner runs; open mode: the agent runs and places, and the history entry\'s actor is the agent',
  '18 a strobing graph (black/white each frame) → succeeded with engine_flash and its rates over black and over white',
  '19 view_engine_run returns the report, the last log lines (which include the substituted argv) and the stills as images to the submitter; 403 engine_not_yours to another agent in guarded mode',
  '20 scan warnings: an argv naming /etc/hostname, a ../../blobs path, C:/x and a graph with movie= produce engine_path / engine_scan warnings with offsets and still run (C15)',
  '21 an argv output with variable frame rate is conformed inside the job before success (engine_conformed) or fails engine_output_needs_conform with the reasons (C13)',
  '22 yt-dlp (only with PF_YTDLP_PATH): detected version and digest; a link to 127.0.0.1 refused engine_link_address; NO network download is made by the proof',
  '23 script mode: the labelled stand-in writes its declared outputs through the same runner; extra files → engine_extra_files, not imported',
] as const;

/**
 * Scripts of the labelled stand-in (script mode; W1's packages/evals/fixtures/engines/standin.py reads a JSON list of actions, each an
 * object keyed by its action: {copy: [from, to]}, {junk: path, bytes}, {json: path, value}, {overwrite: path}, {env: true},
 * {grandchild: seconds, pidfile}, {sleep: seconds}). The runner writes pid.json ({ pid, startTime }); the grandchild's pid goes to
 * out/grandchild.pid.
 */
export const STANDIN = {
  writeOutputs: (copies: Record<string, string>, extra: Record<string, string> = {}) => JSON.stringify([...Object.entries(copies).map(([to, from]) => ({ copy: [from, to] })), ...Object.entries(extra).map(([to, text]) => ({ junk: to, bytes: Math.max(10, Buffer.byteLength(text)) }))]),
  sleep: (seconds: number) => JSON.stringify([{ grandchild: seconds * 2, pidfile: 'out/grandchild.pid' }, { sleep: seconds }]),
  printEnv: () => JSON.stringify([{ env: true }, { json: 'out/o.json', value: {} }]),
  overwriteInput: (input: string) => JSON.stringify([{ overwrite: input }, { json: 'out/o.json', value: {} }]),
};

if (import.meta.url === `file://${process.argv[1]}`) await main();

async function main() {
  const built = ENGINE_BUILT.runner && ENGINE_BUILT.routes;
  if (!built) {
    for (const c of ENGINES_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:engines — blocked: the runner and the routes are not built in this build (${ENGINES_PROOF_CHECKS.length} checks named; runner ${ENGINE_BUILT.runner}, routes ${ENGINE_BUILT.routes})`);
    process.exit(2);
  }
  const root = path.resolve(import.meta.dirname, '../../..');
  const { startServer } = await import('@pulseframe/server');
  const { jobPins } = await import('../../../apps/server/src/storage.ts');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-engines-proof-'));
  const enginesDir = path.join(work, 'data', 'מנועים עם רווח'); // a space and Hebrew letters in the run folder path (check 4)
  const evidence = path.join(root, 'docs/evidence/engines-proof');
  fs.mkdirSync(evidence, { recursive: true });
  const R = { num: 30, den: 1 }, W = 320, H = 180, f = (n: number) => T.frameTime(n, R);
  const results: { check: string; pass: boolean | 'skipped'; numbers: Record<string, unknown> }[] = [];
  const ytDlp = process.env.PF_YTDLP_PATH ? path.resolve(process.env.PF_YTDLP_PATH) : null;
  // this proof checks the open mode (the product default; checks 3, 5, 13, 19 run agents) and switches to guarded itself where a check
  // names it (17, 19): it sets its mode like proof:autonomy, over proof-mode.ts's guarded default
  process.env.PF_MODE = 'open';
  let s = await startServer({ port: 0, dataDir: path.join(work, 'data'), enginesDir, enginesTest: true, ytDlpPath: ytDlp });
  const OWNER = { actor: 'user:local', kind: 'user' as const, scopes: ['observe', 'edit'] as ('observe' | 'edit')[] };
  type Who = Record<string, string>;
  let owner: Who = {};
  const login = () => { owner = { origin: s.url, cookie: s.auth.issueSession(new Request(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner } })).split(';')[0]!, connection: 'close' }; };
  login();
  const bearer = (t: string): Who => ({ authorization: `Bearer ${t}`, connection: 'close' });
  const grant = (name: string) => bearer(s.governance.createGrant({ name, mode: 'edit' }, OWNER).token);
  let agentA = grant('proof-a'), agentB = grant('proof-b');
  const call = async (who: Who, method: string, p: string, body?: unknown) => {
    const r = await fetch(`${s.url}/api/v1${p}`, { method, headers: { ...who, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const bytes = Buffer.from(await r.arrayBuffer());
    const ct = r.headers.get('content-type') ?? '';
    return { status: r.status, headers: r.headers, raw: bytes, body: ct.includes('json') && !r.headers.get('content-disposition') ? JSON.parse(bytes.toString()) : null } as { status: number; headers: Headers; raw: Buffer; body: any };
  };
  let rpcId = 0;
  const rpc = async (who: Who, name: string, args: Record<string, unknown>) => {
    const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { ...who, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }) });
    const text = await r.text();
    return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text).result as { isError?: boolean; content: { type: string; text?: string; data?: string }[] };
  };
  const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 30 });
  const sha = (b: Buffer) => `sha256:${createHash('sha256').update(b).digest('hex')}`;
  const record = (check: string, pass: boolean | 'skipped', numbers: Record<string, unknown> = {}) => { results.push({ check, pass, numbers }); console.log(`${pass === true ? 'PASS' : pass === 'skipped' ? 'SKIP' : 'FAIL'} ${check.slice(0, 90)} ${JSON.stringify(numbers).slice(0, 900)}`); };
  const guard = async (check: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { record(check, false, { error: String((e as Error)?.stack ?? e).slice(0, 600) }); } };
  const newProject = async (name: string) => (await call(owner, 'POST', '/projects', { name, width: W, height: H, frameRate: R })).body.project.id as string;
  const doc = async (pid: string) => (await call(owner, 'GET', `/projects/${pid}`)).body.project;
  const upload = async (pid: string, file: string) => {
    const r = await fetch(`${s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...owner, 'x-filename': encodeURIComponent(path.basename(file)) }, body: fs.readFileSync(file) }); await settleImports({ origin: s.url, headers: owner }, pid);
    const b = (await r.json()) as { assetId?: string };
    if (!b.assetId) throw new Error(`upload ${file}: ${r.status} ${JSON.stringify(b).slice(0, 300)}`);
    return b.assetId;
  };
  const TERMINAL = new Set(['succeeded', 'failed', 'canceled']);
  const wait = async (who: Who, pid: string, jobId: string, limitMs = 120_000, until?: (r: EngineJobReport) => boolean) => {
    const end = Date.now() + limitMs;
    for (;;) {
      const r = await call(who, 'GET', `/projects/${pid}/engines/runs/${jobId}`);
      if (r.status !== 200) throw new Error(`report ${jobId}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
      const rep = r.body as EngineJobReport;
      if (until ? until(rep) : TERMINAL.has(rep.status)) return rep;
      if (Date.now() > end) throw new Error(`run ${jobId} did not finish in ${limitMs} ms (stage ${rep.stage}, status ${rep.status})`);
      await new Promise((ok) => setTimeout(ok, 200));
    }
  };
  const runDone = async (who: Who, pid: string, body: Record<string, unknown>, limitMs?: number) => {
    const sub = await call(who, 'POST', `/projects/${pid}/engines/runs`, body);
    if (sub.status !== 202) return { sub, rep: null as EngineJobReport | null, jobId: '' };
    return { sub, jobId: sub.body.jobId as string, rep: await wait(who, pid, sub.body.jobId, limitMs) };
  };
  const whys = (rep: EngineJobReport | null) => (rep?.warnings ?? []).map((w) => w.why);
  const runFolder = (jobId: string) => path.join(enginesDir, 'runs', jobId);
  const alive = (pid: number) => fs.existsSync(`/proc/${pid}`) && !/\) Z /.test((() => { try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); } catch { return ') Z '; } })());
  // the revision is beside the document in GET /projects/:id ({ project, revision }), not inside it
  const revisionOf = async (pid: string) => (await call(owner, 'GET', `/projects/${pid}`)).body.revision as number;
  const decodeRgba = (file: string, w: number, h: number) => { const b = ff(['-c:v', 'libvpx-vp9', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']); return { n: b.length / (w * h * 4), frame: (k: number) => b.subarray(k * w * h * 4, (k + 1) * w * h * 4) }; };
  const opaquePixels = (fr: Buffer) => { let n = 0; for (let i = 3; i < fr.length; i += 4) if (fr[i]! > 128) n++; return n; };
  const saveStills = async (who: Who, pid: string, jobId: string, name: string, tag: string) => {
    const out: string[] = [];
    for (const k of [0, 1, 2]) { const r = await call(who, 'GET', `/projects/${pid}/engines/runs/${jobId}/output/${name}/still/${k}`); if (r.status === 200) { const p = path.join(evidence, `${tag}-${k}.png`); fs.writeFileSync(p, r.raw); out.push(path.relative(root, p)); } }
    return out;
  };

  // ---------------------------------------------------------------- synthetic fixtures (deleted with `work`)
  const fx = path.join(work, 'fixtures');
  fs.mkdirSync(fx, { recursive: true });
  const soundFile = path.join(fx, 'tone.wav'), cameraFile = path.join(fx, 'camera.mp4'), songFile = path.join(fx, 'song.wav');
  ff(['-f', 'lavfi', '-i', 'sine=f=330:d=2', '-c:a', 'pcm_s16le', soundFile]);
  ff(['-f', 'lavfi', '-i', `testsrc=s=${W}x${H}:r=30:d=2`, '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', cameraFile]);
  ff(['-f', 'lavfi', '-i', 'sine=f=523:d=2', '-c:a', 'pcm_s16le', songFile]);
  const ASS = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Heebo,28,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1', '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', 'Dialogue: 0,0:00:00.00,0:00:01.50,Default,,0,0,0,,שלום לכולם — טיול 2026', ''].join('\n');

  try {
    const pid = await newProject('engines proof');
    const sound = await upload(pid, soundFile), camera = await upload(pid, cameraFile);

    await guard(ENGINES_PROOF_CHECKS[0], async () => {
      const r = await call(owner, 'GET', '/engines');
      const by = Object.fromEntries((r.body.engines as { id: string; state: string; version?: string; sha256?: string; path?: string; looksAt?: string; title: { he: string } }[]).map((e) => [e.id, e]));
      const ffm = by.ffmpeg, y = by['yt-dlp'], st = by['test.stand-in'];
      const ok = ffm?.state === 'ready' && !!ffm.version && /^(sha256:)?[0-9a-f]{64}$/.test(ffm.sha256 ?? '') && path.isAbsolute(ffm.path ?? '')
        && (ytDlp ? !!y : y?.state === 'not_installed' && !!y.looksAt)
        && ['manim', 'blender', 'remotion', 'hyperframes'].every((id) => by[id]?.state === 'planned') && st?.title.he === 'מנוע בדיקה — לא אמיתי';
      record(ENGINES_PROOF_CHECKS[0], ok, { ffmpeg: ffm && { state: ffm.state, version: ffm.version, path: ffm.path, sha256: ffm.sha256 }, ytDlp: y && { state: y.state, looksAt: y.looksAt }, standIn: st?.state });
    });

    let waveJob = '', waveRep: EngineJobReport | null = null;
    await guard(ENGINES_PROOF_CHECKS[1], async () => {
      const { sub, rep, jobId } = await runDone(owner, pid, { recipe: { id: 'engines.waveform', values: { colour: '#33CCFF', height: '90' } }, inputs: { sound: { assetId: sound } } });
      waveJob = jobId; waveRep = rep;
      const out = rep?.outputs?.find((o) => o.name === 'wave');
      const meta = (out?.meta ?? {}) as { frames?: number; hasAlpha?: boolean; alpha?: boolean };
      const stills = rep?.status === 'succeeded' ? await saveStills(owner, pid, jobId, 'wave', 'check2-wave') : [];
      record(ENGINES_PROOF_CHECKS[1], rep?.status === 'succeeded' && !!out && stills.length === 3 && !whys(rep).includes('engine_black'), { submit: sub.status, status: rep?.status, failure: rep?.failure?.why, meta, warnings: whys(rep), stills, seconds: rep?.seconds, note: 'stills written for the integrator to look at; nobody has looked at them' });
    });

    await guard(ENGINES_PROOF_CHECKS[2], async () => {
      if (!waveRep || waveRep.status !== 'succeeded') throw new Error('check 2 did not succeed');
      const r0 = await revisionOf(pid);
      const a = await call(owner, 'POST', `/projects/${pid}/engines/runs/${waveJob}/apply`, { then: { place: { start: f(15) } } }); // owner applies check 2's run
      // an AGENT runs and places its own (open mode)
      const ag = await runDone(agentA, pid, { recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: sound } }, then: { place: { start: f(0) } } });
      const rep = ag.jobId ? await wait(agentA, pid, ag.jobId, 60_000, (x) => x.autoApply?.status === 'applied' || x.autoApply?.status === 'refused' || x.status === 'failed') : null;
      const hist = (await call(owner, 'GET', `/projects/${pid}/history?since=${r0}`)).body.events as { actor: string; ops: string[]; revision: number }[];
      const mine = hist.filter((e) => e.ops.includes('apply_engine_result'));
      const before = JSON.stringify((await doc(pid)).assets);
      const u = await call(agentA, 'POST', `/projects/${pid}/undo`, {});
      const afterUndo = await doc(pid);
      const r = await call(agentA, 'POST', `/projects/${pid}/redo`, {});
      const afterRedo = await doc(pid);
      const ok = a.status === 200 && rep?.autoApply?.status === 'applied' && mine.length === 2 && mine.at(-1)!.actor.startsWith('agent:') && u.status === 200 && r.status === 200
        && Object.keys(afterUndo.assets).length === Object.keys(JSON.parse(before)).length - 1 && JSON.stringify(afterRedo.assets) === before;
      record(ENGINES_PROOF_CHECKS[2], ok, { ownerApply: a.status, agentRun: rep?.status, autoApply: rep?.autoApply, transactions: mine.map((e) => e.actor), history: (hist ?? []).map((e) => [e.revision, e.actor, e.ops]), undo: u.status, redo: r.status });
    });

    await guard(ENGINES_PROOF_CHECKS[3], async () => {
      const { rep, jobId } = await runDone(owner, pid, { recipe: { id: 'engines.ass', values: { font: 'Heebo' } }, text: ASS });
      let opaque = 0, inBox = 0;
      if (rep?.status === 'succeeded') {
        const o = await call(owner, 'GET', `/projects/${pid}/engines/runs/${jobId}/output/captions`);
        const file = path.join(work, 'captions.webm'); fs.writeFileSync(file, o.raw);
        const fr = decodeRgba(file, W, H).frame(10);
        opaque = opaquePixels(fr);
        for (let y = Math.floor(H * 0.6); y < H; y++) for (let x = 0; x < W; x++) if (fr[(y * W + x) * 4 + 3]! > 128) inBox++;
      }
      const stills = rep?.status === 'succeeded' ? await saveStills(owner, pid, jobId, 'captions', 'check4-ass') : [];
      record(ENGINES_PROOF_CHECKS[3], rep?.status === 'succeeded' && inBox > 0 && enginesDir.includes(' ') && /[א-ת]/.test(enginesDir), { status: rep?.status, failure: rep?.failure, opaquePixelsFrame10: opaque, opaqueInLowerBox: inBox, runFolderPath: enginesDir, stills, note: 'numbers only: whether the letters are shaped right is for a person to look at' });
    });

    // a camera clip with linked sound in the main sequence, and the same file in a second sequence (checks 5 and 13)
    const placed = await call(owner, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: camera, start: f(0), duration: f(45), withLinkedAudio: true } }, { op: 'add_sequence', args: { name: 'second' } }] });
    const camClip = placed.body.results[0].output as { clipId: string; audioClipId: string };
    const seq2 = placed.body.results[1].output.sequenceId as string;
    const placed2 = await call(owner, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { sequenceId: seq2, assetId: camera, start: f(0), duration: f(30), withLinkedAudio: true } }] });
    const seqClip = placed2.body.results[0].output as { clipId: string; audioClipId: string };
    const clipOf = (d: any, id: string) => Object.values(d.sequences).flatMap((sq: any) => sq.tracks.flatMap((t: any) => t.clips)).find((c: any) => c.id === id) as any;

    let denoiseAsset = '';
    await guard(ENGINES_PROOF_CHECKS[4], async () => {
      const before = clipOf(await doc(pid), camClip.clipId);
      const { rep, jobId } = await runDone(owner, pid, { recipe: { id: 'engines.denoise', values: { strength: '4' } }, inputs: { clip: { assetId: camera } }, then: { replaceClipId: camClip.clipId } });
      const done = rep?.status === 'succeeded' ? await wait(owner, pid, jobId, 30_000, (x) => x.autoApply?.status !== 'waiting') : rep;
      const d = await doc(pid);
      const pic = clipOf(d, camClip.clipId), snd = clipOf(d, camClip.audioClipId);
      denoiseAsset = pic?.assetId ?? '';
      const ok = done?.autoApply?.status === 'applied' && pic.assetId !== camera && T.eq(pic.start, before.start) && T.eq(pic.duration, before.duration) && snd.assetId === pic.assetId && !!pic.linkGroupId && pic.linkGroupId === snd.linkGroupId;
      record(ENGINES_PROOF_CHECKS[4], ok, { status: rep?.status, failure: rep?.failure?.why, autoApply: done?.autoApply, pictureAsset: pic?.assetId, soundAsset: snd?.assetId, linked: pic?.linkGroupId === snd?.linkGroupId });
    });

    await guard(ENGINES_PROOF_CHECKS[5], async () => {
      const r0 = await revisionOf(pid);
      const { rep, jobId } = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:src}', '-f', 'nosuchformat', '{out:o}'], inputs: { src: { assetId: sound } }, outputs: [{ name: 'o', kind: 'audio', ext: 'wav' }], name: 'exit 1' });
      const row = s.store.getJob(jobId);
      const pinned = jobPins({ type: row.type, status: row.status, output: row.output === null ? null : JSON.stringify(row.output), error: row.error === null ? null : JSON.stringify(row.error), updated_at: row.updatedAt }, Date.now());
      const tail = rep?.failure?.logTail ?? [];
      record(ENGINES_PROOF_CHECKS[5], rep?.status === 'failed' && rep.failure?.why === 'engine_exit' && tail.length > 0 && tail.length <= 20 && !!rep.logSha256 && pinned && (await revisionOf(pid)) === r0, { failure: rep?.failure?.why, tailLines: tail.length, logSha256: rep?.logSha256, pinned, revisionUnchanged: (await revisionOf(pid)) === r0 });
    });

    await guard(ENGINES_PROOF_CHECKS[6], async () => {
      const out: Record<string, unknown> = {};
      const missing = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:src}', '-t', '0.5', 'out/other.wav'], inputs: { src: { assetId: sound } }, outputs: [{ name: 'o', kind: 'audio', ext: 'wav' }], name: 'missing' });
      out.missing = missing.rep?.failure?.why;
      const junk = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'argv', args: ['-f', 'lavfi', '-i', 'anullsrc=d=0.2', '-f', 'u8', '-c:a', 'pcm_u8', '{out:o}'], outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'junk' });
      out.junk = junk.rep?.failure?.why;
      const empty = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'graph', script: `color=c=black@0.0:s=${W}x${H}:r=30,trim=end_frame=10,format=yuva420p[o]`, outputs: [{ name: 'o', kind: 'video', ext: 'webm', expect: { alpha: true } }], name: 'empty' });
      out.empty = empty.rep?.failure?.why;
      const black = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'graph', script: `color=c=black:s=${W}x${H}:r=30,trim=end_frame=10[o]`, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'black' });
      out.black = { status: black.rep?.status, warnings: black.rep?.warnings };
      const silent = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'graph', script: 'anullsrc=r=48000:cl=stereo,atrim=duration=0.5[o]', outputs: [{ name: 'o', kind: 'audio', ext: 'wav' }], name: 'silent' });
      out.silent = { status: silent.rep?.status, warnings: silent.rep?.warnings };
      record(ENGINES_PROOF_CHECKS[6], out.missing === 'engine_output_missing' && out.junk === 'engine_output_invalid' && out.empty === 'engine_output_empty' && black.rep?.status === 'succeeded' && whys(black.rep).includes('engine_black') && silent.rep?.status === 'succeeded' && whys(silent.rep).includes('engine_silent'), out);
    });

    await guard(ENGINES_PROOF_CHECKS[7], async () => {
      const t0 = Date.now();
      const sub = await call(owner, 'POST', `/projects/${pid}/engines/runs`, { engine: 'test.stand-in', mode: 'script', script: STANDIN.sleep(30), seconds: 5, outputs: [{ name: 'o', kind: 'json', ext: 'json' }], name: 'sleep' });
      let pidJson: { pid?: number; startTime?: unknown } | null = null;
      if (sub.status === 202) { for (let i = 0; i < 40 && !pidJson; i++) { try { pidJson = JSON.parse(fs.readFileSync(path.join(runFolder(sub.body.jobId), 'pid.json'), 'utf8')); } catch { await new Promise((ok) => setTimeout(ok, 100)); } } }
      const gpFile = sub.status === 202 ? path.join(runFolder(sub.body.jobId), 'out', 'grandchild.pid') : '';
      let grandchild = 0; for (let i = 0; i < 30 && !grandchild; i++) { try { grandchild = Number(fs.readFileSync(gpFile, 'utf8').trim()); } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
      const rep = sub.status === 202 ? await wait(owner, pid, sub.body.jobId, 20_000) : null;
      const ms = Date.now() - t0;
      const row = sub.status === 202 ? s.store.getJob(sub.body.jobId) : null;
      const inRow = JSON.stringify(row?.output ?? row?.input ?? {}).includes(String(pidJson?.pid ?? 'none'));
      record(ENGINES_PROOF_CHECKS[7], rep?.failure?.why === 'engine_timeout' && ms < 8_000 + 1_000 && !!pidJson?.pid && pidJson.startTime !== undefined && (grandchild === 0 ? false : !alive(grandchild)), { failure: rep?.failure?.why, ms, pidJson, grandchild, grandchildAlive: grandchild ? alive(grandchild) : null, pidInJobRow: inRow, note: 'one timing sample on this machine' });
    });

    await guard(ENGINES_PROOF_CHECKS[8], async () => {
      const out: Record<string, unknown> = {};
      let ok = true;
      for (const how of ['rest', 'mcp'] as const) {
        const sub = await call(owner, 'POST', `/projects/${pid}/engines/runs`, { engine: 'test.stand-in', mode: 'script', script: STANDIN.sleep(20), seconds: 60, outputs: [{ name: 'o', kind: 'json', ext: 'json' }], name: `cancel ${how}` });
        const jobId = sub.body?.jobId as string;
        await wait(owner, pid, jobId, 10_000, (x) => x.status === 'running');
        const folder = runFolder(jobId);
        let pidNum = 0; try { pidNum = Number(JSON.parse(fs.readFileSync(path.join(folder, 'pid.json'), 'utf8')).pid); } catch { /* none */ }
        if (how === 'rest') await call(owner, 'POST', `/jobs/${jobId}/cancel`, {}); else await rpc(owner, 'cancel_job', { jobId });
        const rep = await wait(owner, pid, jobId, 15_000);
        const left = ['in', 'out', 'tmp', 'home', 'fonts'].filter((d) => fs.existsSync(path.join(folder, d)));
        out[how] = { status: rep.status, groupGone: pidNum ? !alive(pidNum) : null, foldersLeft: left, logKept: !!rep.logSha256 };
        ok &&= rep.status === 'canceled' && left.length === 0 && (pidNum ? !alive(pidNum) : false) && !!rep.logSha256;
      }
      record(ENGINES_PROOF_CHECKS[8], ok, { ...out, capabilitiesCancel: 'never reached: apps/server/src/enginesContracts.test.ts C14c (the proof server exposes no capabilities handle)' });
    });

    await guard(ENGINES_PROOF_CHECKS[9], async () => {
      const { rep, jobId } = await runDone(owner, pid, { engine: 'test.stand-in', mode: 'script', script: STANDIN.printEnv(), outputs: [{ name: 'o', kind: 'json', ext: 'json' }], name: 'env' });
      const log = (await call(owner, 'GET', `/projects/${pid}/engines/runs/${jobId}/log`)).raw.toString('utf8');
      const env = Object.fromEntries(log.split('\n').map((l) => l.replace(/^\[(out|err)\] /, '')).filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
      const secrets = [s.auth.tokens.owner, s.auth.tokens.agent, s.auth.tokens.observer].filter(Boolean);
      // INTENDED CHANGE 626c910 (2026-12-02): the engine log download replaces this machine's folders with placeholders, so the
      // data folder reads `<data>` there. The placeholder is put back before the path checks, which are unchanged (stale proof
      // step fixed in the final pass, 2026-12-03); the log must also no longer hold the absolute data folder.
      const dataDir = path.join(work, 'data');
      const real = (v: string) => (v.startsWith('<data>') ? dataDir + v.slice('<data>'.length) : v);
      const inside = (k: string) => typeof env[k] === 'string' && path.resolve(real(env[k]!)).startsWith(runFolder(jobId));
      const ok = rep?.status === 'succeeded' && Object.keys(env).length > 0 && !Object.keys(env).some((k) => k.startsWith('PF_')) && !secrets.some((t) => log.includes(t)) && !log.includes(dataDir)
        && inside('HOME') && (inside('TMP') || inside('TMPDIR')) && typeof env.XDG_CACHE_HOME === 'string' && path.resolve(real(env.XDG_CACHE_HOME!)).startsWith(path.join(enginesDir, 'cache'));
      record(ENGINES_PROOF_CHECKS[9], ok, { status: rep?.status, names: Object.keys(env).sort(), HOME: env.HOME, XDG_CACHE_HOME: env.XDG_CACHE_HOME });
    });

    await guard(ENGINES_PROOF_CHECKS[10], async () => {
      const blob = s.store.blobPath((await doc(pid)).assets[camera].contentHash);
      const before = sha(fs.readFileSync(blob));
      const { rep } = await runDone(owner, pid, { engine: 'test.stand-in', mode: 'script', script: STANDIN.overwriteInput('in/src.mp4'), inputs: { src: { assetId: camera } }, outputs: [{ name: 'o', kind: 'json', ext: 'json' }], name: 'overwrite' });
      const after = sha(fs.readFileSync(blob));
      record(ENGINES_PROOF_CHECKS[10], before === after && rep !== null, { status: rep?.status, before, after });
    });

    await guard(ENGINES_PROOF_CHECKS[11], async () => {
      const sub = await call(owner, 'POST', `/projects/${pid}/engines/runs`, { engine: 'test.stand-in', mode: 'script', script: STANDIN.sleep(30), seconds: 120, outputs: [{ name: 'o', kind: 'json', ext: 'json' }], name: 'restart' });
      const jobId = sub.body.jobId as string;
      await wait(owner, pid, jobId, 10_000, (x) => x.status === 'running');
      let pidNum = 0; for (let i = 0; i < 30 && !pidNum; i++) { try { pidNum = Number(JSON.parse(fs.readFileSync(path.join(runFolder(jobId), 'pid.json'), 'utf8')).pid); } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
      await s.close();
      s = await startServer({ port: 0, dataDir: path.join(work, 'data'), enginesDir, enginesTest: true, ytDlpPath: ytDlp });
      login(); agentA = grant('proof-a2'); agentB = grant('proof-b2');
      const rep = await wait(owner, pid, jobId, 20_000);
      await new Promise((ok) => setTimeout(ok, 1_500));
      const again = (s.store.getJob(jobId).attempt ?? 0);
      record(ENGINES_PROOF_CHECKS[11], rep.status === 'failed' && rep.failure?.why === 'engine_restarted' && pidNum > 0 && !alive(pidNum), { status: rep.status, failure: rep.failure?.why, pid: pidNum, alive: pidNum ? alive(pidNum) : null, attempt: again });
    });

    await guard(ENGINES_PROOF_CHECKS[12], async () => {
      if (!waveRep) throw new Error('no waveform result from check 2');
      const d = await doc(pid);
      const waveAsset = Object.values(d.assets as Record<string, any>).find((a) => a.provenance?.engine?.recipe?.id === 'engines.waveform')!;
      const rec = await call(owner, 'GET', `/projects/${pid}/engines/assets/${waveAsset.id}/recipe`);
      const req = rec.body.request;
      req.script = String(req.script).replace(/colors=0x[0-9A-F]{6}/, 'colors=0xFF3366');
      delete req.recipe;
      // both clips that show the denoised camera file (main sequence with linked sound, and the second sequence once replaced) take the re-make
      await call(owner, 'POST', `/projects/${pid}/transactions`, { ops: [{ op: 'replace_clip_media', args: { clipId: seqClip.clipId, assetId: denoiseAsset, linked: 'follow' } }] });
      const before = await doc(pid);
      const reDenoise = await call(owner, 'GET', `/projects/${pid}/engines/assets/${denoiseAsset}/recipe`);
      const r2 = reDenoise.body.request;
      r2.args = (r2.args as string[]).map((a: string) => a.replace(/^hqdn3d=.*/, 'hqdn3d=8'));
      delete r2.recipe;
      const { rep, jobId } = await runDone(owner, pid, { ...r2, then: { replaceAssetId: denoiseAsset } });
      const done = rep?.status === 'succeeded' ? await wait(owner, pid, jobId, 30_000, (x) => x.autoApply?.status !== 'waiting') : rep;
      const after = await doc(pid);
      const ids = [camClip.clipId, camClip.audioClipId, seqClip.clipId];
      const changed = ids.every((id) => clipOf(after, id).assetId !== denoiseAsset);
      await call(owner, 'POST', `/projects/${pid}/undo`, {});
      const undone = await doc(pid);
      const restored = ids.every((id) => clipOf(undone, id).assetId === clipOf(before, id).assetId);
      const colourRun = await runDone(owner, pid, { ...req, then: { library: true } });
      record(ENGINES_PROOF_CHECKS[12], rec.status === 200 && done?.autoApply?.status === 'applied' && changed && restored && colourRun.rep?.status === 'succeeded', { recipe: rec.status, missingInputs: rec.body.missingInputs, remake: rep?.status, autoApply: done?.autoApply, allChanged: changed, oneUndoRestored: restored, colourRemake: colourRun.rep?.status });
    });

    await guard(ENGINES_PROOF_CHECKS[13], async () => {
      // a synthetic library-recorded NC song: its bytes stored by the server's own blob store, then the record committed (labelled fixture)
      const bytes = fs.readFileSync(songFile);
      const tmp = path.join(s.store.tmpDir, `proof-song-${Date.now()}`); fs.mkdirSync(s.store.tmpDir, { recursive: true }); fs.writeFileSync(tmp, bytes);
      s.store.putBlob(sha(bytes), tmp, bytes.length, 'audio/wav');
      const NC: LibraryRecord = { itemId: 'proof-nc/song.wav', sourceId: 'proof-nc', kind: 'music', title: 'Proof song', sourceSha256: sha(bytes).slice(7), ledger: { item: 'proof-nc' }, licence: { id: 'CC-BY-NC-4.0' }, credit: { text: 'Proof song by Nobody, CC BY-NC 4.0', placement: 'description' }, flags: { nonCommercial: true, diskOnly: true } }; // an NC record is disk-only too (core libraryRecordIssues)
      const c = s.store.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: { kind: 'audio', name: 'song.wav', contentHash: sha(bytes), byteSize: bytes.length, container: 'wav', mimeType: 'audio/wav', duration: T.rt(2, 1), audio: { sampleRate: 44100, channels: 1, codec: 'pcm_s16le' }, provenance: { origin: 'upload', importedAt: new Date().toISOString(), importedBy: 'user:local', library: NC } } } }] });
      const songId = c.results![0]!.output!.assetId as string;
      const { rep, jobId } = await runDone(owner, pid, { recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: songId } } });
      const ap = rep?.status === 'succeeded' ? await call(owner, 'POST', `/projects/${pid}/engines/runs/${jobId}/apply`, { then: { place: { start: f(60) } } }) : null;
      const waveId = ap?.body?.output?.primaryAssetId as string;
      const d = s.store.getProject(pid).doc;
      const credits = collectCredits(d);
      const plan = archiveLibraryPlan(d);
      const rel = waveId ? timingRelations(d, songId)(waveId) : null;
      record(ENGINES_PROOF_CHECKS[13], !!waveId && credits.lines.some((l) => l.text === NC.credit!.text) && credits.nonCommercial.some((n) => n.assetId === songId) && plan.omitted.some((o) => o.assetId === waveId) && rel?.kind === 'untimed',
        { status: rep?.status, credits: credits.lines.map((l) => l.text), nonCommercial: credits.nonCommercial.map((n) => n.assetId), archiveOmits: plan.omitted.map((o) => o.assetId), relation: rel });
    });

    await guard(ENGINES_PROOF_CHECKS[14], async () => {
      const ok = waveJob && fs.existsSync(runFolder(waveJob)) ? ['in', 'out', 'tmp', 'home', 'fonts'].every((d) => !fs.existsSync(path.join(runFolder(waveJob), d))) : !fs.existsSync(runFolder(waveJob));
      record(ENGINES_PROOF_CHECKS[14], !!waveJob && ok, { runFolder: fs.existsSync(runFolder(waveJob)) ? fs.readdirSync(runFolder(waveJob)) : 'removed', exdev: 'unit test of W1 (injected rename that throws EXDEV), named here' });
    });

    await guard(ENGINES_PROOF_CHECKS[15], async () => {
      const { rep, jobId } = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'argv', args: ['-f', 'lavfi', '-i', `testsrc=s=${W}x${H}:r=30:d=0.5`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '{out:page}'], outputs: [{ name: 'page', kind: 'video', ext: 'html' }], name: 'html' });
      const o = rep?.status === 'succeeded' ? await call(owner, 'GET', `/projects/${pid}/engines/runs/${jobId}/output/page`) : null;
      const log = await call(owner, 'GET', `/projects/${pid}/engines/runs/${jobId}/log`);
      const h = o?.headers;
      const ok = !!h && h.get('content-type') === 'application/octet-stream' && /^attachment/.test(h.get('content-disposition') ?? '') && h.get('x-content-type-options') === 'nosniff'
        && (log.headers.get('content-type') ?? '').startsWith('text/plain') && (h.get('content-security-policy') ?? '').includes('sandbox');
      record(ENGINES_PROOF_CHECKS[15], ok, { status: rep?.status, failure: rep?.failure?.why, outputType: h?.get('content-type'), disposition: h?.get('content-disposition'), logType: log.headers.get('content-type') });
    });

    await guard(ENGINES_PROOF_CHECKS[16], async () => {
      const mode = s.auth.serverMode;
      s.auth.serverMode = () => 'guarded';
      const guarded = bearer(s.governance.createGrant({ name: 'proof-guarded', mode: 'edit' }, OWNER).token);
      const runBody = { recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: sound } } };
      const codes = [
        (await call(guarded, 'POST', `/projects/${pid}/engines/runs`, runBody)).body?.error?.code,
        (await call(guarded, 'POST', `/projects/${pid}/engines/link`, { url: 'https://example.com/v' })).body?.error?.code,
        (await call(guarded, 'POST', `/projects/${pid}/engines/runs/${waveJob}/apply`, { then: { library: true } })).body?.error?.code,
      ];
      const ownerRun = await call(owner, 'POST', `/projects/${pid}/engines/runs`, runBody);
      s.auth.serverMode = mode;
      record(ENGINES_PROOF_CHECKS[16], codes.every((c) => c === 'engines_guarded') && ownerRun.status === 202, { guardedAgent: codes, ownerRun: ownerRun.status, openModeAgent: 'check 3 (the agent ran, placed, and the history names it)' });
    });

    await guard(ENGINES_PROOF_CHECKS[17], async () => {
      const { rep } = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'graph', script: `color=c=black:s=${W}x${H}:r=30,trim=end_frame=60,geq=lum='if(mod(N\\,2)\\,255\\,0)':cb=128:cr=128[o]`, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'strobe' });
      const flash = (rep?.warnings ?? []).filter((w) => w.why === 'engine_flash');
      record(ENGINES_PROOF_CHECKS[17], rep?.status === 'succeeded' && flash.length > 0, { status: rep?.status, failure: rep?.failure?.why, flash: flash.map((w) => w.message) });
    });

    await guard(ENGINES_PROOF_CHECKS[18], async () => {
      const job = await runDone(agentA, pid, { recipe: { id: 'engines.waveform', values: {} }, inputs: { sound: { assetId: sound } } });
      const v = await rpc(agentA, 'view_engine_run', { projectId: pid, jobId: job.jobId });
      const body = v.content[0]?.text ? JSON.parse(v.content[0].text) : null;
      const images = v.content.filter((c) => c.type === 'image').length;
      const mode = s.auth.serverMode;
      s.auth.serverMode = () => 'guarded';
      const other = bearer(s.governance.createGrant({ name: 'proof-other', mode: 'edit' }, OWNER).token);
      const o = await rpc(other, 'view_engine_run', { projectId: pid, jobId: job.jobId });
      s.auth.serverMode = mode;
      const argvInLog = (body?.log?.lines ?? []).some((l: string) => l.includes('showwaves') || l.includes('filter_complex'));
      record(ENGINES_PROOF_CHECKS[18], !v.isError && body?.report?.jobId === job.jobId && images === 3 && argvInLog && !!o.isError && (o.content[0]?.text ?? '').includes('engine_not_yours') && (v.content[0]?.text ?? '').length <= 6_000,
        { status: job.rep?.status, images, logLines: body?.log?.lines?.length, next: body?.log?.next, argvInLog, otherAgent: o.content[0]?.text?.slice(0, 120) });
    });

    await guard(ENGINES_PROOF_CHECKS[19], async () => {
      const sub = await call(owner, 'POST', `/projects/${pid}/engines/runs`, { engine: 'ffmpeg', mode: 'argv', args: ['-f', 'lavfi', '-i', 'anullsrc=d=0.2', '-metadata', 'comment=/etc/hostname ../../blobs C:/x', '{out:o}'], outputs: [{ name: 'o', kind: 'audio', ext: 'wav' }], name: 'scan' });
      const g = await call(owner, 'POST', `/projects/${pid}/engines/runs`, { engine: 'ffmpeg', mode: 'graph', script: 'movie=in/none.png[x];anullsrc=d=0.2[o]', outputs: [{ name: 'o', kind: 'audio', ext: 'wav' }], name: 'scan graph' });
      const w = (sub.body?.warnings ?? []) as { why: string; at?: number }[], wg = (g.body?.warnings ?? []) as { why: string; at?: number }[];
      record(ENGINES_PROOF_CHECKS[19], sub.status === 202 && g.status === 202 && w.filter((x) => x.why === 'engine_path').length >= 3 && w.every((x) => typeof x.at === 'number') && wg.some((x) => x.why === 'engine_scan'), { argv: w, graph: wg });
    });

    await guard(ENGINES_PROOF_CHECKS[20], async () => {
      const { rep } = await runDone(owner, pid, { engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:src}', '-vf', "setpts='if(lt(N,20),N*2,N+20)/(30*TB)'", '-fps_mode', 'vfr', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '{out:o}'], inputs: { src: { assetId: camera } }, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'vfr' });
      record(ENGINES_PROOF_CHECKS[20], (rep?.status === 'succeeded' && whys(rep).includes('engine_conformed')) || rep?.failure?.why === 'engine_output_needs_conform', { status: rep?.status, failure: rep?.failure, warnings: whys(rep) });
    });

    await guard(ENGINES_PROOF_CHECKS[21], async () => {
      const refused = await call(owner, 'POST', `/projects/${pid}/engines/link`, { url: 'http://127.0.0.1:9/watch?v=x' });
      if (!ytDlp) { record(ENGINES_PROOF_CHECKS[21], 'skipped', { reason: 'PF_YTDLP_PATH is not set: yt-dlp is not on this machine (nothing is downloaded by the proof)', addressCheck: refused.body?.error?.code }); return; }
      const e = ((await call(owner, 'GET', '/engines')).body.engines as { id: string; state: string; version?: string; sha256?: string }[]).find((x) => x.id === 'yt-dlp');
      record(ENGINES_PROOF_CHECKS[21], e?.state === 'ready' && !!e.version && !!e.sha256 && refused.body?.error?.code === 'engine_link_address', { ytDlp: e, addressCheck: refused.body?.error?.code });
    });

    await guard(ENGINES_PROOF_CHECKS[22], async () => {
      const { rep, jobId } = await runDone(owner, pid, { engine: 'test.stand-in', mode: 'script', script: STANDIN.writeOutputs({ 'out/clip.mp4': 'in/src.mp4' }, { 'out/stray.txt': 'nobody declared me' }), inputs: { src: { assetId: camera } }, outputs: [{ name: 'clip', kind: 'video', ext: 'mp4' }], name: 'stand-in' });
      const ap = rep?.status === 'succeeded' ? await call(owner, 'POST', `/projects/${pid}/engines/runs/${jobId}/apply`, { then: { library: true } }) : null;
      const names = Object.values((await doc(pid)).assets as Record<string, { name: string }>).map((a) => a.name);
      record(ENGINES_PROOF_CHECKS[22], rep?.status === 'succeeded' && whys(rep).includes('engine_extra_files') && ap?.status === 200 && !names.some((n) => n.includes('stray')), { status: rep?.status, failure: rep?.failure, warnings: whys(rep), applied: ap?.status });
    });
  } finally {
    await s.close().catch(() => {});
    fs.rmSync(work, { recursive: true, force: true });
  }
  const failed = results.filter((r) => r.pass === false);
  const evidenceFile = path.join(root, 'docs/evidence/engines-proof.json');
  fs.writeFileSync(evidenceFile, `${JSON.stringify({ when: new Date().toISOString(), checks: results.length, failed: failed.length, skipped: results.filter((r) => r.pass === 'skipped').length, note: 'one run on this machine; timings are one sample; no model was called; nobody has looked at the stills', results }, null, 2)}\n`);
  console.log(`\nproof:engines — ${results.length - failed.length}/${results.length} passed or skipped as said; evidence ${path.relative(root, evidenceFile)}`);
  process.exit(failed.length ? 1 : 0);
}
