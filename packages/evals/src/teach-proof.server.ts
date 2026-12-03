/**
 * proof:teach — the server part (W2; check 14 the integrator's): checks 1–14 of TEACH_CHECKS in teach-proof.ts. The integrator imports TEACH_PROOF_SERVER
 * there and runs its checks in order (each answers `true`, or a sentence that says what failed, what is BLOCKED, or what waits).
 * One server for every check, started in-process on a free port (port 0) in .artifacts/teach-proof (deleted when the process exits),
 * against the REAL deriver and apply routine of core (W1, lesson.ts): until W1 is merged every check that needs it says
 * "waits for W1 (teach_not_built)", never a pass. The mode is the server's own (PF_MODE; proof-mode.ts makes it `guarded` unless
 * set): check 11 reads GET /api/v1/autonomy and checks what THAT mode promises (teach runs in both modes, decisions.md autonomy 5).
 * Fixtures are SYNTHETIC, made here: three 2 s 320×180 testsrc2 clips with a 1 kHz tone (and one 7 s one for check 12's template
 * run, whose backdrop slot needs 6 s), one 320×180 PNG still, a 17-point
 * identity .cube (check 8 only: a colour table id that must never enter a lesson). Nothing is a photograph; nobody looks at a picture:
 * every check is a measurement. Check 6 renders a look through the one compositor (the frame route); on a machine whose renderer
 * gives no graphics adapter it answers 422 render_blocked and the check says BLOCKED; without the web bundle (pnpm build) too.
 * Every expected number is computed here from the edits typed here (10 frames, 0.7, 1/2 s, 3 + 3 frames at 30 fps), never read
 * back from the code under test.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  findClip, getOp, identityLut, LEARN, LEARNABLE_OPS, LESSON_LIMITS, LESSON_OPS_BUILT, lessonArgsOf, listOps, partnersOf, planApplyLesson, serializeCube,
  type ApplyLessonArgs, type ApplyLessonOutput, type Clip, type DerivedLessonView, type ProjectDocument,
} from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { LESSON_SERVER_BUILT } from '../../../apps/server/src/lessons/routes.ts';
import { settleAutoAnalysis } from './settle-understand.ts';

export interface TeachProofPart { built: boolean; checks: Record<string, () => Promise<true | string>> }

const root = path.resolve(import.meta.dirname, '../../..');
const art = path.join(root, '.artifacts/teach-proof');
const W = 320, H = 180, R30 = { num: 30, den: 1 }, R25 = { num: 25, den: 1 };
const f30 = (n: number) => T.frameTime(n, R30);
const LOOK = 'warm-sun'; // «שמש חמה»
const PLANTED_WORD = 'נועה';
const PLANTED_DATE = "'09 3 21";
const PLANTED_FONT = 'Planted Family Font';
const ff = (args: string[], input?: Buffer) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', ...args], { maxBuffer: 2 ** 30, ...(input ? { input } : {}) });
const j = (v: unknown) => String(JSON.stringify(v)).slice(0, 500);
const ms = (t0: bigint) => Number((process.hrtime.bigint() - t0) / 1000n) / 1000;

type Res = { status: number; body: any };
class Fail extends Error { constructor(m: string, public res?: Res) { super(m); } }
interface Fixtures { clips: [string, string, string]; still: string; cube: string; long: string }
interface Env {
  s: RunningServer; fx: Fixtures; rendered: boolean; mode: 'open' | 'guarded';
  owner(p: string, body?: unknown, method?: string): Promise<Res>;
  call(p: string, body?: unknown, token?: string, method?: string): Promise<Res>;
  mcp(token: string, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; code?: string; body: any }>;
  grant(mode: string): Promise<string>;
}
let envPromise: Promise<Env> | null = null;
let server: RunningServer | null = null;
process.once('exit', () => { try { fs.rmSync(art, { recursive: true, force: true }); } catch { /* best effort */ } });
const env = () => (envPromise ??= makeEnv());

function makeFixtures(dir: string): Fixtures {
  fs.mkdirSync(dir, { recursive: true });
  const clips = [1, 2, 3].map((k) => {
    const file = path.join(dir, `clip${k}.mp4`);
    // a different comment per file, so the three are three assets (content-addressed), not one
    ff(['-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=30:duration=2`, '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata', `comment=teach-proof clip ${k}`, '-y', file]);
    return file;
  }) as [string, string, string];
  const still = path.join(dir, 'still.png');
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=1`, '-frames:v', '1', '-y', still]);
  const cube = path.join(dir, 'identity.cube');
  fs.writeFileSync(cube, serializeCube(identityLut(17)));
  // check 12's template run: tpl.quote-card's backdrop slot needs 6 s of media (the 2 s clips are refused slot_too_short)
  const long = path.join(dir, 'long.mp4');
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=30:duration=7`, '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=7', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata', 'comment=teach-proof long', '-y', long]);
  return { clips, still, cube, long };
}

async function makeEnv(): Promise<Env> {
  fs.rmSync(art, { recursive: true, force: true });
  const fx = makeFixtures(path.join(art, 'fixtures'));
  const webDist = process.env.PF_TEACH_WEB_DIST ?? path.join(root, 'apps/web/dist');
  const s = await startServer({ port: 0, dataDir: path.join(art, 'data'), webDist });
  server = s;
  process.once('beforeExit', () => { void s.close(); });
  const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, connection: 'close', 'x-pf-owner-key': s.auth.tokens.owner } })).headers.get('set-cookie')!.split(';')[0]!;
  const request = async (p: string, headers: Record<string, string>, body?: unknown, method?: string): Promise<Res> => {
    const r = await fetch(`${s.url}/api/v1${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { connection: 'close', ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const owner: Env['owner'] = (p, body, method) => request(p, { origin: s.url, cookie }, body, method);
  const call: Env['call'] = (p, body, token = s.auth.tokens.agent, method) => request(p, { authorization: `Bearer ${token}` }, body, method);
  let id = 0;
  const mcp: Env['mcp'] = async (token, name, args) => {
    const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { connection: 'close', authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
    const text = await r.text();
    const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
    let body: any = null;
    try { body = JSON.parse(msg.result?.content?.[0]?.text ?? 'null'); } catch { body = msg.result?.content?.[0]?.text ?? msg.error; }
    return { isError: !!msg.result?.isError || !!msg.error, code: body?.error?.code ?? body?.code, body };
  };
  const grant: Env['grant'] = async (mode) => { const r = await owner('/grants', { name: `teach-${mode}-${Math.random().toString(36).slice(2, 8)}`, mode }); if (r.status !== 201) throw new Error(`grant: ${r.status} ${j(r.body)}`); return r.body.token as string; };
  const autonomy = await call('/autonomy', undefined, s.auth.tokens.observer);
  const mode = autonomy.body?.mode === 'open' ? 'open' : 'guarded';
  return { s, fx, rendered: fs.existsSync(path.join(webDist, 'render.html')), mode, owner, call, mcp, grant };
}

// ---------- helpers ----------
const must = (r: Res, what: string, want = [200, 201]) => { if (!want.includes(r.status)) throw new Fail(`${what} → ${r.status} ${j(r.body?.error ?? r.body)}`, r); return r.body; };
/** Not built yet: the route's 501 teach_not_built, or apply_lesson's own notBuilt refusal (422 unknown_op). Thrown so the check waits. */
const isNotBuilt = (r: Res) => r.body?.error?.code === 'teach_not_built' || (r.body?.error?.code === 'unknown_op' && /not built/.test(String(r.body?.error?.message)));
const built = (r: Res, what: string): Res => { if (isNotBuilt(r)) throw new Fail(`${what}: ${r.body.error.code}`, r); return r; };
const fails = (list: (string | false | null | undefined)[]): true | string => { const f = list.filter((x): x is string => typeof x === 'string'); return f.length ? f.join('; ') : true; };
async function guardedRun(fn: (e: Env) => Promise<true | string>): Promise<true | string> {
  let e: Env;
  try { e = await env(); } catch (x) { return `BLOCKED: the proof's server or fixtures could not be made here: ${(x as Error).message}`; }
  try { return await fn(e); } catch (x) {
    const res = x instanceof Fail ? x.res : undefined;
    if (res && isNotBuilt(res)) return `waits for W1 (teach_not_built): ${(x as Error).message}`;
    return (x as Error).message.startsWith('BLOCKED') ? (x as Error).message : `error: ${(x as Error).message}`;
  }
}
const getDoc = async (e: Env, pid: string): Promise<{ doc: ProjectDocument; revision: number }> => { const b = must(await e.owner(`/projects/${pid}`), 'project'); return { doc: b.project, revision: b.revision }; };
const canonical = (d: ProjectDocument) => JSON.stringify(d);
async function upload(e: Env, pid: string, file: string): Promise<string> {
  const r = await fetch(`${e.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${e.s.auth.tokens.agent}`, connection: 'close', 'x-filename': encodeURIComponent(path.basename(file)) }, body: new Uint8Array(fs.readFileSync(file)) });
  const b = (await r.json()) as any;
  const id = b.assetId ?? b.asset?.id;
  if (!id) throw new Error(`upload of ${path.basename(file)}: ${r.status} ${j(b)}`);
  // every check counts revisions or compares documents around ONE edit: the import's automatic scene-cut run (a background commit,
  // server:understand) lands first, so it is never counted as part of the edit (checks 3, 5 and 9 failed so under load, 2026-12-02)
  await settleAutoAnalysis(e.s.store, pid);
  return id as string;
}
const newProject = async (e: Env, name: string, rate = R30) => must(await e.owner('/projects', { name, width: W, height: H, frameRate: rate }), 'create project').project.id as string;
const tx = async (e: Env, pid: string, ops: unknown[]) => must(built(await e.owner(`/projects/${pid}/transactions`, { ops }), 'transaction'), 'transaction');
const derive = async (e: Env, pid: string, clipId: string): Promise<DerivedLessonView> => must(built(await e.owner(`/projects/${pid}/clips/${clipId}/lesson`), 'derive'), 'derive');
const clipOf = (doc: ProjectDocument, id: string): Clip => { const f = findClip(doc, id); if (!f) throw new Error(`clip ${id} not in the document`); return f.clip; };
const soundOf = (doc: ProjectDocument, id: string): string | null => partnersOf(doc, clipOf(doc, id))[0]?.clip.id ?? null;
const gradeOf = (c: Clip) => ((c as any).effects ?? []).find((x: any) => x.type === 'color.grade')?.params ?? null;
const apply = (args: ApplyLessonArgs) => ({ op: 'apply_lesson', args });
const outputOf = (commit: any): ApplyLessonOutput => commit.results?.[0]?.output as ApplyLessonOutput;
const addClip = (assetId: string, start: number, frames: number) => ({ op: 'add_clip', args: { assetId, start: f30(start), duration: f30(frames) } });

/**
 * The main scene of checks 2–6 (made once): project P at 30 fps with A (0), B (60), C (120) and the still S (180), 60 frames each,
 * and a title Tt at 0–30 frames on its own track. The owner's edits of check 2 on A (and A's sound), then the derive.
 */
interface Scene { pid: string; assets: { a: string; b: string; c: string; still: string }; A: string; B: string; C: string; S: string; Tt: string; Asound: string; lesson: DerivedLessonView; title: DerivedLessonView }
let scenePromise: Promise<Scene> | null = null;
const scene = (e: Env) => (scenePromise ??= makeScene(e).catch((x) => { scenePromise = null; throw x; }));
async function makeScene(e: Env): Promise<Scene> {
  const pid = await newProject(e, 'teach proof');
  const a = await upload(e, pid, e.fx.clips[0]), b = await upload(e, pid, e.fx.clips[1]), c = await upload(e, pid, e.fx.clips[2]), still = await upload(e, pid, e.fx.still);
  const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(a, 0, 60), addClip(b, 60, 60), addClip(c, 120, 60), addClip(still, 180, 60), { op: 'add_text', args: { text: 'x', start: T.ZERO, duration: f30(30) } }] }), 'place the clips');
  const [A, B, C, S, Tt] = made.results.map((r: any) => r.output.clipId as string) as [string, string, string, string, string];
  const { doc } = await getDoc(e, pid);
  const Asound = soundOf(doc, A);
  if (!Asound) throw new Error('the clip fixture has no linked sound clip (ffmpeg made it with a tone)');
  // check 2's edits, each its own transaction as the editor makes them
  await tx(e, pid, [{ op: 'trim_clip', args: { clipId: A, edge: 'start', to: f30(10) } }]);
  await tx(e, pid, [{ op: 'apply_look', args: { clipId: A, lookId: LOOK } }]);
  await tx(e, pid, [{ op: 'set_clip_gain', args: { clipId: Asound, gain: 0.7 } }]);
  await tx(e, pid, [{ op: 'set_clip_fades', args: { clipId: Asound, fadeIn: T.rt(1, 2) } }]);
  await tx(e, pid, [{ op: 'move_clip', args: { clipId: A, start: T.ZERO } }]);
  await tx(e, pid, [{ op: 'update_text', args: { clipId: Tt, text: PLANTED_WORD } }]);
  const lesson = await derive(e, pid, A);
  const title = await derive(e, pid, Tt);
  return { pid, assets: { a, b, c, still }, A, B, C, S, Tt, Asound, lesson, title };
}

/** The apply of check 3 (made once): the lesson's every part on B, C and the still, from the owner's session. */
interface Applied { before: { doc: ProjectDocument; revision: number }; after: { doc: ProjectDocument; revision: number }; commit: any; args: ApplyLessonArgs; txRows: number }
let appliedPromise: Promise<Applied> | null = null;
const applied = (e: Env) => (appliedPromise ??= (async () => {
  const sc = await scene(e);
  const before = await getDoc(e, sc.pid);
  const args = lessonArgsOf(sc.lesson, sc.lesson.parts.map((p) => p.key), [sc.B, sc.C, sc.S]);
  const hist0 = must(await e.owner(`/projects/${sc.pid}/history?since=${before.revision}`), 'history').events.length;
  const commit = await tx(e, sc.pid, [apply(args)]);
  const after = await getDoc(e, sc.pid);
  const hist1 = must(await e.owner(`/projects/${sc.pid}/history?since=${before.revision}`), 'history').events.length;
  return { before, after, commit, args, txRows: hist1 - hist0 };
})().catch((x) => { appliedPromise = null; throw x; }));

export const TEACH_PROOF_SERVER: TeachProofPart = {
  built: LESSON_SERVER_BUILT,
  checks: {
    // 1 ---------------------------------------------------------------------------------------------------------------------------
    1: () => guardedRun(async () => {
      let unit = '';
      try { execFileSync('pnpm', ['exec', 'vitest', 'run', 'packages/core/src/lessonContracts.test.ts'], { cwd: root, stdio: 'pipe', env: { ...process.env, PF_MODE: 'guarded' }, maxBuffer: 2 ** 26 }); }
      catch (x) { unit = `lessonContracts.test.ts failed: ${String((x as any).stdout ?? '').slice(-400)}`; }
      const ops = listOps();
      const missing = ops.filter((o) => !Object.hasOwn(LEARN, o.name)).map((o) => o.name);
      const internal = LEARNABLE_OPS.filter((op) => getOp(op)?.internal);
      const never = ['add_person', 'update_person', 'remove_person', 'add_source_range', 'update_source_range', 'remove_source_range', 'set_redact_region', 'create_motion_track', 'attach_motion_track', 'edit_motion_track', 'remove_motion_track'];
      const learnedNever = never.filter((op) => LEARNABLE_OPS.includes(op));
      console.log(`  1: ${ops.length} registered ops, every one with a row; ${LEARNABLE_OPS.length} learnable, none internal; lessonContracts.test.ts ${unit ? 'FAILED' : 'passed'}`);
      return fails([unit || null, missing.length > 0 && `ops without a LEARN row: ${missing.join(', ')}`, internal.length > 0 && `learnable internal ops: ${internal.join(', ')}`, learnedNever.length > 0 && `learnable people / range / privacy / motion-track ops: ${learnedNever.join(', ')}`]);
    }),
    // 2 ---------------------------------------------------------------------------------------------------------------------------
    2: () => guardedRun(async (e) => {
      const sc = await scene(e);
      const kinds = sc.lesson.parts.map((p) => p.kind);
      const both = JSON.stringify(sc.lesson) + JSON.stringify(sc.title);
      const move = sc.lesson.notLearned.find((r) => r.op === 'move_clip');
      const words = sc.title.notLearned.find((r) => r.op === 'update_text');
      console.log(`  2: parts ${kinds.join(' → ')}; not learned ${sc.lesson.notLearned.map((r) => `${r.op}:${r.reason}`).join(', ') || 'none'}; title ${sc.title.notLearned.map((r) => `${r.op}:${r.reason}`).join(', ') || 'none'}; window ${j(sc.lesson.window)}`);
      return fails([
        JSON.stringify(kinds) !== JSON.stringify(['trim', 'look', 'gain', 'fades']) && `parts are ${j(kinds)}, not trim → look → gain → fades`,
        move?.reason !== 'placement' && `move_clip is ${j(move)} in the not-learned list, not placement`,
        words?.reason !== 'words' && `the title word is ${j(words)}, not listed as words`,
        both.includes(PLANTED_WORD) && 'the planted title word is in a derive answer',
        both.includes(sc.assets.a) && 'an asset id is in the derive answer',
      ]);
    }),
    // 3 ---------------------------------------------------------------------------------------------------------------------------
    3: () => guardedRun(async (e) => {
      const sc = await scene(e);
      const ap = await applied(e);
      const out = outputOf(ap.commit);
      const b0 = ap.before.doc, b1 = ap.after.doc;
      const tenFrames = f30(10);
      const bad: (string | false)[] = [ap.after.revision !== ap.before.revision + 1 && `revision ${ap.before.revision} → ${ap.after.revision}, not +1`, ap.txRows !== 1 && `${ap.txRows} transactions, not one`];
      const gradeA = gradeOf(clipOf(b0, sc.A));
      for (const id of [sc.B, sc.C]) {
        const was = clipOf(b0, id) as any, now = clipOf(b1, id) as any;
        if (!T.eq(now.start, T.add(was.start, tenFrames))) bad.push(`${id} starts at ${j(now.start)}, not ${j(T.add(was.start, tenFrames))}`);
        if (!T.eq(now.sourceIn, T.add(was.sourceIn, tenFrames))) bad.push(`${id} source in-point ${j(now.sourceIn)}, not ${j(T.add(was.sourceIn, tenFrames))}`);
        if (JSON.stringify(gradeOf(now)) !== JSON.stringify(gradeA)) bad.push(`${id} grade ${j(gradeOf(now))} differs from A's ${j(gradeA)}`);
        const snd = soundOf(b1, id);
        const s = snd ? clipOf(b1, snd) as any : null;
        if (!s || s.gain !== 0.7 || !s.fadeIn || !T.eq(s.fadeIn, T.rt(1, 2))) bad.push(`${id}'s sound: gain ${s?.gain}, fadeIn ${j(s?.fadeIn)}`);
      }
      const still = clipOf(b1, sc.S);
      const stillSkips = out.skipped.filter((x) => x.clipId === sc.S).map((x) => `${x.part}:${x.code}`).sort();
      const gainKey = sc.lesson.parts.find((p) => p.kind === 'gain')?.key, fadesKey = sc.lesson.parts.find((p) => p.kind === 'fades')?.key;
      if (JSON.stringify(stillSkips) !== JSON.stringify([`${fadesKey}:no_sound`, `${gainKey}:no_sound`].sort())) bad.push(`the still's skips are ${j(stillSkips)}`);
      if (JSON.stringify(gradeOf(still)) !== JSON.stringify(gradeA)) bad.push(`the still's grade ${j(gradeOf(still))} differs from A's`);
      console.log(`  3: one transaction r${ap.before.revision} → r${ap.after.revision}; applied ${out.applied.length} pairs, skipped ${j(out.skipped.map((x) => `${x.clipId}/${x.part}:${x.code}`))}, rounded ${out.rounded.length}`);
      return fails(bad);
    }),
    // 4 ---------------------------------------------------------------------------------------------------------------------------
    4: () => guardedRun(async (e) => {
      const ap = await applied(e);
      if (!LESSON_OPS_BUILT) throw new Fail('planApplyLesson', { status: 501, body: { error: { code: 'teach_not_built' } } });
      const plan = planApplyLesson(ap.before.doc, ap.args);
      const sc = await scene(e);
      // the plan on the document as it was before the commit (the dialog's rows), against the commit's own output
      const out = outputOf(ap.commit);
      const same = JSON.stringify(plan) === JSON.stringify({ applied: out.applied, skipped: out.skipped, rounded: out.rounded });
      // and the dialog's dry run through the route, now on the applied document against fresh targets, equals the plan there too
      const now = await getDoc(e, sc.pid);
      const args2 = { ...ap.args, targets: [sc.C, sc.S] };
      const dry = must(built(await e.owner(`/projects/${sc.pid}/operations/validate`, { ops: [apply(args2)] }), 'dry run'), 'dry run');
      const plan2 = planApplyLesson(now.doc, args2);
      const d = outputOf(dry);
      const same2 = !!d && JSON.stringify(plan2) === JSON.stringify({ applied: d.applied, skipped: d.skipped, rounded: d.rounded });
      console.log(`  4: plan vs commit: ${plan.applied.length}/${plan.skipped.length}/${plan.rounded.length} rows, ${same ? 'equal' : 'DIFFERENT'}; plan vs dry run on the applied document: ${same2 ? 'equal' : 'DIFFERENT'}`);
      return fails([!same && `plan ${j(plan)} differs from the commit ${j(out)}`, !same2 && `plan ${j(plan2)} differs from the dry run ${j(outputOf(dry))}`]);
    }),
    // 5 ---------------------------------------------------------------------------------------------------------------------------
    5: () => guardedRun(async (e) => {
      const sc = await scene(e);
      const ap = await applied(e);
      const cur = await getDoc(e, sc.pid);
      if (cur.revision !== ap.after.revision) throw new Error(`the project moved after the apply (r${ap.after.revision} → r${cur.revision}); check 5 runs right after check 3`);
      must(await e.owner(`/projects/${sc.pid}/undo`, {}), 'undo');
      const undone = await getDoc(e, sc.pid);
      must(await e.owner(`/projects/${sc.pid}/redo`, {}), 'redo');
      const redone = await getDoc(e, sc.pid);
      const replay = must(await e.owner(`/projects/${sc.pid}?revision=${redone.revision}`), 'replay').project as ProjectDocument;
      console.log(`  5: undo r${undone.revision}, redo r${redone.revision}; undo = before: ${canonical(undone.doc) === canonical(ap.before.doc)}; redo = apply: ${canonical(redone.doc) === canonical(ap.after.doc)}; replay = stored: ${canonical(replay) === canonical(redone.doc)}`);
      return fails([canonical(undone.doc) !== canonical(ap.before.doc) && 'undo does not give back the document before the apply', canonical(redone.doc) !== canonical(ap.after.doc) && 'redo does not give the applied document', canonical(replay) !== canonical(redone.doc) && 'the replay from the op log differs from the stored document']);
    }),
    // 6 ---------------------------------------------------------------------------------------------------------------------------
    6: () => guardedRun(async (e) => {
      const sc = await scene(e);
      await applied(e);
      if (!e.rendered) return 'BLOCKED: no web bundle (render.html) here, so no frame can be rendered; run pnpm build';
      // the twin: a project with B′ alone, placed as B was, given the same four edits by hand
      const twin = await newProject(e, 'teach proof twin');
      const b2 = await upload(e, twin, e.fx.clips[1]);
      const placed = must(await e.owner(`/projects/${twin}/transactions`, { ops: [addClip(b2, 60, 60)] }), 'place B′');
      const B2 = placed.results[0].output.clipId as string;
      const snd = soundOf((await getDoc(e, twin)).doc, B2)!;
      await tx(e, twin, [{ op: 'trim_clip', args: { clipId: B2, edge: 'start', to: f30(70) } }]);
      await tx(e, twin, [{ op: 'apply_look', args: { clipId: B2, lookId: LOOK } }]);
      await tx(e, twin, [{ op: 'set_clip_gain', args: { clipId: snd, gain: 0.7 } }]);
      await tx(e, twin, [{ op: 'set_clip_fades', args: { clipId: snd, fadeIn: T.rt(1, 2) } }]);
      const index = 95; // inside B (70–120 after the trim) and nothing else on screen at that frame in either project
      const one = await e.owner(`/projects/${sc.pid}/frame?index=${index}`), two = await e.owner(`/projects/${twin}/frame?index=${index}`);
      for (const r of [one, two]) if (r.status === 422 && r.body?.error?.code === 'render_blocked') return `BLOCKED: render_blocked — this renderer gives no graphics adapter for the look (C13): ${j(r.body.error.message)}`;
      if (one.status !== 200 || two.status !== 200) return `frame → ${one.status} / ${two.status} ${j(one.body?.error ?? two.body?.error)}`;
      const rgb = (png: Buffer) => ff(['-f', 'png_pipe', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], png);
      const x = rgb(one.body as Buffer), y = rgb(two.body as Buffer);
      let differ = 0, max = 0;
      for (let i = 0; i < Math.min(x.length, y.length); i++) { const d = Math.abs(x[i]! - y[i]!); if (d) differ++; if (d > max) max = d; }
      console.log(`  6: frame ${index} of B after the lesson vs the twin B′ by hand: ${x.length} bytes each, ${differ} differ (largest ${max}); sha ${createHash('sha256').update(x).digest('hex').slice(0, 12)} / ${createHash('sha256').update(y).digest('hex').slice(0, 12)}`);
      return fails([x.length !== y.length && `sizes ${x.length} / ${y.length}`, differ > 0 && `${differ} bytes differ (largest ${max})`]);
    }),
    // 7 ---------------------------------------------------------------------------------------------------------------------------
    7: () => guardedRun(async (e) => {
      const p30 = await newProject(e, 'teach proof 30');
      const a30 = await upload(e, p30, e.fx.clips[0]);
      const E = must(await e.owner(`/projects/${p30}/transactions`, { ops: [addClip(a30, 0, 60)] }), 'place E').results[0].output.clipId as string;
      await tx(e, p30, [{ op: 'trim_clip', args: { clipId: E, edge: 'start', to: f30(3) } }]);
      await tx(e, p30, [{ op: 'trim_clip', args: { clipId: E, edge: 'start', to: f30(6) } }]);
      const lesson = await derive(e, p30, E);
      const trims = lesson.parts.filter((p) => p.kind === 'trim');
      const steps = trims.flatMap((p) => p.steps);
      const by = (steps[0]?.args.to as any)?.by;
      const p25 = await newProject(e, 'teach proof 25', R25);
      const a25 = await upload(e, p25, e.fx.clips[1]);
      const F = must(await e.owner(`/projects/${p25}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: a25, start: T.frameTime(25, R25), duration: T.frameTime(40, R25) } }] }), 'place F').results[0].output.clipId as string;
      const was = clipOf((await getDoc(e, p25)).doc, F) as any;
      // the derived arguments, sent from the OWNER's session to the other project (saved lessons are cut from version 1)
      const commit = await tx(e, p25, [apply(lessonArgsOf(lesson, trims.map((p) => p.key), [F]))]);
      const now = clipOf((await getDoc(e, p25)).doc, F) as any;
      const want = T.add(was.start, T.frameTime(5, R25));
      const out = outputOf(commit);
      console.log(`  7: two 3-frame start trims at 30 fps → ${steps.length} step(s), by ${j(by)}; at 25 fps the start moved ${j(was.start)} → ${j(now.start)} (5 frames = ${j(want)}); rounded rows ${j(out.rounded)} (1/5 s is exactly 5 frames at 25 fps; unmerged, 3/30 s = 2.5 frames would round to 3 twice = 6)`);
      return fails([
        steps.length !== 1 && `${steps.length} trim steps, not one merged step`,
        !(by && T.eq(by, T.rt(1, 5))) && `by is ${j(by)}, not 1/5 s`,
        !T.eq(now.start, want) && `the start is ${j(now.start)}, not ${j(want)} (5 frames later)`,
        out.rounded.length !== 0 && `rounded rows ${j(out.rounded)} for a time the 25 fps rate holds exactly`,
      ]);
    }),
    // 8 ---------------------------------------------------------------------------------------------------------------------------
    8: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof carried');
      const v = await upload(e, pid, e.fx.clips[2]);
      const lut = await upload(e, pid, e.fx.cube);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), { op: 'add_text', args: { text: 'y', start: T.ZERO, duration: f30(30) } }] }), 'place D');
      const [D, Ti] = made.results.map((r: any) => r.output.clipId as string) as [string, string];
      const Ds = soundOf((await getDoc(e, pid)).doc, D)!;
      await tx(e, pid, [{ op: 'add_effect', args: { clipId: D, type: 'stylize.date-stamp', params: { text: PLANTED_DATE } } }]);
      await tx(e, pid, [{ op: 'add_effect', args: { clipId: D, type: 'color.lut', params: { lut } } }]);
      await tx(e, pid, [{ op: 'add_audio_effect', args: { clipId: Ds, type: 'cleanup.denoise', params: { source: v } } }]);
      await tx(e, pid, [{ op: 'update_text', args: { clipId: Ti, style: { fontFamily: PLANTED_FONT } } }]);
      const onD = await derive(e, pid, D), onTi = await derive(e, pid, Ti);
      const text = JSON.stringify(onD) + JSON.stringify(onTi);
      const reasons = [...onD.notLearned, ...onTi.notLearned].map((r) => `${r.op}:${r.reason}`);
      // crafted lessons carrying each of them: refused by validation before anything runs (422 invalid_args, the font its own refusal)
      const target = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 60, 60)] }), 'place a target').results[0].output.clipId as string;
      const rev0 = (await getDoc(e, pid)).revision;
      const crafted: [string, ApplyLessonArgs][] = [
        ['date text', { sourceClipId: D, targets: [target], parts: [{ key: 'e', kind: 'effect', steps: [{ op: 'add_effect', args: { clipId: { $slot: 'clip' }, type: 'stylize.date-stamp', params: { text: PLANTED_DATE } } }] }] }],
        ['lut id', { sourceClipId: D, targets: [target], parts: [{ key: 'e', kind: 'effect', steps: [{ op: 'add_effect', args: { clipId: { $slot: 'clip' }, type: 'color.lut', params: { lut } } }] }] }],
        ['denoise profile', { sourceClipId: D, targets: [target], parts: [{ key: 's', kind: 'soundFx', steps: [{ op: 'add_audio_effect', args: { clipId: { $slot: 'sound' }, type: 'cleanup.denoise', params: { source: v } } }] }] }],
        ['free font', { sourceClipId: Ti, targets: [target], parts: [{ key: 't', kind: 'title', steps: [{ op: 'update_text', args: { clipId: { $slot: 'clip' }, style: { fontFamily: PLANTED_FONT } } }] }] }],
      ];
      const refused: string[] = [];
      for (const [what, args] of crafted) {
        const r = await e.owner(`/projects/${pid}/transactions`, { ops: [apply(args)] });
        if (r.status !== 422 || r.body?.error?.code !== 'invalid_args') refused.push(`${what}: ${r.status} ${j(r.body?.error?.code)}`);
      }
      const rev1 = (await getDoc(e, pid)).revision;
      console.log(`  8: not learned ${reasons.join(', ') || 'none'}; crafted refusals ${crafted.length - refused.length}/${crafted.length}`);
      return fails([
        text.includes(PLANTED_DATE) && 'the typed date is in a derive answer',
        text.includes(lut) && 'the colour table id is in a derive answer',
        text.includes(v) && 'the asset id the noise was measured on is in a derive answer',
        text.includes(PLANTED_FONT) && 'the free font name is in a derive answer',
        !reasons.includes('add_effect:param_asset') && 'the LUT effect is not listed param_asset',
        !reasons.includes('add_audio_effect:param_measured') && 'the denoise is not listed param_measured',
        refused.length > 0 && `crafted lessons not refused: ${refused.join('; ')}`,
        rev1 !== rev0 && `the crafted lessons changed the project (r${rev0} → r${rev1})`,
      ]);
    }),
    // 9 ---------------------------------------------------------------------------------------------------------------------------
    9: () => guardedRun(async (e) => {
      const sc = await scene(e);
      const pid = await newProject(e, 'teach proof locked');
      const v = await upload(e, pid, e.fx.clips[0]);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), { op: 'add_track', args: { kind: 'video' } }] }), 'place');
      const X = made.results[0].output.clipId as string;
      const trackId = made.results[1].output.trackId as string;
      const Y = must(await e.owner(`/projects/${pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: v, start: f30(60), duration: f30(60), trackId, withLinkedAudio: false } }] }), 'place on the second track').results[0].output.clipId as string;
      await tx(e, pid, [{ op: 'update_track', args: { trackId, locked: true } }]);
      const picture = sc.lesson.parts.filter((p) => p.kind === 'look' || p.kind === 'trim').map((p) => p.key);
      const both = await tx(e, pid, [apply(lessonArgsOf(sc.lesson, picture, [X, Y]))]);
      const out = outputOf(both);
      const ySkips = out.skipped.filter((x) => x.clipId === Y).map((x) => x.code);
      const rev0 = (await getDoc(e, pid)).revision;
      const alone = built(await e.owner(`/projects/${pid}/transactions`, { ops: [apply(lessonArgsOf(sc.lesson, picture, [Y]))] }), 'apply to the locked clip alone');
      const rev1 = (await getDoc(e, pid)).revision;
      console.log(`  9: X applied ${out.applied.filter((x) => x.clipId === X).length} part(s); Y on a locked track skipped ${j(ySkips)}; Y alone → ${alone.status} ${alone.body?.error?.code}`);
      return fails([
        out.applied.filter((x) => x.clipId === X).length !== picture.length && `X: ${j(out.applied)}`,
        (ySkips.length !== picture.length || ySkips.some((c) => c !== 'track_locked')) && `Y's skips are ${j(ySkips)}`,
        !(alone.status === 422 && alone.body?.error?.code === 'incompatible') && `applying to the locked clip alone → ${alone.status} ${j(alone.body?.error)}`,
        rev1 !== rev0 && 'the refused apply changed the project',
      ]);
    }),
    // 10 --------------------------------------------------------------------------------------------------------------------------
    10: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof strobe');
      const v = await upload(e, pid, e.fx.clips[0]);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), addClip(v, 60, 60)] }), 'place');
      const [Src, Tg] = made.results.map((r: any) => r.output.clipId as string) as [string, string];
      const before = clipOf((await getDoc(e, pid)).doc, Tg);
      // CRAFTED (labelled: the op log cannot hold a strobe at rate 4, add_effect's own schema refuses it, teach-verify C15)
      const args: ApplyLessonArgs = { sourceClipId: Src, targets: [Tg], parts: [
        { key: 'move', kind: 'transform', steps: [{ op: 'set_clip_transform', args: { clipId: { $slot: 'clip' }, transform: { x: 0.1 } } }] },
        { key: 'flash', kind: 'effect', steps: [{ op: 'add_effect', args: { clipId: { $slot: 'clip' }, type: 'light.strobe', params: { rate: 4 } } }] },
      ] };
      const commit = await tx(e, pid, [apply(args)]);
      const out = outputOf(commit);
      const after = clipOf((await getDoc(e, pid)).doc, Tg) as any;
      const skip = out.skipped.find((x) => x.part === 'flash');
      const sameEffects = JSON.stringify((before as any).effects ?? []) === JSON.stringify(after.effects ?? []);
      const { transform: _a, ...restBefore } = before as any, { transform: _b, ...restAfter } = after;
      console.log(`  10: crafted strobe at rate 4 → ${j(skip)}; transform part applied: ${out.applied.some((x) => x.part === 'move')}; the target's effects unchanged: ${sameEffects}`);
      return fails([
        !skip && 'the strobe part was not skipped',
        skip && skip.code !== 'invalid_args' && `the strobe was skipped ${skip.code}, not by the effect's own schema (invalid_args)`,
        !out.applied.some((x) => x.part === 'move') && 'the transform part was not applied',
        !sameEffects && 'the strobe pair was not put back exactly (the effect list changed)',
        JSON.stringify(restBefore) !== JSON.stringify(restAfter) && 'something besides the transform changed on the target',
      ]);
    }),
    // 11 --------------------------------------------------------------------------------------------------------------------------
    11: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof governance');
      const v = await upload(e, pid, e.fx.clips[0]);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), addClip(v, 60, 60)] }), 'place');
      const [Src, Tg] = made.results.map((r: any) => r.output.clipId as string) as [string, string];
      // the upload's automatic analysis commits a background row (server:understand) when it ends: let it end before rev0 is read,
      // so «the revision is unchanged» measures the refused agent edits only (it failed twice here under load, 2026-12-02)
      await settleAutoAnalysis(e.s.store, pid);
      const args: ApplyLessonArgs = { sourceClipId: Src, targets: [Tg], parts: [{ key: 'move', kind: 'transform', steps: [{ op: 'set_clip_transform', args: { clipId: { $slot: 'clip' }, transform: { scale: 1.2 } } }] }] };
      const proposals = async () => (must(await e.owner(`/projects/${pid}/proposals`), 'proposals').proposals as unknown[]).length;
      const rev0 = (await getDoc(e, pid)).revision, prp0 = await proposals();
      const bad: (string | false)[] = [];
      const refusedAll = async (token: string, who: string, code: string) => {
        for (const [p, body] of [[`/projects/${pid}/transactions`, { ops: [apply(args)] }], [`/projects/${pid}/operations/validate`, { ops: [apply(args)] }], [`/projects/${pid}/transactions`, { ops: [{ op: 'apply_transaction', args: { ops: [apply(args)] } }] }], [`/projects/${pid}/proposals`, { ops: [apply(args)] }]] as const) {
          const r = await e.call(p, body, token);
          if (r.status !== 403 || r.body?.error?.code !== code) bad.push(`${who} POST ${p.split('/').pop()} → ${r.status} ${r.body?.error?.code}`);
        }
        const m = await e.mcp(token, 'apply_lesson', { projectId: pid, ...args });
        if (!m.isError || m.code !== code) bad.push(`${who} MCP apply_lesson → ${m.code ?? 'no error'}`);
      };
      const propose = await e.grant('propose');
      // a propose-mode grant is never stamped open: refused in both modes
      await refusedAll(propose, 'propose grant', 'lesson_owner_only');
      const deriveAs = async (token: string) => e.call(`/projects/${pid}/clips/${Src}/lesson`, undefined, token);
      const obs = await deriveAs(e.s.auth.tokens.observer);
      if (obs.status !== 403 || obs.body?.error?.code !== 'owner_required') bad.push(`the observer's derive → ${obs.status} ${obs.body?.error?.code}`);
      if (e.mode === 'guarded') {
        for (const t of [await e.grant('edit'), await e.grant('autopilot'), e.s.auth.tokens.agent]) await refusedAll(t, 'agent', 'lesson_owner_only');
        const d = await deriveAs(e.s.auth.tokens.agent);
        if (d.status !== 403 || d.body?.error?.code !== 'owner_required') bad.push(`an agent's derive → ${d.status} ${d.body?.error?.code}`);
        const m = await e.mcp(e.s.auth.tokens.agent, 'derive_lesson', { projectId: pid, clipId: Src });
        if (!m.isError || m.code !== 'owner_required') bad.push(`an agent's MCP derive_lesson → ${m.code ?? 'no error'}`);
        if ((await getDoc(e, pid)).revision !== rev0) bad.push('an agent\'s apply_lesson changed the project');
      } else {
        // open (ADR-0036, gate A13 "O"): the built-in agent token is stamped open and acts as the owner's window does
        const d = built(await deriveAs(e.s.auth.tokens.agent), 'an open agent\'s derive');
        if (d.status !== 200 || d.body?.clipId !== Src) bad.push(`an open agent's derive → ${d.status} ${j(d.body?.error)}`);
        const m = await e.mcp(e.s.auth.tokens.agent, 'derive_lesson', { projectId: pid, clipId: Src });
        if (m.isError && m.code !== 'teach_not_built') bad.push(`an open agent's MCP derive_lesson → ${m.code}`);
        const r = built(await e.call(`/projects/${pid}/transactions`, { ops: [apply(args)] }), 'an open agent\'s apply_lesson');
        if (r.status !== 200 || (await getDoc(e, pid)).revision !== rev0 + 1) bad.push(`an open agent's apply_lesson → ${r.status} ${j(r.body?.error)}`);
      }
      if ((await proposals()) !== prp0) bad.push('a proposal was stored');
      // a hand-written add_person step inside the OWNER's apply_lesson
      const person = await e.owner(`/projects/${pid}/transactions`, { ops: [apply({ ...args, parts: [{ key: 'p', kind: 'gain', steps: [{ op: 'add_person', args: { name: 'x' } }] }] })] });
      if (person.status !== 403 || person.body?.error?.code !== 'forbidden_op') bad.push(`add_person inside the owner's lesson → ${person.status} ${person.body?.error?.code}`);
      console.log(`  11 (${e.mode} mode): ${bad.length ? `${bad.length} wrong answer(s)` : 'every answer as that mode promises'}`);
      return fails(bad);
    }),
    // 12 --------------------------------------------------------------------------------------------------------------------------
    12: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof window');
      const v = await upload(e, pid, e.fx.clips[0]);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), addClip(v, 60, 60), addClip(v, 120, 60)] }), 'place');
      const [P, Q, Rr] = made.results.map((r: any) => r.output.clipId as string) as [string, string, string];
      const tf = (clipId: string, transform: Record<string, number>) => ({ op: 'set_clip_transform', args: { clipId, transform } });
      const bad: (string | false)[] = [];
      const transformsOf = (l: DerivedLessonView) => l.parts.filter((p) => p.kind === 'transform').flatMap((p) => p.steps.map((s) => s.args.transform));
      // restored
      await tx(e, pid, [tf(P, { scale: 1.3 })]);
      const ver = must(await e.owner(`/projects/${pid}/versions`, { name: 'teach proof' }), 'save a version').version.id as string;
      await tx(e, pid, [tf(P, { rotation: 4 })]);
      must(await e.owner(`/projects/${pid}/versions/${ver}/restore`, {}), 'restore');
      await tx(e, pid, [tf(P, { x: 0.1 })]);
      const restored = await derive(e, pid, P);
      if (restored.window.stop !== 'restored' || JSON.stringify(transformsOf(restored)) !== JSON.stringify([{ x: 0.1 }])) bad.push(`restore: stop ${restored.window.stop}, transforms ${j(transformsOf(restored))}`);
      // pasted
      await tx(e, pid, [tf(Rr, { y: 0.2 })]);
      await tx(e, pid, [tf(Q, { scale: 1.5 })]);
      await tx(e, pid, [{ op: 'paste_attributes', args: { fromClipId: Rr, toClipIds: [Q], groups: ['transform'] } }]);
      await tx(e, pid, [tf(Q, { x: -0.1 })]);
      const pasted = await derive(e, pid, Q);
      if (pasted.window.stop !== 'pasted' || JSON.stringify(transformsOf(pasted)) !== JSON.stringify([{ x: -0.1 }])) bad.push(`paste: stop ${pasted.window.stop}, transforms ${j(transformsOf(pasted))}`);
      // proposal (an agent's, accepted by the owner)
      const propose = await e.grant('propose');
      await tx(e, pid, [tf(Rr, { scale: 1.2 })]);
      const prp = must(await e.call(`/projects/${pid}/proposals`, { ops: [tf(Rr, { x: 0.3 })] }, propose), 'propose');
      must(await e.owner(`/projects/${pid}/proposals/${prp.proposalId}/accept`, {}), 'accept');
      await tx(e, pid, [tf(Rr, { rotation: 2 })]);
      const proposal = await derive(e, pid, Rr);
      if (proposal.window.stop !== 'proposal' || JSON.stringify(transformsOf(proposal)) !== JSON.stringify([{ rotation: 2 }])) bad.push(`proposal: stop ${proposal.window.stop}, transforms ${j(transformsOf(proposal))}`);
      // template: the clip a template run made, then the owner's move
      const long = await upload(e, pid, e.fx.long);
      const run = must(await e.owner(`/projects/${pid}/templates/tpl.quote-card/apply`, { params: { media: [long] } }), 'template run');
      const slot = ((await getDoc(e, pid)).doc.recipeRuns[run.runId]!.slots ?? []).find((x) => x.key === 'backdrop')?.clipId;
      if (!slot) bad.push('the template run made no backdrop clip');
      else {
        await tx(e, pid, [tf(slot, { x: 0.05 })]);
        const template = await derive(e, pid, slot);
        if (template.window.stop !== 'template') bad.push(`template: stop ${template.window.stop}`);
      }
      // undone rows are never learned
      const u = await newProject(e, 'teach proof undone');
      const uv = await upload(e, u, e.fx.clips[0]);
      const U = must(await e.owner(`/projects/${u}/transactions`, { ops: [addClip(uv, 0, 60)] }), 'place').results[0].output.clipId as string;
      await tx(e, u, [tf(U, { scale: 2 })]);
      must(await e.owner(`/projects/${u}/undo`, {}), 'undo');
      const undone = await derive(e, u, U);
      if (undone.parts.length) bad.push(`an undone row was learned: ${j(undone.parts.map((p) => p.kind))}`);
      // the route reads at most the newest 400 rows
      const many = await newProject(e, 'teach proof 450 rows');
      const mv = await upload(e, many, e.fx.clips[0]);
      const M = must(await e.owner(`/projects/${many}/transactions`, { ops: [addClip(mv, 0, 60), { op: 'add_text', args: { text: 'z', start: T.ZERO, duration: f30(30) } }] }), 'place').results;
      const [Mc, Mt] = [M[0].output.clipId as string, M[1].output.clipId as string];
      for (let i = 0; i < 450; i++) must(await e.owner(`/projects/${many}/transactions`, { ops: [tf(Mt, { x: ((i % 40) + 1) / 100 })] }), 'a row');
      await tx(e, many, [tf(Mc, { y: 0.1 })]);
      const wide = await derive(e, many, Mc);
      if (wide.window.scannedRows > LESSON_LIMITS.scanRows) bad.push(`the route covered ${wide.window.scannedRows} rows`);
      if (wide.window.stop !== 'scan_limit') bad.push(`the 452-row project's window stops at ${wide.window.stop}, not scan_limit (the clip's creation is outside the newest 400 rows)`);
      console.log(`  12: stops ${restored.window.stop} / ${pasted.window.stop} / ${proposal.window.stop} / template; undone learned ${undone.parts.length}; 452-row project: scanned ${wide.window.scannedRows}, stop ${wide.window.stop}`);
      return fails(bad);
    }),
    // 13 --------------------------------------------------------------------------------------------------------------------------
    13: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof timing');
      const v = await upload(e, pid, e.fx.clips[0]);
      const src = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60)] }), 'place the source').results[0].output.clipId as string;
      const targets: string[] = [];
      for (let k = 0; k < 2; k++) {
        const r = must(await e.owner(`/projects/${pid}/transactions`, { ops: Array.from({ length: 100 }, (_, i) => addClip(v, 60 + (k * 100 + i) * 60, 60)) }), 'place 100 targets');
        targets.push(...r.results.map((x: any) => x.output.clipId as string));
      }
      const srcSound = soundOf((await getDoc(e, pid)).doc, src)!;
      // fill the newest 400 rows with edits of the source's sound, then the four parts' edits
      for (let i = 0; i < 396; i++) must(await e.owner(`/projects/${pid}/transactions`, { ops: [{ op: 'set_clip_gain', args: { clipId: srcSound, gain: 0.5 + (i % 10) / 100 } }] }), 'a row');
      await tx(e, pid, [{ op: 'trim_clip', args: { clipId: src, edge: 'start', to: f30(10) } }]);
      await tx(e, pid, [{ op: 'apply_look', args: { clipId: src, lookId: LOOK } }]);
      await tx(e, pid, [{ op: 'set_clip_gain', args: { clipId: srcSound, gain: 0.7 } }]);
      await tx(e, pid, [{ op: 'set_clip_fades', args: { clipId: srcSound, fadeIn: T.rt(1, 2) } }]);
      let t0 = process.hrtime.bigint();
      const lesson = await derive(e, pid, src);
      const tDerive = ms(t0);
      const args = lessonArgsOf(lesson, lesson.parts.map((p) => p.key), targets);
      const { doc } = await getDoc(e, pid);
      if (!LESSON_OPS_BUILT) throw new Fail('planApplyLesson', { status: 501, body: { error: { code: 'teach_not_built' } } });
      t0 = process.hrtime.bigint();
      const plan = planApplyLesson(doc, args);
      const tPlan = ms(t0);
      t0 = process.hrtime.bigint();
      const commit = await tx(e, pid, [apply(args)]);
      const tCommit = ms(t0);
      const out = outputOf(commit);
      console.log(`  13 (ONE sample on this CPU, never generalised): derive over ${lesson.window.scannedRows} rows ${tDerive} ms (HTTP, the owner's session); plan of ${targets.length} targets × ${lesson.parts.length} parts ${tPlan} ms (in process); commit ${tCommit} ms (HTTP); applied ${out.applied.length} pairs, skipped ${out.skipped.length}`);
      return fails([lesson.parts.length !== 4 && `the lesson has ${lesson.parts.length} parts, not 4`, plan.applied.length !== out.applied.length && 'the plan and the commit differ in size']);
    }),
    // 14 --------------------------------------------------------------------------------------------------------------------------
    // the seed of saved skills (integration, lead 2026-11-26): an agent does the whole thing over MCP — derive_lesson on one clip,
    // then the apply_lesson op tool on two other clips. Open mode: it works, as one revision the agent's own undo takes back. Guarded
    // mode: both tools are refused with their codes (owner_required, lesson_owner_only) and nothing changes.
    14: () => guardedRun(async (e) => {
      const pid = await newProject(e, 'teach proof mcp');
      const v = await upload(e, pid, e.fx.clips[0]);
      const made = must(await e.owner(`/projects/${pid}/transactions`, { ops: [addClip(v, 0, 60), addClip(v, 60, 60), addClip(v, 120, 60)] }), 'place');
      const [Src, B, C] = made.results.map((r: any) => r.output.clipId as string) as [string, string, string];
      const d0 = (await getDoc(e, pid)).doc;
      const sound = soundOf(d0, Src)!;
      // the owner's own edits of the source (the window learns the owner's rows)
      await tx(e, pid, [{ op: 'set_clip_transform', args: { clipId: Src, transform: { scale: 1.25 } } }]);
      await tx(e, pid, [{ op: 'set_clip_gain', args: { clipId: sound, gain: 0.6 } }]);
      const before = await getDoc(e, pid);
      const agent = e.s.auth.tokens.agent;
      const derived = await e.mcp(agent, 'derive_lesson', { projectId: pid, clipId: Src });
      const bad: (string | false)[] = [];
      if (e.mode === 'guarded') {
        if (!derived.isError || derived.code !== 'owner_required') bad.push(`guarded: MCP derive_lesson → ${derived.code ?? 'no error'}`);
        const owners = await derive(e, pid, Src); // the owner's session derives; the agent tries to apply those arguments
        const m = await e.mcp(agent, 'apply_lesson', { projectId: pid, ...lessonArgsOf(owners, owners.parts.map((p) => p.key), [B, C]) });
        if (!m.isError || m.code !== 'lesson_owner_only') bad.push(`guarded: MCP apply_lesson → ${m.code ?? 'no error'}`);
        const after = await getDoc(e, pid);
        if (after.revision !== before.revision) bad.push(`guarded: the project moved r${before.revision} → r${after.revision}`);
        console.log(`  14 (guarded): MCP derive_lesson → ${derived.code}; MCP apply_lesson → ${m.code}; revision r${before.revision} → r${after.revision}`);
        return fails(bad);
      }
      if (derived.isError) { if (derived.code === 'teach_not_built') throw new Fail('derive_lesson', { status: 501, body: { error: { code: 'teach_not_built' } } }); return `open: MCP derive_lesson → ${derived.code} ${j(derived.body)}`; }
      const lesson = derived.body as DerivedLessonView;
      const kinds = lesson.parts.map((p) => p.kind);
      const m = await e.mcp(agent, 'apply_lesson', { projectId: pid, ...lessonArgsOf(lesson, lesson.parts.map((p) => p.key), [B, C]) });
      const after = await getDoc(e, pid);
      const out = m.body?.results?.[0]?.output as ApplyLessonOutput | undefined;
      for (const id of [B, C]) {
        const c = clipOf(after.doc, id) as any;
        if (c.transform?.scale !== 1.25) bad.push(`${id}: scale ${c.transform?.scale}, not 1.25`);
        const snd = soundOf(after.doc, id);
        const g = snd ? (clipOf(after.doc, snd) as any).gain : undefined;
        if (g !== 0.6) bad.push(`${id}'s sound: gain ${g}, not 0.6`);
      }
      const src = clipOf(after.doc, Src) as any;
      const srcSame = JSON.stringify(src) === JSON.stringify(clipOf(before.doc, Src));
      const u = await e.mcp(agent, 'undo', { projectId: pid });
      const undone = await getDoc(e, pid);
      const back = canonical(undone.doc) === canonical(before.doc);
      console.log(`  14 (open): MCP derive_lesson → parts ${kinds.join(' → ')}; MCP apply_lesson on 2 clips → r${before.revision} → r${after.revision}, applied ${out?.applied.length ?? '?'} pairs, skipped ${out?.skipped.length ?? '?'}; source unchanged ${srcSame}; the agent's MCP undo → r${undone.revision}, document = before: ${back}`);
      return fails([
        JSON.stringify(kinds) !== JSON.stringify(['transform', 'gain']) && `parts ${j(kinds)}, not transform → gain`,
        m.isError && `MCP apply_lesson → ${m.code} ${j(m.body)}`,
        after.revision !== before.revision + 1 && `revision r${before.revision} → r${after.revision}, not +1`,
        out && (out.applied.length !== 4 || out.skipped.length !== 0) && `applied ${out.applied.length}, skipped ${j(out.skipped)}`,
        !srcSame && 'the source clip changed',
        ...bad,
        u.isError && `MCP undo → ${u.code}`,
        !back && 'the agent\'s undo did not give back the document before the apply',
      ]);
    }),
  },
};

/** Stops the proof's server (the entry exits the process; a runner that does not can call this). */
export async function stopTeachProofServer() { if (server) { const s = server; server = null; await s.close(); } }
