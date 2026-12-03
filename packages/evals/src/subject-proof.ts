/**
 * proof:subject — «עקבו אחרי הדמות» end to end (wave 8 subject, shape A). The checks the lead kept (decisions 2026-12-02: plan §5 checks
 * 1–8 and 12–16; 9–11 and 17 belong to the cut detect job; check 12 keeps only "the plan route works with hand tracks and the centre").
 * This file runs the SERVER checks (W2: 1–8, 12, 14, 16 and T) against the REAL server (startServer({ port: 0 })) and the built render
 * page, then the UI checks 13 and 15 from subject-proof.ui.ts (W3) when that file exists (its contract: `runSubjectUiProof()` below).
 *
 * Fixtures (verifier C9 — never widen a tolerance instead): made by ffmpeg at proof time in .artifacts/subject-proof, deleted after.
 * (A) 1920×1080, 30 fps, 3 s: a white disc of radius 60 on a fixed synthetic texture (geq, grey 90..150: not camera noise), centre
 * u 0.35 → 0.65 over 3 s, v 0.5 (0.32 frame widths a second in 9:16 cover, |target| ≤ 0.47 — inside the 0.6 limit and the 1.08 clamp).
 * (C) 1080×1920 with v 0.35 → 0.65, u 0.5, for the y check. A still picture (png) for check 12.
 * (T) fixture A with a pattern painted on the disc that moves with it (check T runs the tracker on the flat disc and on this one).
 * The planner checks set the track EXACTLY with edit_motion_track (90 samples ≤ MAX_SET_SAMPLES 500) from the known disc centres; the
 * real tracking job runs only in check T, which is reported and not gated, so a tracker miss is never read as a planner failure.
 * Check 2 here is the server form (another format's stills and projection do not move when a format gets keys); the projection goldens
 * of formats without the field are W1's pure test (core). Check 14's tolerance is the existing format-export one (phase12-proof.ts:123:
 * PSNR > 30 dB between an exported frame and its still).
 * One sample per run; nothing is called good or smooth; nobody has looked at it. Run through /home/user/PULSEFRAME/.artifacts/heavy after
 * `pnpm build`. Exit 0 = every check passed; 1 = a check failed (its numbers are in the evidence); 2 = blocked or pending.
 * Evidence: docs/evidence/subject-proof.json.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@pulseframe/time';
import { projectOutput, REFRAME_DEFAULTS, SUBJECT_OPS_BUILT, SUBJECT_PLAN_BUILT, transformAt, type FormatReframePlanView, type Keyframe, type ProjectDocument } from '@pulseframe/core';
import { SUBJECT_UI_BUILT } from '../../../apps/web/src/editor/subject/subject.contract.ts';
import { settleImports } from './settle-understand.ts';

export const SUBJECT_PROOF_CHECKS = [
  '1 set_variant_keyframes sets, clears (per property and keys null) and one undo restores exactly; the master document and the other formats are byte-unchanged',
  '2 a format without the field projects byte-identically to before (projectVariant over the phase12 fixtures, hashes recorded before the change)',
  '3 format x/y keys replace the master x/y keys in that format only; the master\'s scale keys still apply when the format does not key scale',
  '4 a split at a frame inside a keyed clip leaves the format\'s render_frame stills at 3 frames before and after the split byte-identical; the same for a start trim, insert_gap and cut_range',
  '5 (A) in a 9:16 format, the plan from the exact track: in 10 rendered stills after the first 0.5 s the disc centre found by threshold lies within (dead zone + 2 %) of the frame centre',
  '6 no rendered still of check 5 shows the project fill colour in its outer 2 px columns (the clamp holds)',
  '7 |Δx| between successive frames of the projected keys ≤ maxSpeed/fps + ε (the shorts planner\'s numbers)',
  '8 (C) in a 16:9 cover format follows on y (check 5 on the vertical axis)',
  '12 the plan route answers with hand tracks and with the centre (no motion track: clip_centred, centred stills); a rotated clip and a clip with follow are skipped with their warnings, the rest planned',
  '13 the paused editor preview of a keyed 9:16 frame equals render_frame byte for byte (the existing parity read)',
  '14 an exported 9:16 MP4: three frames within the existing export tolerance of their stills',
  '15 UI: «עקבו אחרי הדמות» commits ONE transaction and one Ctrl+Z restores; the key strip in the format view shows the format\'s keys (read-only); TWO successive drags of the picture at two playhead frames each add one key (C6: the planned keys survive both); «ביטול העקיבה» clears them; keyboard path Tab to the row, Enter; RTL row start on the right',
  '16 MCP: plan_format_reframe + apply_transaction give the same document as the UI path for the same body',
  'T the real tracking job on (A) from a click at frame 0, then the plan, on the flat disc and on the same disc with a pattern painted on it: reported (frames, usable samples, error px), not gated on the tracker',
] as const;

export type SubjectProofStatus = 'pass' | 'fail' | 'blocked' | 'reported' | 'pending';
export interface SubjectProofRow { id: string; status: SubjectProofStatus; sample: string }
/** The contract of subject-proof.ui.ts (W3): checks 13 and 15, each one row; it starts and stops its own server and browser. */
export type RunSubjectUiProof = () => Promise<SubjectProofRow[]>;

const root = path.resolve(import.meta.dirname, '../../..');
const art = path.join(root, '.artifacts/subject-proof');
const evidenceFile = path.join(root, 'docs/evidence/subject-proof.json');
const R = { num: 30, den: 1 }, FPS = 30, N = 90;
const f = (k: number) => T.frameTime(k, R);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (args: string[], input?: Buffer) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', ...args], { maxBuffer: 1 << 30, ...(input ? { input } : {}) });
const r4 = (v: number) => Number(v.toFixed(4));
/** The disc centre of the fixtures at frame k, as a fraction of the moving axis (the truth by construction of the overlay expression). */
const along = (k: number) => 0.35 + (0.1 * k) / FPS;

interface Rgb { w: number; h: number; rgb: Buffer }
const decodePng = (png: Buffer): Rgb => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20), rgb: ff(['-f', 'png_pipe', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], png) });
const sameRgb = (a: Rgb, b: Rgb) => a.w === b.w && a.h === b.h && a.rgb.equals(b.rgb);
/** Centroid of the white disc (every channel > 200; the texture stays ≤ 150) in frame px, pixel centres at x + 0.5. */
function disc(p: Rgb): { x: number; y: number; n: number } | null {
  let n = 0, sx = 0, sy = 0;
  for (let y = 0, i = 0; y < p.h; y++) for (let x = 0; x < p.w; x++, i += 3) if (p.rgb[i]! > 200 && p.rgb[i + 1]! > 200 && p.rgb[i + 2]! > 200) { n++; sx += x + 0.5; sy += y + 0.5; }
  return n ? { x: sx / n, y: sy / n, n } : null;
}
/** Pixels of the outer 2 px columns (or rows) within ±8 levels of the fill colour. */
function fillPixels(p: Rgb, fill: [number, number, number], axis: 'columns' | 'rows'): number {
  let n = 0;
  const near = (i: number) => Math.abs(p.rgb[i]! - fill[0]) <= 8 && Math.abs(p.rgb[i + 1]! - fill[1]) <= 8 && Math.abs(p.rgb[i + 2]! - fill[2]) <= 8;
  if (axis === 'columns') { for (let y = 0; y < p.h; y++) for (const x of [0, 1, p.w - 2, p.w - 1]) if (near((y * p.w + x) * 3)) n++; }
  else for (const y of [0, 1, p.h - 2, p.h - 1]) for (let x = 0; x < p.w; x++) if (near((y * p.w + x) * 3)) n++;
  return n;
}
const psnr = (a: Buffer, b: Buffer) => { let se = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) { const d = a[i]! - b[i]!; se += d * d; } const mse = se / n; return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse); };
const hexRgb = (c: string): [number, number, number] => { const h = c.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };

/** (A) or (C): the moving disc on the fixed texture. */
function makeDisc(file: string, w: number, h: number, axis: 'x' | 'y', textured = false) {
  const x = axis === 'x' ? `${w}*(0.35+0.1*t)-60` : `${w / 2 - 60}`;
  const y = axis === 'y' ? `${h}*(0.35+0.1*t)-60` : `${h / 2 - 60}`;
  // textured (check T only): a pattern painted ON the disc that moves with it (a flat disc gives a tracker nothing to follow inside it)
  const ink = textured ? `'128+110*sin(X/3)*cos(Y/4)'` : '255';
  ff(['-y', '-f', 'lavfi', '-i', `color=c=gray:s=${w}x${h}:r=30:d=3,format=gray,geq=lum='120+30*sin(X/7)*cos(Y/5)',format=yuv420p`,
    '-f', 'lavfi', '-i', `color=c=white:s=120x120:r=30:d=3,format=rgba,geq=r=${ink}:g=${ink}:b=${ink}:a='255*lte(hypot(X-59.5\\,Y-59.5)\\,60)'`,
    '-filter_complex', `[0:v][1:v]overlay=x='${x}':y='${y}':eval=frame,format=yuv420p`, '-frames:v', String(N), '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', file]);
}

class Blocked extends Error {}
const rows: SubjectProofRow[] = [];
const measurements: Record<string, unknown> = {};
const put = (id: string, status: SubjectProofStatus, sample: unknown) => { const s = typeof sample === 'string' ? sample : JSON.stringify(sample); rows.push({ id, status, sample: s.slice(0, 1200) }); console.log(`${status.toUpperCase().padEnd(8)} ${id.padEnd(3)} ${s.slice(0, 400)}`); };
const check = (id: string, pass: boolean, sample: unknown) => put(id, pass ? 'pass' : 'fail', sample);
/** `--only=1,5` runs only the sections holding those checks (the others stay pending); for reruns of one part. */
const onlyIds = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? null;
/** The top-level keys whose JSON differs between two objects (the sample of a byte comparison that failed). */
const diffKeys = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify((a as Record<string, unknown>)[k]) !== JSON.stringify((b as Record<string, unknown>)[k]));
async function section(ids: string[], fn: () => Promise<void>) {
  if (onlyIds && !ids.some((id) => onlyIds.includes(id))) return;
  try { await fn(); } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const blocked = e instanceof Blocked || /not_built|not built in this build|unknown_op/.test(msg);
    for (const id of ids) if (!rows.some((r) => r.id === id)) put(id, blocked ? 'blocked' : 'fail', `${blocked ? '' : 'section error: '}${msg.slice(0, 600)}`);
  }
}

async function serverChecks() {
  const { startServer } = await import('@pulseframe/server');
  const fA = path.join(art, 'disc-a.mp4'), fC = path.join(art, 'disc-c.mp4'), fP = path.join(art, 'still.png');
  makeDisc(fA, 1920, 1080, 'x');
  makeDisc(fC, 1080, 1920, 'y');
  const fT = path.join(art, 'disc-t.mp4');
  makeDisc(fT, 1920, 1080, 'x', true);
  ff(['-y', '-f', 'lavfi', '-i', 'color=c=0x608060:s=1920x1080', '-frames:v', '1', fP]);
  measurements.fixtures = { bytes: [fA, fC, fP].reduce((n, p) => n + fs.statSync(p).size, 0), frames: N, rate: '30/1', disc: 'radius 60, centre 0.35 → 0.65 of the moving axis over 3 s' };
  const server = await startServer({ port: 0, dataDir: path.join(art, 'data'), webDist: path.join(root, 'apps/web/dist') });
  const h = { authorization: `Bearer ${server.auth.tokens.agent}`, connection: 'close' };
  const call = async (p: string, body?: unknown) => {
    const r = await fetch(`${server.url}/api/v1${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...h, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) } as { status: number; body: any };
  };
  const must = async (p: string, body?: unknown, want = [200]) => { const r = await call(p, body); if (!want.includes(r.status)) throw new Error(`${p} → ${r.status} ${JSON.stringify(r.body?.error ?? r.body).slice(0, 400)}`); return r.body; };
  const tx = (pid: string, ops: unknown[]) => must(`/projects/${pid}/transactions`, { ops });
  const undo = (pid: string) => must(`/projects/${pid}/undo`, {});
  const doc = async (pid: string) => (await must(`/projects/${pid}`)).project as ProjectDocument;
  const waitJob = async (id: string, ms = 900_000) => { const t0 = Date.now(); for (;;) { const j = (await call(`/jobs/${id}`)).body; if (['succeeded', 'failed', 'canceled'].includes(j.status)) return j; if (Date.now() - t0 > ms) throw new Error(`job ${id} did not finish`); await sleep(200); } };
  const upload = async (pid: string, file: string) => { const out = (await (await fetch(`${server.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...h, 'x-filename': path.basename(file) }, body: fs.readFileSync(file) })).json()) as any; await settleImports({ origin: server.url, headers: h }, pid); return out; };
  const waitProxy = async (pid: string, assetId: string) => { for (let i = 0; i < 1200; i++) { const d = (await call(`/projects/${pid}/assets/${assetId}/derivatives`)).body; const p = d.derivatives?.find((x: any) => x.kind === 'proxy'); if (!p || p.status === 'ready' || p.status === 'failed') return p?.status ?? 'none'; await sleep(250); } return 'timeout'; };
  const still = async (pid: string, index: number, variant?: string) => { const r = await call(`/projects/${pid}/frame?index=${index}${variant ? `&variant=${variant}` : ''}`); if (r.status !== 200) throw new Error(`still ${index} failed: ${JSON.stringify(r.body).slice(0, 300)}`); return decodePng(r.body as Buffer); };
  const plan = async (pid: string, variantId: string, body: Record<string, unknown> = {}) => must(`/projects/${pid}/variants/${variantId}/reframe-plan`, body) as Promise<FormatReframePlanView>;
  /** A project of one disc clip from timeline frame 0, its exact track, and formats of the given profiles. */
  const discProject = async (name: string, file: string, w: number, h: number, axis: 'x' | 'y', profiles: string[]) => {
    const pid = (await must('/projects', { name, width: w, height: h }, [201])).project.id as string;
    const assetId = (await upload(pid, file)).assetId as string;
    const added = await tx(pid, [{ op: 'add_clip', args: { assetId, start: f(0), withLinkedAudio: false } }]);
    const clipId = added.results[0].output.clipId as string;
    const pos = (k: number) => Math.round(along(k) * 10_000);
    const mt = (await tx(pid, [{ op: 'create_motion_track', args: { assetId, kind: 'point', frame: 0, x: axis === 'x' ? pos(0) : 5000, y: axis === 'y' ? pos(0) : 5000, name: 'disc (exact)' } }])).results[0].output.motionTrackId as string;
    await tx(pid, [{ op: 'edit_motion_track', args: { motionTrackId: mt, set: Array.from({ length: N }, (_, k) => ({ frame: k, x: axis === 'x' ? pos(k) : 5000, y: axis === 'y' ? pos(k) : 5000 })) } }]);
    const variants: string[] = [];
    for (const profileId of profiles) variants.push((await tx(pid, [{ op: 'add_variant', args: { profileId } }])).results[0].output.variantId as string);
    const proxy = await waitProxy(pid, assetId);
    return { pid, assetId, clipId, mt, variants, proxy };
  };

  try {
    // ------------------------------------------------------------------ 1, 2, 3: the op and the projection, on (A)
    await section(['1', '2', '3'], async () => {
      if (!SUBJECT_OPS_BUILT) throw new Blocked('set_variant_keyframes is not built in this build (SUBJECT_OPS_BUILT false)');
      const a = await discProject('subject 1-3', fA, 1920, 1080, 'x', ['vertical-9x16', 'square-1x1']);
      const [vert, square] = a.variants as [string, string];
      const lin = (k: number, v: number): Keyframe => ({ time: f(k), value: v, easing: 'linear' });
      // the master gets a camera move (x keys) and a zoom (scale keys)
      const mx = [lin(0, -0.1), lin(60, 0.1)], ms = [lin(0, 1), lin(89, 1.2)];
      await tx(a.pid, [{ op: 'replace_clip_keyframes', args: { clipId: a.clipId, property: 'x', keys: mx } }, { op: 'replace_clip_keyframes', args: { clipId: a.clipId, property: 'scale', keys: ms } }]);
      // the server's own background analysis attaches `analyses` after an upload: wait until the document stops changing (3 reads 1 s apart)
      let last = '', stable = 0;
      for (let i = 0; i < 180 && stable < 3; i++) { const t = JSON.stringify(await doc(a.pid)); stable = t === last ? stable + 1 : 0; last = t; await sleep(1000); }
      const d0 = await doc(a.pid);
      const masterOf = (d: ProjectDocument) => JSON.stringify({ ...d, variants: undefined });
      /** What a format renders: its frame and its sequences (the projection also carries every format's stored overrides). */
      const rendered = (d: ProjectDocument, v: string) => { const o = projectOutput(d, { variantId: v }); return JSON.stringify({ settings: o.settings, sequences: o.sequences }); };
      const sq0 = rendered(d0, square);
      const sqStill0 = await still(a.pid, 30, square), masterStill0 = await still(a.pid, 30);
      // 1: set, clear per property, keys null; one undo restores exactly
      const fx = [lin(0, 0.3), lin(45, -0.3)], fy = [lin(0, 0.05)];
      await tx(a.pid, [{ op: 'set_variant_keyframes', args: { variantId: vert, clipId: a.clipId, keys: { x: fx, y: fy } } }]);
      const d1 = await doc(a.pid);
      const stored1 = d1.variants[vert]!.overrides[a.clipId]?.keyframes;
      await undo(a.pid);
      const dU1 = await doc(a.pid);
      const undone1 = JSON.stringify(dU1) === JSON.stringify(d0);
      await tx(a.pid, [{ op: 'set_variant_keyframes', args: { variantId: vert, clipId: a.clipId, keys: { x: fx, y: fy } } }]);
      const d1b = await doc(a.pid);
      await tx(a.pid, [{ op: 'set_variant_keyframes', args: { variantId: vert, clipId: a.clipId, keys: { x: null } } }]);
      const stored2 = (await doc(a.pid)).variants[vert]!.overrides[a.clipId]?.keyframes;
      await undo(a.pid);
      const undone2 = JSON.stringify(await doc(a.pid)) === JSON.stringify(d1b);
      await tx(a.pid, [{ op: 'set_variant_keyframes', args: { variantId: vert, clipId: a.clipId, keys: null } }]);
      const stored3 = (await doc(a.pid)).variants[vert]!.overrides[a.clipId]?.keyframes;
      await undo(a.pid);
      const d3 = await doc(a.pid);
      const undone3 = JSON.stringify(d3) === JSON.stringify(d1b);
      measurements.check1Differs = { undo1: diffKeys(d0, dU1), undo1Variant: JSON.stringify(dU1.variants[vert]) === JSON.stringify(d0.variants[vert]) ? 'same' : [d0.variants[vert], dU1.variants[vert]], masterD1: diffKeys({ ...d0, variants: undefined }, { ...d1, variants: undefined }), masterD3: diffKeys({ ...d0, variants: undefined }, { ...d3, variants: undefined }) };
      const s1 = { setStored: JSON.stringify(stored1) === JSON.stringify({ x: fx, y: fy }), xCleared: JSON.stringify(stored2) === JSON.stringify({ y: fy }), allCleared: stored3 === undefined, undone1, undone2, undone3, masterUnchanged: masterOf(d3) === masterOf(d0) && masterOf(d1) === masterOf(d0), squareUnchanged: JSON.stringify(d3.variants[square]) === JSON.stringify(d0.variants[square]) };
      check('1', Object.values(s1).every(Boolean), Object.values(s1).every(Boolean) ? s1 : { ...s1, differs: measurements.check1Differs });
      // 2 (server form): the square format's projection and still do not move while the 9:16 format holds keys
      const s2 = { squareProjectionSame: rendered(d3, square) === sq0, squareStillSame: sameRgb(await still(a.pid, 30, square), sqStill0), note: 'goldens of formats without the field over the phase12 fixtures: W1 core test' };
      check('2', s2.squareProjectionSame && s2.squareStillSame, s2);
      // 3: in the 9:16 format x/y are the format's keys, scale is still the master's; the square format and the master keep the master's x
      const shown = projectOutput(d3, { variantId: vert }).sequences[d3.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === a.clipId)! as { keyframes?: Record<string, Keyframe[]> };
      const sq = projectOutput(d3, { variantId: square }).sequences[d3.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === a.clipId)! as { keyframes?: Record<string, Keyframe[]> };
      const s3 = { formatX: JSON.stringify(shown.keyframes?.x) === JSON.stringify(fx), formatY: JSON.stringify(shown.keyframes?.y) === JSON.stringify(fy), masterScaleApplies: JSON.stringify(shown.keyframes?.scale) === JSON.stringify(ms), squareKeepsMasterX: JSON.stringify(sq.keyframes?.x) === JSON.stringify(mx), masterStillSame: sameRgb(await still(a.pid, 30), masterStill0) };
      check('3', Object.values(s3).every(Boolean), s3);
    });

    // ------------------------------------------------------------------ 5, 6, 7, 4, 14: the plan on (A) in 9:16
    await section(['5', '6', '7', '4', '14'], async () => {
      if (!SUBJECT_PLAN_BUILT) throw new Blocked('the plan route is not built in this build (SUBJECT_PLAN_BUILT false)');
      if (!SUBJECT_OPS_BUILT) throw new Blocked('set_variant_keyframes is not built in this build (SUBJECT_OPS_BUILT false): the plan cannot be applied');
      const a = await discProject('subject 4-7', fA, 1920, 1080, 'x', ['vertical-9x16']);
      const [vert] = a.variants as [string];
      const p = await plan(a.pid, vert, {});
      await must(`/projects/${a.pid}/transactions`, { ops: p.operations, expectedRevision: p.revision });
      const d = await doc(a.pid);
      measurements.plan5 = { operations: p.operations.map((o) => o.op), shots: p.shots, warnings: p.warnings, proxy: a.proxy };
      // 5 and 6
      const frames = Array.from({ length: 10 }, (_, i) => 16 + i * 8);
      const fill = hexRgb(d.settings.background ?? '#000000');
      const per: { frame: number; dxFrac: number | null; fillPx: number }[] = [];
      for (const k of frames) {
        const s = await still(a.pid, k, vert);
        const c = disc(s);
        per.push({ frame: k, dxFrac: c ? r4((c.x - s.w / 2) / s.w) : null, fillPx: fillPixels(s, fill, 'columns') });
      }
      const tol = REFRAME_DEFAULTS.deadZone + 0.02;
      check('5', per.every((x) => x.dxFrac !== null && Math.abs(x.dxFrac) <= tol), { tolerance: tol, worst: Math.max(...per.map((x) => Math.abs(x.dxFrac ?? 9))), per: per.map((x) => [x.frame, x.dxFrac]) });
      check('6', per.every((x) => x.fillPx === 0), { fill: d.settings.background ?? '#000000', fillPixelsPerStill: per.map((x) => x.fillPx) });
      // 7: the projected keys, every frame
      const clip = projectOutput(d, { variantId: vert }).sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === a.clipId)!;
      const limit = REFRAME_DEFAULTS.maxSpeed / FPS + 1e-9;
      let worstX = 0, worstY = 0, prev = transformAt(clip, f(0));
      for (let k = 1; k < N; k++) { const t = transformAt(clip, f(k)); worstX = Math.max(worstX, Math.abs(t.x - prev.x)); worstY = Math.max(worstY, Math.abs(t.y - prev.y)); prev = t; }
      check('7', worstX <= limit && worstY <= limit, { worstDx: r4(worstX), worstDy: r4(worstY), limit: r4(limit), xKeys: p.shots[0]?.xKeys });
      // 4: split, start trim, insert_gap, cut_range — the format's stills at 3 frames on each side, each edit undone after
      const base: Record<number, Rgb> = {};
      for (const k of [10, 11, 12, 27, 28, 29, 40, 41, 42, 43, 44, 45, 46, 47]) base[k] = await still(a.pid, k, vert);
      const same = async (pairs: [number, number][]) => { const bad: number[] = []; for (const [before, after] of pairs) if (!sameRgb(await still(a.pid, after, vert), base[before]!)) bad.push(before); return bad; };
      const s4: Record<string, number[]> = {};
      await tx(a.pid, [{ op: 'split_clip', args: { clipId: a.clipId, at: f(45) } }]);
      s4.split = await same([[42, 42], [43, 43], [44, 44], [45, 45], [46, 46], [47, 47]]);
      await undo(a.pid);
      await tx(a.pid, [{ op: 'trim_clip', args: { clipId: a.clipId, edge: 'start', to: f(10) } }]);
      s4.trimStart = await same([[10, 10], [11, 11], [12, 12], [45, 45], [46, 46], [47, 47]]);
      await undo(a.pid);
      await tx(a.pid, [{ op: 'insert_gap', args: { at: f(45), duration: f(15) } }]);
      s4.insertGap = await same([[42, 42], [43, 43], [44, 44], [45, 60], [46, 61], [47, 62]]);
      await undo(a.pid);
      await tx(a.pid, [{ op: 'cut_range', args: { start: f(30), end: f(40), ripple: true } }]);
      s4.cutRange = await same([[27, 27], [28, 28], [29, 29], [40, 30], [41, 31], [42, 32]]);
      await undo(a.pid);
      check('4', Object.values(s4).every((b) => b.length === 0), { framesThatDiffer: s4 });
      // 14: export the 9:16 format; three frames against their stills (phase12's format-export tolerance: PSNR > 30 dB)
      const st = await call(`/projects/${a.pid}/exports`, { variantId: vert });
      if (st.status !== 202) throw new Error(`export refused: ${JSON.stringify(st.body).slice(0, 300)}`);
      const job = await waitJob(st.body.jobId);
      if (job.status !== 'succeeded') { check('14', false, { export: job.status, error: job.error }); return; }
      const out = path.join(art, 'export-9x16.mp4');
      fs.writeFileSync(out, (await call(`/jobs/${job.id}/output`)).body);
      const res: { frame: number; psnrDb: number }[] = [];
      for (const k of [20, 45, 80]) {
        const s = await still(a.pid, k, vert);
        const e = ff(['-i', out, '-vf', `select=eq(n\\,${k})`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
        res.push({ frame: k, psnrDb: Number(psnr(e, s.rgb).toFixed(2)) });
      }
      check('14', res.every((x) => x.psnrDb > 30), { tolerance: 'PSNR > 30 dB (phase12-proof.ts:123)', frames: res });
    });

    // ------------------------------------------------------------------ 8: (C) in a 16:9 cover format, on y
    await section(['8'], async () => {
      if (!SUBJECT_PLAN_BUILT || !SUBJECT_OPS_BUILT) throw new Blocked('the op or the plan is not built in this build');
      const c = await discProject('subject 8', fC, 1080, 1920, 'y', ['landscape-16x9']);
      const [wide] = c.variants as [string];
      await tx(c.pid, [{ op: 'update_variant', args: { variantId: wide, fit: 'cover' } }]);
      const p = await plan(c.pid, wide, {});
      await must(`/projects/${c.pid}/transactions`, { ops: p.operations, expectedRevision: p.revision });
      const d = await doc(c.pid);
      const fill = hexRgb(d.settings.background ?? '#000000');
      const per: { frame: number; dyFrac: number | null; fillPx: number }[] = [];
      for (const k of Array.from({ length: 10 }, (_, i) => 16 + i * 8)) {
        const s = await still(c.pid, k, wide);
        const m = disc(s);
        per.push({ frame: k, dyFrac: m ? r4((m.y - s.h / 2) / s.h) : null, fillPx: fillPixels(s, fill, 'rows') });
      }
      const tol = REFRAME_DEFAULTS.deadZone + 0.02;
      check('8', per.every((x) => x.dyFrac !== null && Math.abs(x.dyFrac) <= tol && x.fillPx === 0), { tolerance: tol, yKeys: p.shots[0]?.yKeys, per: per.map((x) => [x.frame, x.dyFrac, x.fillPx]) });
    });

    // ------------------------------------------------------------------ 12: the route with a hand track, the centre, skips
    await section(['12'], async () => {
      if (!SUBJECT_PLAN_BUILT) throw new Blocked('the plan route is not built in this build (SUBJECT_PLAN_BUILT false)');
      const a = await discProject('subject 12', fA, 1920, 1080, 'x', ['vertical-9x16']);
      const [vert] = a.variants as [string];
      const cAsset = (await upload(a.pid, fC)).assetId as string;
      const pAsset = (await upload(a.pid, fP)).assetId as string;
      const v2 = (await tx(a.pid, [{ op: 'add_track', args: { kind: 'video', name: 'V2' } }])).results[0].output.trackId as string;
      const v1 = (await doc(a.pid)).sequences[(await doc(a.pid)).mainSequenceId]!.tracks.find((t) => t.clips.some((c) => c.id === a.clipId))!.id;
      const placed = await tx(a.pid, [
        { op: 'add_clip', args: { assetId: a.assetId, trackId: v1, start: f(90), withLinkedAudio: false } },
        { op: 'add_clip', args: { assetId: cAsset, trackId: v1, start: f(180), withLinkedAudio: false } },
        { op: 'add_clip', args: { assetId: pAsset, trackId: v1, start: f(270), duration: f(30) } },
        { op: 'add_clip', args: { assetId: a.assetId, trackId: v2, start: f(0), withLinkedAudio: false } },
      ]);
      const [rotated, untracked, stillClip, follower] = [0, 1, 2, 3].map((i) => placed.results[i].output.clipId as string) as [string, string, string, string];
      await tx(a.pid, [{ op: 'set_clip_transform', args: { clipId: rotated, transform: { rotation: 15 } } }, { op: 'set_clip_follow', args: { clipId: follower, follow: { motionTrackId: a.mt, targetTrackId: v1, scale: false, smooth: 0 } } }]);
      const rev = (await must(`/projects/${a.pid}`)).revision as number;
      const p = await plan(a.pid, vert, {});
      const got = { planned: p.operations.map((o) => [o.op, (o.args as { clipId: string }).clipId]), shots: p.shots.map((s) => [s.clipId, s.source, s.motionTrackId]), warnings: p.warnings.map((w) => [w.code, w.clipId]), revision: p.revision };
      const want = {
        planned: [['set_variant_keyframes', a.clipId], ['set_variant_override', untracked], ['set_variant_override', stillClip]],
        shots: [[a.clipId, 'track', a.mt], [untracked, 'centre', null], [stillClip, 'centre', null]],
        warnings: [['rotated_skipped', rotated], ['clip_centred', untracked], ['still_centred', stillClip], ['follow_skipped', follower]],
        revision: rev,
      };
      const unchanged = (await must(`/projects/${a.pid}`)).revision === rev;
      check('12', JSON.stringify(got) === JSON.stringify(want) && unchanged && !!p.note, { got, nothingCommitted: unchanged });
    });

    // ------------------------------------------------------------------ 16: MCP plan + apply_transaction = the REST plan applied
    await section(['16'], async () => {
      if (!SUBJECT_PLAN_BUILT || !SUBJECT_OPS_BUILT) throw new Blocked('the op or the plan is not built in this build');
      let rpcId = 0;
      const rpc = async (name: string, args: Record<string, unknown>) => {
        const r = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }) });
        const text = await r.text();
        const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
        if (msg.result?.isError) throw new Error(`${name}: ${JSON.stringify(msg.result).slice(0, 300)}`);
        return JSON.parse(msg.result.content[0].text);
      };
      const out: string[] = [];
      for (const via of ['rest', 'mcp'] as const) {
        const a = await discProject(`subject 16 ${via}`, fA, 1920, 1080, 'x', ['vertical-9x16']);
        const [vert] = a.variants as [string];
        const body = { framing: 1.1 };
        const p = via === 'rest' ? await plan(a.pid, vert, body) : (await rpc('plan_format_reframe', { projectId: a.pid, variantId: vert, ...body })) as FormatReframePlanView;
        if (via === 'rest') await must(`/projects/${a.pid}/transactions`, { ops: p.operations, expectedRevision: p.revision });
        else await rpc('apply_transaction', { projectId: a.pid, ops: p.operations, expectedRevision: p.revision });
        const d = await doc(a.pid);
        let text = JSON.stringify({ variant: d.variants[vert], operations: p.operations, shots: p.shots, warnings: p.warnings });
        for (const [k, id] of [a.pid, a.assetId, a.clipId, a.mt, vert].entries()) text = text.split(id).join(`<id${k}>`);
        out.push(text);
      }
      check('16', out[0] === out[1] && out[0]!.includes('keyframes'), { equal: out[0] === out[1], bytes: out[0]!.length, keyed: out[0]!.includes('keyframes') });
    });

    // ------------------------------------------------------------------ T: the real tracking job, then the plan (reported, not gated)
    await section(['T'], async () => {
      if (!SUBJECT_PLAN_BUILT) throw new Blocked('the plan route is not built in this build');
      // the same disc twice: flat white (the planner checks' fixture) and with a pattern painted on it that moves with it
      const runs: Record<string, unknown> = {};
      for (const [label, file] of [['flat', fA], ['textured', fT]] as const) {
        const pid = (await must('/projects', { name: `subject T ${label}`, width: 1920, height: 1080 }, [201])).project.id as string;
        const assetId = (await upload(pid, file)).assetId as string;
        await tx(pid, [{ op: 'add_clip', args: { assetId, start: f(0), withLinkedAudio: false } }]);
        const vert = (await tx(pid, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }])).results[0].output.variantId as string;
        await waitProxy(pid, assetId);
        // the click: a box around the disc at frame 0 (radius 60 px of 1920×1080)
        const mt = (await tx(pid, [{ op: 'create_motion_track', args: { assetId, kind: 'region', frame: 0, x: Math.round(along(0) * 1e4), y: 5000, w: Math.round((120 / 1920) * 1e4), h: Math.round((120 / 1080) * 1e4), name: `disc (tracked, ${label})` } }])).results[0].output.motionTrackId as string;
        const run = await call(`/projects/${pid}/motion-tracks/${mt}/track`, {});
        const job = run.status === 202 ? await waitJob(run.body.jobId) : { status: `refused ${run.status}`, error: run.body?.error };
        const t = (await doc(pid)).motionTracks?.[mt];
        const usableAt = t ? t.st.map((s) => s === 1 || s === 4 || s === 5 || s === 6) : [];
        const errPx = t ? t.x.map((x, i) => Math.abs(((x / 1e4) - along(t.from + i)) * 1920)) : [];
        const usableErr = errPx.filter((_, i) => usableAt[i]);
        const firstLost = usableAt.findIndex((u, i) => i > 0 && !u);
        const p = job.status === 'succeeded' && SUBJECT_OPS_BUILT ? await plan(pid, vert, { subjects: { [assetId]: mt } }) : null;
        runs[label] = { job: job.status, error: (job as { error?: unknown }).error ?? null, frames: t?.x.length ?? 0, usable: usableAt.filter(Boolean).length, firstUnusableFrame: firstLost < 0 ? null : firstLost, worstErrorPx: errPx.length ? Number(Math.max(...errPx).toFixed(1)) : null, worstUsableErrorPx: usableErr.length ? Number(Math.max(...usableErr).toFixed(1)) : null, plan: p ? { shots: p.shots, warnings: p.warnings.map((w) => w.code) } : null };
      }
      measurements.checkT = runs;
      put('T', 'reported', runs);
    });
  } finally {
    await server.close();
  }
}

async function main() {
  fs.rmSync(art, { recursive: true, force: true });
  fs.mkdirSync(art, { recursive: true });
  const t0 = Date.now();
  const only = process.argv.includes('--server') ? 'server' : process.argv.includes('--ui') ? 'ui' : null;
  if (!fs.existsSync(path.join(root, 'apps/web/dist/render.html'))) {
    for (const c of SUBJECT_PROOF_CHECKS) put(c.split(' ')[0]!, 'blocked', 'web bundle missing: run `pnpm build` first');
  } else {
    if (only !== 'ui') await serverChecks();
    // the UI part (W3): one browser at a time, after the server part
    const uiFile = path.join(import.meta.dirname, 'subject-proof.ui.ts');
    if (only !== 'server') {
      if (!SUBJECT_UI_BUILT || !fs.existsSync(uiFile)) for (const id of ['13', '15']) put(id, 'blocked', 'the editor part is not built in this build (SUBJECT_UI_BUILT false or subject-proof.ui.ts missing)');
      else {
        const mod = (await import(uiFile)) as { runSubjectUiProof: RunSubjectUiProof };
        for (const r of await mod.runSubjectUiProof()) put(r.id, r.status, r.sample);
      }
    }
  }
  for (const c of SUBJECT_PROOF_CHECKS) { const id = c.split(' ')[0]!; if (!rows.some((r) => r.id === id)) put(id, 'pending', only ? `not run (--${only})` : 'not run'); }
  const count = (s: SubjectProofStatus) => rows.filter((r) => r.status === s).length;
  const summary = `${count('pass')} pass, ${count('fail')} fail, ${count('blocked')} blocked, ${count('pending')} pending, ${count('reported')} reported (of ${rows.length}); one sample each`;
  console.log(`\nproof:subject — ${summary}`);
  if (!only) {
    fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
    fs.writeFileSync(evidenceFile, `${JSON.stringify({ proof: 'proof:subject', date: new Date().toISOString().slice(0, 10), seconds: Math.round((Date.now() - t0) / 1000), summary, machine: 'the build container: 4 shared CPUs, no hardware GPU, headless Chromium; nobody here has looked at the framing', checks: SUBJECT_PROOF_CHECKS, rows, measurements }, null, 2)}\n`);
  }
  fs.rmSync(art, { recursive: true, force: true }); // the fixtures and the data folder are deleted after the run
  process.exitCode = count('fail') ? 1 : rows.every((r) => r.status === 'pass' || r.status === 'reported') ? 0 : 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
  setTimeout(() => process.exit(process.exitCode), 1000).unref(); // the render host and the MCP server may keep handles open
}

