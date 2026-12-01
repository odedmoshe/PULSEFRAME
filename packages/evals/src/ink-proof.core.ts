/**
 * pnpm proof:ink, part core (W1): checks I1, I3, I12 and I13 of ink-proof.ts INK_CHECKS against the real ops, the real archive
 * import and a real server (startServer({ port: 0 }), MCP as JSON-RPC over HTTP). The integrator imports runInkCore().
 * Nothing here needs a file, ffmpeg or a browser: the strokes are synthetic integer arrays made here. Nobody here looks at a
 * drawing: every check is a measurement of the document, the answers and the refusals.
 * Not run here (I1 names them; the integrator runs each once): `pnpm baseline:keys --check` and `pnpm proof:trend-baseline`.
 * Run alone: `tsx --import ./packages/evals/src/proof-mode.ts packages/evals/src/ink-proof.core.ts` (prints each check; exits 1 on a failure).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, INK_COORD_MAX, INK_KIND, INK_KIND_DEF, INK_REFUSALS, inkDocumentPoints, isInkPayload, MAX_CLIP_POINTS, MAX_CLIP_STROKES,
  MAX_DOC_POINTS, MAX_DRAW_MS, MAX_POINT_GAP_MS, MAX_STROKE_POINTS, migrateProject, OpError, PACKED_POINT_CHARS, ProjectSchema, registerDrawnKind,
  SCHEMA_VERSION, unregisterDrawnKind, drawnKind,
  type InkStrokeIn, type OpCall, type ProjectDocument,
} from '@pulseframe/core';
import { startServer } from '@pulseframe/server';
import { importArchive, planArchive, writeArchive } from '../../../apps/server/src/archive.ts';
import { ApiError, Store } from '../../../apps/server/src/store.ts';
import { HE_INK, translateRefusal } from '../../i18n/src/index.ts';

export interface InkCheck { ok: boolean; detail: unknown }
export type InkCoreResult = Record<'I1' | 'I3' | 'I12' | 'I13', InkCheck>;

/** The schema version before the drawn carrier (ADR-0018 set 3); the carrier adds a clip kind without a bump (decisions.md Batch B). */
export const SCHEMA_VERSION_BEFORE_DRAWN = 3;
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let seq = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `inkp${seq++}_`, actor: 'proof' });
const project = () => createProject({ id: 'prj_inkproof', name: 'ink proof', width: 1920, height: 1080, frameRate: R });
export const inkStroke = (n = 3, over: Partial<InkStrokeIn> = {}): InkStrokeIn => ({ brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: Array.from({ length: n }, (_, j) => j % 1000), y: Array.from({ length: n }, () => 0), t: Array.from({ length: n }, (_, j) => j), ...over });
const add = (strokes: InkStrokeIn[], start = f(0)): OpCall => ({ op: 'add_ink', args: { start, strokes } });

/** A document holding `points` drawing points, in drawings of at most MAX_CLIP_POINTS (strokes of MAX_STROKE_POINTS). */
export function inkDocHolding(points: number, base: ProjectDocument = project()): ProjectDocument {
  let doc = base, k = 0;
  while (points > 0) {
    const here = Math.min(points, MAX_CLIP_POINTS);
    const strokes: InkStrokeIn[] = [];
    for (let left = here; left > 0; left -= MAX_STROKE_POINTS) strokes.push(inkStroke(Math.min(left, MAX_STROKE_POINTS)));
    doc = tx(doc, [add(strokes, f(400 * k++))]).doc;
    points -= here;
  }
  return doc;
}

/** One call per INK_REFUSALS row, at cap + 1 where the row is a cap, and the values its English sentence is made of (strokes counted from 1; details.stroke stays zero-based). */
export function inkRefusalCases(): Record<keyof typeof INK_REFUSALS, { doc: ProjectDocument; ops: OpCall[]; values: unknown[] }> {
  const empty = project();
  const withInk = tx(empty, [add([inkStroke()]), { op: 'add_text', args: { text: 'כותרת', start: f(200), duration: f(30) } }]);
  const inkId = withInk.results[0]!.output!.clipId as string, titleId = withInk.results[1]!.output!.clipId as string;
  return {
    lengths: { doc: empty, ops: [add([inkStroke(), inkStroke(3, { y: [0, 0] })])], values: [2] },
    time: { doc: empty, ops: [add([inkStroke(3, { t: [0, 5, 4] })])], values: [1] },
    gap: { doc: empty, ops: [add([inkStroke(2, { t: [0, MAX_POINT_GAP_MS + 1] })])], values: [1, MAX_POINT_GAP_MS + 1] },
    coord: { doc: empty, ops: [add([inkStroke(2, { y: [0, -(INK_COORD_MAX + 1)] })])], values: [1, INK_COORD_MAX + 1] },
    span: { doc: empty, ops: [add([inkStroke(2, { x: [-16_384, 16_384] })])], values: [INK_COORD_MAX + 1] },
    long: { doc: empty, ops: [add([inkStroke(2, { at: MAX_DRAW_MS, t: [0, 1] })])], values: [1, MAX_DRAW_MS + 1] },
    strokeTooLong: { doc: empty, ops: [add([inkStroke(MAX_STROKE_POINTS + 1)])], values: [1, MAX_STROKE_POINTS + 1] },
    tooManyStrokes: { doc: empty, ops: [add(Array.from({ length: MAX_CLIP_STROKES + 1 }, () => inkStroke(1)))], values: [MAX_CLIP_STROKES + 1] },
    tooLarge: { doc: empty, ops: [add([...Array.from({ length: 4 }, () => inkStroke(MAX_STROKE_POINTS)), inkStroke(1)])], values: [MAX_CLIP_POINTS + 1] },
    documentFull: { doc: inkDocHolding(MAX_DOC_POINTS), ops: [add([inkStroke(1)], f(5000))], values: [MAX_DOC_POINTS, 1] },
    notInk: { doc: withInk.doc, ops: [{ op: 'edit_ink', args: { clipId: titleId, play: 'all' } }], values: [titleId] },
    nothing: { doc: withInk.doc, ops: [{ op: 'edit_ink', args: { clipId: inkId } }], values: [] },
  };
}
/** What one row's call answered, against what the row says. */
export function inkRefusalOutcome(key: keyof typeof INK_REFUSALS, c: { doc: ProjectDocument; ops: OpCall[]; values: unknown[] }) {
  const row = INK_REFUSALS[key] as { code: string; message: (...a: unknown[]) => string; hint: string };
  let e: unknown = null;
  try { tx(c.doc, c.ops); } catch (x) { e = x; }
  if (!(e instanceof OpError)) return { ok: false, got: e ? String(e) : 'accepted' };
  const own = HE_INK.find(([re]) => re.test(e.message));
  const he = translateRefusal('he', e.message) ?? null;
  const ok = (e.details as { ink?: string }).ink === key && e.code === row.code && e.message === row.message(...c.values) && e.hint === row.hint && !!own && he === own[1](own[0].exec(e.message)!);
  return { ok, code: e.code, row: (e.details as { ink?: string }).ink ?? null, en: e.message.slice(0, 160), he };
}

const archiveOf = async (store: Store, pid: string, file: string) => {
  const chunks: Buffer[] = [];
  for await (const c of writeArchive(planArchive(store, pid))) chunks.push(c);
  fs.writeFileSync(file, Buffer.concat(chunks));
};

export async function runInkCore(): Promise<InkCoreResult> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-core-'));
  try {
    // ---------------- I1: without a drawing nothing changes; a build without the kind refuses a document with one, whole
    const I1 = await (async (): Promise<InkCheck> => {
      const plain = tx(project(), [{ op: 'add_text', args: { text: 'שלום', start: f(0), duration: f(30) } }, { op: 'add_adjustment', args: { span: { start: f(0), duration: f(30) } } }]).doc;
      const json = JSON.parse(JSON.stringify(plain));
      const parsedPlain = isDeepStrictEqual(ProjectSchema.parse(json), json) && isDeepStrictEqual(migrateProject(structuredClone(json)), json);
      const src = new Store(path.join(dir, 'i1-src')), dst = new Store(path.join(dir, 'i1-dst'));
      let refusedSchema = false, archiveMessage: string | null = null, importedBefore = false, projectsAfter = -1, reregistered = false;
      try {
        const pid = src.createProject({ name: 'ink archive' }).doc.id;
        src.commit({ projectId: pid, actor: 'user:local', ops: [add([inkStroke(5)], f(10))] });
        const file = path.join(dir, 'with-ink.tar');
        await archiveOf(src, pid, file);
        // with the kind registered the same archive imports (a control: the refusal below is the kind's absence, nothing else)
        fs.copyFileSync(file, path.join(dst.tmpDir, 'a.tar'));
        importedBefore = !!importArchive(dst, path.join(dst.tmpDir, 'a.tar')).doc;
        const withInk = JSON.parse(JSON.stringify(src.getProject(pid).doc));
        const before = dst.listProjects().length;
        unregisterDrawnKind(INK_KIND);
        try {
          refusedSchema = !ProjectSchema.safeParse(withInk).success;
          fs.copyFileSync(file, path.join(dst.tmpDir, 'b.tar'));
          try { importArchive(dst, path.join(dst.tmpDir, 'b.tar')); } catch (e) { archiveMessage = e instanceof ApiError ? e.message : `other: ${String(e)}`; }
          projectsAfter = dst.listProjects().length - before;
        } finally {
          if (!drawnKind(INK_KIND)) registerDrawnKind(INK_KIND_DEF);
          reregistered = !!drawnKind(INK_KIND);
        }
      } finally { src.close(); dst.close(); }
      const ok = SCHEMA_VERSION === SCHEMA_VERSION_BEFORE_DRAWN && parsedPlain && importedBefore && refusedSchema && !!archiveMessage?.includes('cannot be read by this version') && projectsAfter === 0 && reregistered;
      return { ok, detail: { schemaVersion: SCHEMA_VERSION, plainParsesDeepEqual: parsedPlain, importedWithKind: importedBefore, refusedBySchemaWithoutKind: refusedSchema, archiveMessage: archiveMessage?.slice(0, 160) ?? null, projectsAdded: projectsAfter, notRunHere: ['pnpm baseline:keys --check', 'pnpm proof:trend-baseline'] } };
    })();

    // ---------------- I3: every refusal at cap + 1 with its code, English and Hebrew; the cap inputs accepted
    const I3 = ((): InkCheck => {
      const cases = inkRefusalCases();
      const rows = Object.fromEntries((Object.keys(INK_REFUSALS) as (keyof typeof INK_REFUSALS)[]).map((k) => [k, inkRefusalOutcome(k, cases[k])]));
      const accepts = (ops: OpCall[], doc = project()) => { try { tx(doc, ops); return true; } catch { return false; } };
      const caps = {
        strokeAt2000: accepts([add([inkStroke(MAX_STROKE_POINTS)])]),
        strokes200: accepts([add(Array.from({ length: MAX_CLIP_STROKES }, () => inkStroke(1)))]),
        drawing8000: accepts([add(Array.from({ length: 4 }, () => inkStroke(MAX_STROKE_POINTS)))]),
        documentTo24000: accepts([add([inkStroke(1)], f(5000))], inkDocHolding(MAX_DOC_POINTS - 1)),
      };
      return { ok: Object.values(rows).every((r) => r.ok) && Object.values(caps).every(Boolean), detail: { rows, caps } };
    })();

    // ---------------- I12 and I13 on a real server
    const s = await startServer({ port: 0, dataDir: path.join(dir, 'data'), libraryDir: null, backupDir: null });
    try {
      let rpc = 0;
      const tool = async (token: string, name: string, args: Record<string, unknown>) => {
        const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } }) });
        const raw = await r.text();
        const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : raw);
        const text: string = msg.result?.content?.[0]?.text ?? JSON.stringify(msg.error ?? msg);
        let data: any = text; try { data = JSON.parse(text); } catch { /* plain */ }
        return { isError: !!msg.result?.isError || !!msg.error, text, data };
      };
      const owner = { actor: 'user:local', kind: 'user' as const, scopes: ['observe', 'edit'] as ('observe' | 'edit')[] };
      const doc = (pid: string) => s.store.getProject(pid).doc as ProjectDocument;
      const inks = (d: ProjectDocument) => Object.values(d.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'drawn' && isInkPayload(c.drawn));

      const I12 = await (async (): Promise<InkCheck> => {
        const pid = s.store.createProject({ name: 'ink agent' }).doc.id;
        const strokes = [inkStroke(5, { x: [-1000, -500, 0, 500, 1000], y: [0, 400, 600, 400, 0], t: [0, 30, 60, 90, 120] }), inkStroke(2, { brush: 'neon', width: 160, at: 400, x: [0, 0], y: [-800, 800], t: [0, 200] })];
        const added = await tool(s.auth.tokens.agent, 'add_ink', { projectId: pid, start: f(30), strokes });
        const stored = inks(doc(pid));
        const pts = stored.flatMap((c) => (c.type === 'drawn' && isInkPayload(c.drawn) ? c.drawn.strokes.map((k) => k.pts) : []));
        const tl = await tool(s.auth.tokens.agent, 'get_timeline', { projectId: pid });
        const summary = tl.isError ? null : tl.data.tracks.flatMap((t: any) => t.clips).find((c: any) => c.type === 'drawn')?.drawn ?? null;
        const summaryOnly = !!summary && summary.strokes === 2 && summary.points === 7 && !!summary.box && pts.length === 2 && pts.every((p) => !tl.text.includes(p)) && !/"pts"/.test(tl.text);
        const rev = s.store.getProject(pid).revision;
        const proposed = await tool(s.governance.createGrant({ name: 'ink-propose', mode: 'propose' }, owner).token, 'add_ink', { projectId: pid, start: f(300), strokes });
        const proposalOk = !proposed.isError && proposed.data?.proposed === true && !!proposed.data?.proposalId && s.store.getProject(pid).revision === rev;
        const observed = await tool(s.auth.tokens.observer, 'add_ink', { projectId: pid, start: f(600), strokes });
        const observeRefused = observed.isError && s.store.getProject(pid).revision === rev;
        const { buildOpenApi } = await import('../../../apps/server/src/openapi.ts');
        const inkPaths = Object.keys((buildOpenApi() as { paths: Record<string, unknown> }).paths).filter((p) => /\/ink(\/|$)/.test(p));
        const route = await fetch(`${s.url}/api/v1/projects/${pid}/ink/${stored[0]?.id ?? 'x'}`, { headers: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } });
        const ok = !added.isError && stored.length === 1 && summaryOnly && proposalOk && observeRefused && inkPaths.length === 0 && route.status === 404;
        return { ok, detail: { added: !added.isError, stored: stored.length, summary, summaryOnly, proposed: { isError: proposed.isError, proposalId: proposed.data?.proposalId ?? null, revisionMoved: s.store.getProject(pid).revision - rev }, observeRefused, observeText: observed.text.slice(0, 120), inkPaths, inkRoute: route.status } };
      })();

      const I13 = await (async (): Promise<InkCheck> => {
        const pid = s.store.createProject({ name: 'ink at the cap' }).doc.id;
        for (let k = 0; k < MAX_DOC_POINTS / MAX_CLIP_POINTS; k++) {
          const r = await tool(s.auth.tokens.agent, 'add_ink', { projectId: pid, start: f(400 * k), strokes: Array.from({ length: MAX_CLIP_POINTS / MAX_STROKE_POINTS }, () => inkStroke(MAX_STROKE_POINTS)) });
          if (r.isError) return { ok: false, detail: { refusedAt: k, text: r.text.slice(0, 200) } };
        }
        const d = doc(pid);
        const strokes = inks(d).flatMap((c) => (c.type === 'drawn' && isInkPayload(c.drawn) ? c.drawn.strokes : []));
        const packedChars = strokes.reduce((n, k) => n + k.pts.length, 0);
        const ptsJsonChars = strokes.reduce((n, k) => n + JSON.stringify(k.pts).length - 2, 0);
        const docBytes = Buffer.byteLength(JSON.stringify(d));
        const bench = fs.readFileSync(new URL('./commit-bench.ts', import.meta.url), 'utf8').includes('1000 clips + 24 000 ink points');
        const ok = inkDocumentPoints(d) === MAX_DOC_POINTS && packedChars === PACKED_POINT_CHARS * MAX_DOC_POINTS && packedChars === 192_000 && ptsJsonChars === packedChars && bench;
        return { ok, detail: { points: inkDocumentPoints(d), packedChars, ptsJsonChars, documentBytes: docBytes, benchRowPresent: bench, benchNote: 'pnpm bench:commit records the row (one sample, not gated); not run by this check' } };
      })();
      return { I1, I3, I12, I13 };
    } finally { await s.close(); }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runInkCore();
  for (const [k, v] of Object.entries(r)) console.log(`${v.ok ? '  ok  ' : ' FAIL '} ${k}  ${JSON.stringify(v.detail)}`);
  process.exit(Object.values(r).every((v) => v.ok) ? 0 : 1);
}
