/**
 * pnpm proof:interchange, checks I1–I12 (builder W2) over the real server (startServer on 127.0.0.1, port 0), its REST routes and MCP
 * tools, the real core reader / writer / planner / op body (W1), and the one evaluate + compositor for stills (ADR-0005, I4). I13 is
 * W3's browser rows in proof:editor-interactions. Every check is a measurement that can fail; nobody here has looked at a frame, and
 * nothing was opened in DaVinci Resolve or Premiere («לא נבדק עדיין»).
 *
 * SYNTHETIC fixtures, made here and deleted at the end (a few MB): barcode videos at 30000/1001 (240 frames, with beeps) and
 * 24000/1001 (192 frames) from packages/fixtures generateBarcodeFixture, a 1 kHz beep (ffmpeg sine, 8 s WAV) and a still PNG (ffmpeg
 * testsrc). Hand-written .otio files (C15): W1's in packages/fixtures/otio with their hand-computed .expected.json (I8), and small ones
 * written inline here by hand for I8 (C4 decimals), I10 and I11 — never files made by our own writer.
 *
 * The project (29.97, 320×180), frames: V1 a 0–60 (with its linked sound on A1), b 60–120 from source 90 with a 12-frame dissolve,
 * c 120– from the 24p file at speed 2, d 180–210 reversed, e 210–240 with an 8-frame push-left, then a 15-frame freeze inserted at 225;
 * V2 the still 30–75; a title 0–30; an adjustment (invert) 0–30; a caption cue 0–1 s; A2 two beeps 0–90 and 90–150 with a 6-frame
 * crossfade, the first at gain 0.5; five markers (every colour); a second sequence «Short». I7 uses its own 240-clip project.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, findClip, IX_NOTE_CODES, planImport, readOtio, suggestBindings,
  type ApplyTimelineImportOutput, type IxNote, type MediaClip, type ProjectDocument,
} from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { generateBarcodeFixture } from '@pulseframe/fixtures';
import { settleImports } from './settle-understand.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB = path.join(ROOT, 'apps/web/dist');
const OTIO_DIR = path.join(ROOT, 'packages/fixtures/otio');
const R = { num: 30000, den: 1001 };
const W = 320, H = 180;
const f = (n: number, rate = R) => T.frameTime(n, rate);
const fi = (t: T.RationalTime, rate = R) => T.frameIndexAt(t, rate);
export const evidence: Record<string, unknown> = {};
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
const fail = (what: string, got: unknown) => `${what}: ${JSON.stringify(got).slice(0, 900)}`;
const NO_WEB = 'BLOCKED: the web bundle is missing (`pnpm build`), so no still can be rendered';

type Who = Record<string, string>;
interface Resp { status: number; body: any; raw: Buffer }
async function http(s: RunningServer, who: Who, method: string, p: string, body?: unknown): Promise<Resp> {
  const r = await fetch(`${s.url}${p}`, { method, headers: { ...who, connection: 'close', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const raw = Buffer.from(await r.arrayBuffer());
  let parsed: any = null;
  if ((r.headers.get('content-type') ?? '').includes('json')) { try { parsed = JSON.parse(raw.toString('utf8')); } catch { parsed = null; } }
  return { status: r.status, body: parsed, raw };
}
const ok = (r: Resp, what: string): any => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
let rpcId = 0;
async function mcpCall(s: RunningServer, who: Who, name: string, args: Record<string, unknown>): Promise<{ result: any; error: any; text: string }> {
  const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { ...who, 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }) });
  const text = await r.text();
  const json = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
  const inner = json.result?.content?.[0]?.text;
  let result: any = null;
  try { result = inner ? JSON.parse(inner) : null; } catch { result = inner ?? null; }
  return { result: json.result?.isError ? null : result, error: json.error ?? (json.result?.isError ? result ?? inner : null), text };
}
/** sorted-key JSON, for a hash that does not depend on key order */
const stable = (v: unknown): string => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null');
const docHash = (d: ProjectDocument) => createHash('sha256').update(stable(d)).digest('hex');
const codes = (notes: IxNote[]): string[] => [...new Set<string>(notes.map((n) => n.code))].sort();

// ---------- the world ----------
interface World {
  s: RunningServer; base: string; owner: Who; agent: Who; observer: Who; pid: string; shortId: string;
  assets: { v30: string; v24: string; beep: string; still: string }; files: { v30: string; v24: string; beep: string; still: string };
  /** the import of I2 (metadata kept), for I6 and I12 */ i2?: { sequenceId: string; facts: Facts };
}
let worldP: Promise<World | string> | null = null;
export const world = () => (worldP ??= makeWorld().catch((e) => `the fixture could not be built: ${String((e as Error)?.stack ?? e).slice(0, 700)}`));
let opened: RunningServer[] = [];
let baseDir = '';
export async function closeInterchangeProof(): Promise<void> {
  for (const s of opened) await s.close().catch(() => undefined);
  opened = [];
  if (baseDir) fs.rmSync(baseDir, { recursive: true, force: true });
}

async function upload(s: RunningServer, who: Who, pid: string, file: string): Promise<string> {
  const r = await fetch(`${s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...who, 'x-filename': path.basename(file), connection: 'close' }, body: new Uint8Array(fs.readFileSync(file)) }); await settleImports({ origin: s.url, headers: who }, pid);
  const j = (await r.json()) as { assetId?: string };
  if (!j.assetId) throw new Error(`upload of ${path.basename(file)}: ${JSON.stringify(j).slice(0, 300)}`);
  return j.assetId;
}
const tx = async (w: { s: RunningServer; agent: Who }, pid: string, ops: { op: string; args: unknown }[]) =>
  ok(await http(w.s, w.agent, 'POST', `/api/v1/projects/${pid}/transactions`, { ops }), `commit ${ops.map((o) => o.op).slice(0, 4).join(',')}`) as { revision: number; results: { output?: Record<string, any> }[] };

async function makeWorld(): Promise<World> {
  baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-interchange-proof-'));
  const fx = path.join(baseDir, 'fx');
  fs.mkdirSync(fx, { recursive: true });
  const v30 = (await generateBarcodeFixture({ out: path.join(fx, 'camera.mp4'), frames: 240, fps: R, width: W, height: H })).file;
  const v24 = (await generateBarcodeFixture({ out: path.join(fx, 'film24.mp4'), frames: 192, fps: { num: 24000, den: 1001 }, width: W, height: H })).file;
  const beep = path.join(fx, 'beep.wav');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=8', '-ac', '1', '-c:a', 'pcm_s16le', beep]);
  const still = path.join(fx, 'still.png');
  ff(['-f', 'lavfi', '-i', `testsrc=size=${W}x${H}:rate=1`, '-frames:v', '1', still]);
  evidence.fixtureBytes = Object.fromEntries([v30, v24, beep, still].map((p) => [path.basename(p), fs.statSync(p).size]));
  const s = await startServer({ port: 0, dataDir: path.join(baseDir, 'data'), ...(fs.existsSync(path.join(WEB, 'render.html')) ? { webDist: WEB } : {}), speechPython: null, voicePython: null, backupDir: null });
  opened.push(s);
  const bearer = (t: string): Who => ({ authorization: `Bearer ${t}` });
  const w: World = { s, base: baseDir, owner: bearer(s.auth.tokens.owner), agent: bearer(s.auth.tokens.agent), observer: bearer(s.auth.tokens.observer), pid: '', shortId: '', assets: { v30: '', v24: '', beep: '', still: '' }, files: { v30, v24, beep, still } };
  w.pid = ok(await http(s, w.agent, 'POST', '/api/v1/projects', { name: 'interchange proof', width: W, height: H, frameRate: R }), 'create the project').project.id;
  for (const k of ['v30', 'v24', 'beep', 'still'] as const) w.assets[k] = await upload(s, w.agent, w.pid, w.files[k]);
  const A = w.assets, pid = w.pid;
  const id = (r: { results: { output?: Record<string, any> }[] }, i = 0, k = 'clipId') => r.results[i]!.output![k] as string;
  const a = await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.v30, start: f(0), duration: f(60), sourceIn: f(0) } }]);
  void a;
  const b = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.v30, start: f(60), duration: f(60), sourceIn: f(90), withLinkedAudio: false } }]));
  await tx(w, pid, [{ op: 'set_transition', args: { clipId: b, type: 'dissolve', frames: 12 } }]);
  const c = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.v24, start: f(120), duration: f(45), sourceIn: f(0), withLinkedAudio: false } }]));
  await tx(w, pid, [{ op: 'set_clip_speed', args: { clipId: c, speed: 2 } }]);
  const d = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.v30, start: f(180), duration: f(30), sourceIn: f(30), withLinkedAudio: false } }]));
  await tx(w, pid, [{ op: 'set_clip_reverse', args: { clipId: d, reverse: true } }]);
  const e = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.v30, start: f(210), duration: f(30), sourceIn: f(150), withLinkedAudio: false } }]));
  await tx(w, pid, [{ op: 'set_transition', args: { clipId: e, type: 'push-left', frames: 8 } }]);
  const v2 = id(await tx(w, pid, [{ op: 'add_track', args: { kind: 'video', name: 'V2' } }]), 0, 'trackId');
  await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.still, trackId: v2, start: f(30), duration: f(45) } }]);
  await tx(w, pid, [{ op: 'add_text', args: { text: 'כותרת', start: f(0), duration: f(30) } }]);
  await tx(w, pid, [{ op: 'add_adjustment', args: { span: { start: f(0), duration: f(30) }, effects: [{ type: 'color.invert' }] } }]);
  await tx(w, pid, [{ op: 'import_captions', args: { content: '1\n00:00:00,000 --> 00:00:01,000\nשלום\n', format: 'srt' } }]);
  const a2 = id(await tx(w, pid, [{ op: 'add_track', args: { kind: 'audio', name: 'A2' } }]), 0, 'trackId');
  const s1 = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.beep, trackId: a2, start: f(0), duration: f(90) } }]));
  const s2 = id(await tx(w, pid, [{ op: 'add_clip', args: { assetId: A.beep, trackId: a2, start: f(90), duration: f(60), sourceIn: f(120) } }]));
  await tx(w, pid, [{ op: 'set_clip_gain', args: { clipId: s1, gain: 0.5 } }, { op: 'set_audio_crossfade', args: { clipId: s2, duration: f(6) } }]);
  const colours = ['blue', 'green', 'yellow', 'red', 'purple'];
  await tx(w, pid, colours.map((color, i) => ({ op: 'add_marker', args: { time: f(5 + 10 * i), label: `m ${color}`, color } })));
  await tx(w, pid, [{ op: 'freeze_frame', args: { clipId: e, at: f(225), duration: f(15) } }]);
  w.shortId = id(await tx(w, pid, [{ op: 'add_sequence', args: { name: 'Short' } }]), 0, 'sequenceId');
  const doc = s.store.wholeProject(pid).doc;
  evidence.timeline = doc.sequences[doc.mainSequenceId]!.tracks.map((t) => ({ kind: t.kind, name: t.name, clips: t.clips.map((x) => [fi(x.start), fi(T.add(x.start, x.duration))]) }));
  return w;
}

// ---------- document facts (video and audio tracks only, picture tracks first, clips by start) ----------
interface ClipFacts { asset: string; start: number; dur: number; sourceIn: string; speed: string | null; reverse: boolean; freeze: boolean; gain: number; fadeIn: number | null; fadeOut: number | null; transition: string | null; link: string | null }
type Facts = { kind: string; off: boolean; clips: ClipFacts[] }[];
function facts(doc: ProjectDocument, sequenceId: string, opts: { gain?: boolean } = {}): Facts {
  const seq = doc.sequences[sequenceId]!;
  const tracks = [...seq.tracks.filter((t) => t.kind === 'video'), ...seq.tracks.filter((t) => t.kind === 'audio')];
  const groups = new Map<string, string>();
  return tracks.map((t) => ({
    kind: t.kind, off: t.kind === 'video' ? !!t.hidden : !!t.muted,
    clips: (t.clips.filter((c) => c.type === 'media') as MediaClip[]).sort((x, y) => T.cmp(x.start, y.start)).map((c) => {
      let link: string | null = null;
      if (c.linkGroupId) { link = groups.get(c.linkGroupId) ?? `g${groups.size + 1}`; groups.set(c.linkGroupId, link); }
      const n = T.normalize(c.sourceIn);
      return {
        asset: c.assetId, start: fi(c.start), dur: fi(c.duration), sourceIn: `${n.value}/${n.timescale}`,
        speed: c.speed && c.speed.num !== c.speed.den ? `${c.speed.num}/${c.speed.den}` : null, reverse: !!c.reverse, freeze: !!c.freeze,
        gain: opts.gain === false ? 1 : c.gain, fadeIn: c.fadeIn ? fi(c.fadeIn) : null, fadeOut: c.fadeOut ? fi(c.fadeOut) : null,
        transition: c.transition ? `${c.transition.type}:${c.transition.frames}` : null, link,
      };
    }),
  }));
}
const diffFacts = (a: Facts, b: Facts): unknown[] => {
  const out: unknown[] = [];
  if (a.length !== b.length) out.push({ tracks: [a.length, b.length] });
  a.forEach((t, i) => {
    const u = b[i];
    if (!u) return;
    if (t.kind !== u.kind || t.off !== u.off) out.push({ track: i, was: [t.kind, t.off], now: [u.kind, u.off] });
    if (t.clips.length !== u.clips.length) out.push({ track: i, clips: [t.clips.length, u.clips.length] });
    t.clips.forEach((c, j) => { const x = u.clips[j]; if (x && stable(c) !== stable(x)) out.push({ track: i, clip: j, was: c, now: x }); });
  });
  return out;
};

async function exportText(w: World, format: 'otio' | 'xmeml', q = ''): Promise<{ text: string; notes: IxNote[]; fileName: string }> {
  return ok(await http(w.s, w.agent, 'GET', `/api/v1/projects/${w.pid}/timeline-export?format=${format}${q}`), `export ${format}`);
}
const stripMetadata = (text: string) => JSON.stringify(JSON.parse(text, (k, v) => (k === 'metadata' ? {} : v)));

// ---------- I1 ----------
async function i1(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'otio');
  let j: any;
  try { j = JSON.parse(ex.text); } catch (e) { return fail('the export is not JSON', String(e)); }
  const doc = w.s.store.wholeProject(w.pid).doc;
  const want = facts(doc, doc.mainSequenceId);
  // every Clip in the file: record position = the sum of the items before it (OTIO rule), source_range = {sourceIn, RECORD duration} (C1)
  const rat = (x: { value: number; rate: number }) => ({ n: x.value, r: x.rate });
  const toTime = (x: { value: number; rate: number }) => { const q = rat(x); const rr = rateOf(q.r); return T.normalize(T.rt(BigInt(Math.round(q.n * 1)) * BigInt(rr.den), rr.num)); };
  const bad: unknown[] = [];
  const tracks = (j.tracks.children as any[]);
  const vt = want;
  tracks.forEach((tr: any, ti: number) => {
    let at = T.ZERO;
    const clips: { at: T.RationalTime; dur: T.RationalTime; src: T.RationalTime }[] = [];
    for (const it of tr.children as any[]) {
      if (it.OTIO_SCHEMA === 'Transition.1') continue;
      const dur = toTime(it.source_range.duration);
      if (it.OTIO_SCHEMA.startsWith('Clip')) {
        const ref = it.media_references?.[it.active_media_reference_key ?? 'DEFAULT_MEDIA'];
        const avail = ref?.available_range ? toTime(ref.available_range.start_time) : T.ZERO;
        clips.push({ at, dur, src: T.sub(toTime(it.source_range.start_time), avail) });
      }
      at = T.add(at, dur);
    }
    const exp = vt[ti]?.clips ?? [];
    clips.forEach((c, k) => {
      const e = exp[k];
      if (!e) { bad.push({ track: ti, clip: k, extra: true }); return; }
      const [sv, st] = e.sourceIn.split('/');
      // the crossfade's earlier clip is written at its base length (C2): record duration = document duration − fadeOut
      const expDur = e.fadeOut !== null && exp[k + 1]?.fadeIn === e.fadeOut && exp[k + 1]!.start === e.start + e.dur - e.fadeOut ? e.dur - e.fadeOut : e.dur;
      if (fi(c.at) !== e.start || !T.isFrameAligned(c.at, R) || fi(c.dur) !== expDur || !T.isFrameAligned(c.dur, R) || !T.eq(c.src, T.rt(sv!, Number(st)))) bad.push({ track: ti, clip: k, got: { at: c.at, dur: c.dur, src: c.src }, want: { start: e.start, dur: expDur, sourceIn: e.sourceIn } });
    });
    if (clips.length !== exp.length) bad.push({ track: ti, clips: [clips.length, exp.length] });
  });
  const short = await http(w.s, w.agent, 'GET', `/api/v1/projects/${w.pid}/timeline-export?format=otio&sequenceId=${w.shortId}`);
  let shortParses = false;
  try { shortParses = JSON.parse(short.body.text).OTIO_SCHEMA === 'Timeline.1'; } catch { shortParses = false; }
  evidence.i1 = { bytes: ex.text.length, fileName: ex.fileName, tracks: tracks.length, clips: want.reduce((s, t) => s + t.clips.length, 0), mismatches: bad.slice(0, 10), shortParses };
  return bad.length === 0 && shortParses && tracks.length === want.length ? true : fail('OTIO positions or source ranges differ from the document', evidence.i1);
}
/** an OTIO rate (a double) as our rate: integers, or the NTSC rate it is nearest to (k·1000/1001) */
function rateOf(r: number): { num: number; den: number } {
  if (Number.isInteger(r)) return { num: r, den: 1 };
  for (const k of [24, 30, 48, 60, 120]) if (Math.abs(r - (k * 1000) / 1001) < 1e-6) return { num: k * 1000, den: 1001 };
  return { num: Math.round(r * 1000), den: 1000 };
}

// ---------- I2 / I3 ----------
async function roundTrip(w: World, text: string, who: Who): Promise<{ sequenceId: string; answer: any; plan: any } | string> {
  const plan = await http(w.s, who, 'POST', `/api/v1/projects/${w.pid}/timeline-import/plan`, { content: text, fileName: 'round trip.otio' });
  if (plan.status !== 200) return fail('plan', plan.body);
  const imp = await http(w.s, who, 'POST', `/api/v1/projects/${w.pid}/timeline-import`, { content: text, fileName: 'round trip.otio', expectedRevision: plan.body.revision });
  if (imp.status !== 200) return fail('import', imp.body);
  return { sequenceId: imp.body.sequenceId, answer: imp.body, plan: plan.body };
}
async function i2(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'otio');
  const r = await roundTrip(w, ex.text, w.agent);
  if (typeof r === 'string') return r;
  const doc = w.s.store.wholeProject(w.pid).doc;
  const a = facts(doc, doc.mainSequenceId), b = facts(doc, r.sequenceId);
  const hows = r.plan.media.map((m: any) => m.binding.how);
  const diff = diffFacts(a, b);
  w.i2 = { sequenceId: r.sequenceId, facts: b };
  evidence.i2 = { bindings: hows, placed: r.answer.placed, skipped: r.answer.skipped, notes: codes(r.answer.notes), diff: diff.slice(0, 10) };
  return hows.every((h: string) => h === 'hash') && diff.length === 0 && r.answer.skipped.length === 0 ? true : fail('round trip with metadata', evidence.i2);
}
async function i3(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'otio');
  const r = await roundTrip(w, stripMetadata(ex.text), w.agent);
  if (typeof r === 'string') return r;
  const doc = w.s.store.wholeProject(w.pid).doc;
  // without our metadata the file only says SMPTE_Dissolve: our other transition types come back as a dissolve of the same length,
  // which the export states (ix_transition_approx, checked in I5)
  const asForeign = (t: Facts): Facts => t.map((tr) => ({ ...tr, clips: tr.clips.map((c) => ({ ...c, transition: c.transition && !c.transition.startsWith('dissolve:') ? `dissolve:${c.transition.split(':')[1]}` : c.transition })) }));
  const a = asForeign(facts(doc, doc.mainSequenceId, { gain: false })), b = facts(doc, r.sequenceId, { gain: false });
  const approxNoted = ex.notes.some((n) => n.code === 'ix_transition_approx');
  const hows = r.plan.media.map((m: any) => m.binding.how);
  const diff = diffFacts(a, b);
  const gainNoted = ex.notes.some((n) => n.code === 'ix_gain_metadata');
  const linkNoted = r.answer.notes.some((n: IxNote) => n.code === 'ix_link_inferred');
  const nameNoted = r.answer.notes.some((n: IxNote) => n.code === 'ix_name_match');
  evidence.i3 = { bindings: hows, diff: diff.slice(0, 10), approxNoted, gainNoted, linkNoted, nameNoted, notes: codes(r.answer.notes) };
  await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/undo`, {});
  return hows.every((h: string) => h === 'name') && diff.length === 0 && approxNoted && gainNoted && linkNoted && nameNoted ? true : fail('round trip with metadata stripped', evidence.i3);
}

// ---------- I4 ----------
const SAME_FRAMES = [35, 50, 59, 60, 66, 71, 90, 130, 150, 190, 205, 232];
const DIFFERENT_FRAMES = [10, 20];
async function i4(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  if (!fs.existsSync(path.join(WEB, 'render.html'))) return NO_WEB;
  if (!w.i2) { const r = await i2(); if (r !== true) return `I2 did not import: ${r}`; }
  const still = async (q: string) => { const r = await http(w.s, w.agent, 'GET', `/api/v1/projects/${w.pid}/frame?${q}`); if (r.status !== 200) throw new Error(`still ${q}: ${r.status} ${r.raw.toString('utf8').slice(0, 200)}`); return createHash('sha256').update(r.raw).digest('hex'); };
  const rows: { index: number; same: boolean }[] = [];
  for (const k of [...SAME_FRAMES, ...DIFFERENT_FRAMES]) rows.push({ index: k, same: (await still(`index=${k}`)) === (await still(`sequence=${w.i2!.sequenceId}&index=${k}`)) });
  const sameOk = rows.filter((r) => SAME_FRAMES.includes(r.index)).every((r) => r.same);
  const diffOk = rows.filter((r) => DIFFERENT_FRAMES.includes(r.index)).every((r) => !r.same);
  evidence.i4 = { rows, note: 'PNG bytes compared by sha256; 10 and 20 carry the title, the adjustment and the caption, which are dropped' };
  return sameOk && diffOk ? true : fail('stills of the imported sequence', rows);
}

// ---------- I5 ----------
async function i5(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'otio');
  const doc = w.s.store.wholeProject(w.pid).doc;
  const used = new Set((doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'media') as MediaClip[]).map((c) => c.assetId));
  const assets = [...used].map((id) => doc.assets[id]!);
  // the expected set, from what the document holds (not from the answer)
  const want = ['ix_title_dropped', 'ix_track_dropped', 'ix_adjustment_dropped', 'ix_caption_track', 'ix_transition_approx', 'ix_crossfade', 'ix_gain_metadata', 'ix_reverse_convention', 'ix_media_offline'];
  if (assets.some((a) => a.timeOrigin && !T.isZero(a.timeOrigin))) want.push('ix_source_from_zero');
  if (assets.some((a) => a.conform)) want.push('ix_conformed');
  if (assets.some((a) => a.provenance.origin === 'generated' || a.provenance.origin === 'derived' || a.provenance.procedural)) want.push('ix_generated_media');
  const got = codes(ex.notes);
  const title = ex.notes.find((n) => n.code === 'ix_title_dropped');
  const push = ex.notes.find((n) => n.code === 'ix_transition_approx');
  evidence.i5 = { got, want: [...want].sort(), titleAt: title?.at ?? null, pushLeft: push ?? null };
  const titleAtZero = !!title && title.at !== null && T.isZero(title.at);
  return stable(got) === stable([...want].sort()) && titleAtZero && push?.detail?.type === 'push-left' ? true : fail('the notes are not the expected set', evidence.i5);
}

// ---------- I6 ----------
async function i6(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'otio');
  const before = docHash(w.s.store.wholeProject(w.pid).doc);
  const r = await roundTrip(w, ex.text, w.agent);
  if (typeof r === 'string') return r;
  const mid = docHash(w.s.store.wholeProject(w.pid).doc);
  const undo = await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/undo`, {});
  const after = docHash(w.s.store.wholeProject(w.pid).doc);
  evidence.i6 = { before, imported: mid, afterUndo: after, undoStatus: undo.status };
  return undo.status === 200 && before === after && mid !== before ? true : fail('one undo did not restore the document', evidence.i6);
}

// ---------- I7 ----------
async function i7(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const q = ok(await http(w.s, w.agent, 'POST', '/api/v1/projects', { name: 'four minutes', width: W, height: H, frameRate: R }), 'create').project.id as string;
  const vq = await upload(w.s, w.agent, q, w.files.v30);
  const N = 240, L = 30;
  const adds = Array.from({ length: N }, (_, k) => ({ op: 'add_clip', args: { assetId: vq, start: f(k * L), duration: f(L), sourceIn: f((k % 6) * L), withLinkedAudio: false } }));
  for (let i = 0; i < adds.length; i += 120) await tx(w, q, adds.slice(i, i + 120)); // a transaction holds at most 200 operations
  const text = ok(await http(w.s, w.agent, 'GET', `/api/v1/projects/${q}/timeline-export?format=otio`), 'export').text as string;
  const p30 = ok(await http(w.s, w.agent, 'POST', '/api/v1/projects', { name: 'thirty', width: W, height: H, frameRate: { num: 30, den: 1 } }), 'create').project.id as string;
  await upload(w.s, w.agent, p30, w.files.v30);
  const plan = ok(await http(w.s, w.agent, 'POST', `/api/v1/projects/${p30}/timeline-import/plan`, { content: text, fileName: 'four.otio' }), 'plan');
  const imp = ok(await http(w.s, w.agent, 'POST', `/api/v1/projects/${p30}/timeline-import`, { content: text, fileName: 'four.otio' }), 'import');
  // recomputed from the exact times: edge k sits at k·30 frames of 30000/1001 = k·30.03 frames of 30; nearest frame half up
  let maxNum = 0n; const den = 100n;
  const nearest: number[] = [];
  for (let k = 0; k <= N; k++) {
    const exact = BigInt(k) * 3003n; // in hundredths of a 30 fps frame
    const r = (2n * exact + den) / (2n * den);
    nearest.push(Number(r));
    const sh = exact - r * den < 0n ? r * den - exact : exact - r * den;
    if (sh > maxNum) maxNum = sh;
  }
  const maxShiftExact = Number(maxNum) / 100;
  const doc = w.s.store.wholeProject(p30).doc;
  const seq = doc.sequences[imp.sequenceId]!;
  const clips = (seq.tracks.find((t) => t.kind === 'video')?.clips ?? []).slice().sort((a, b) => T.cmp(a.start, b.start));
  const R30 = { num: 30, den: 1 };
  const edgeBad = clips.flatMap((c, k) => {
    const s = T.frameIndexAt(c.start, R30), e = T.frameIndexAt(T.add(c.start, c.duration), R30);
    return s === nearest[k] && e === nearest[k + 1] ? [] : [{ k, s, e, want: [nearest[k], nearest[k + 1]] }];
  });
  const last = clips[clips.length - 1];
  const endFrames = last ? T.frameIndexAt(T.add(last.start, last.duration), R30) : -1;
  const exactEnd = (N * 3003) / 100; // 7207.2
  evidence.i7 = { clips: clips.length, planShift: plan.maxShiftFrames, importShift: imp.maxShiftFrames, maxShiftExactFrames: maxShiftExact, endFrames, exactEndFrames: exactEnd, drift: Math.abs(endFrames - exactEnd), edgeMismatches: edgeBad.slice(0, 5), rateDiffers: plan.rateDiffers };
  const reported = Math.ceil(maxShiftExact); // readOtio states the largest shift rounded up to whole frames
  return clips.length === N && edgeBad.length === 0 && plan.rateDiffers === true && plan.maxShiftFrames === reported && imp.maxShiftFrames === reported && Math.abs(endFrames - exactEnd) <= 1
    ? true : fail('rate change', evidence.i7);
}

// ---------- I8 (hand-written fixtures, core in-process: reader, planner, op body) ----------
interface ExpClip { track: number; name: string; media?: string; atFrames: number; durationFrames: number; sourceIn: { value: string; timescale: number }; speed?: { num: number; den: number }; transitionIn?: { inOffsetFrames: number; outOffsetFrames: number } }
const parseRate = (s: string) => { const [num, den] = s.split('/').map(Number); return { num: num!, den: den! }; };
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'interchange-proof' };
function fixtureProject(rate: { num: number; den: number }, names: string[]) {
  let doc = createProject({ id: 'prj_ixproof', name: 'ix proof', frameRate: rate });
  names.forEach((name, i) => {
    const asset = { kind: 'video' as const, name, contentHash: `sha256:${createHash('sha256').update(name).digest('hex')}`, byteSize: 1, container: 'mov', mimeType: 'video/quicktime', duration: T.rt(600, 1), video: { width: 64, height: 36, frameRate: rate, codec: 'h264', rotation: 0, frameCount: Math.round((600 * rate.num) / rate.den) }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov };
    doc = applyTransaction(doc, [{ op: 'import_asset', args: { asset } }], { idSeed: `fx${i}_`, actor: 'proof', allowInternal: true }).doc;
  });
  return doc;
}
async function i8(): Promise<true | string> {
  if (!fs.existsSync(OTIO_DIR)) return 'BLOCKED: W1\'s hand-written fixtures (packages/fixtures/otio) are not in this build';
  const rows: Record<string, unknown> = {};
  const bad: unknown[] = [];
  for (const file of fs.readdirSync(OTIO_DIR).filter((x) => x.endsWith('.expected.json')).sort()) {
    const e = JSON.parse(fs.readFileSync(path.join(OTIO_DIR, file), 'utf8'));
    const text = fs.readFileSync(path.join(OTIO_DIR, e.fixture), 'utf8');
    const cases: [string, { clips: ExpClip[]; maxShiftFrames?: number }][] = e.projectRates ? Object.entries(e.projectRates) : [[e.projectRate, e]];
    for (const [rs, x] of cases) {
      const rate = parseRate(rs);
      const fr = (n: number) => T.frameTime(n, rate);
      const r = readOtio(text, { projectRate: rate });
      const got = r.timeline.tracks.flatMap((t, ti) => t.items.map((c) => ({ ti, c })));
      const media = new Map(r.timeline.media.map((m) => [m.ref, m.name]));
      const mism: unknown[] = [];
      if (got.length !== x.clips.length) mism.push({ clips: [got.length, x.clips.length] });
      x.clips.forEach((ec, i) => {
        const g = got[i];
        if (!g) return;
        const c = g.c;
        const okc = g.ti === ec.track && c.name === ec.name && (!ec.media || media.get(c.media!) === ec.media) && T.eq(c.at, fr(ec.atFrames)) && T.eq(c.duration, fr(ec.durationFrames)) && T.eq(c.sourceIn, T.rt(ec.sourceIn.value, ec.sourceIn.timescale))
          && stable(c.speed ?? null) === stable(ec.speed ?? null)
          && (ec.transitionIn ? !!c.transitionIn && T.eq(c.transitionIn.inOffset, fr(ec.transitionIn.inOffsetFrames)) && T.eq(c.transitionIn.outOffset, fr(ec.transitionIn.outOffsetFrames)) : !c.transitionIn);
        if (!okc) mism.push({ want: ec, got: { track: g.ti, name: c.name, at: c.at, duration: c.duration, sourceIn: c.sourceIn, speed: c.speed, transitionIn: c.transitionIn } });
      });
      if (x.maxShiftFrames !== undefined && r.maxShiftFrames !== x.maxShiftFrames) mism.push({ maxShiftFrames: [r.maxShiftFrames, x.maxShiftFrames] });
      const fdoc = fixtureProject(rate, r.timeline.media.map((m) => m.name));
      const plan = planImport(fdoc, r.timeline, suggestBindings(fdoc, r.timeline.media), { name: 'fixture', fileName: e.fixture, markMissing: true, lang: 'en' });
      const allNotes = [...r.notes, ...plan.notes];
      if (Array.isArray(e.notes) && x === e) for (const code of e.notes as string[]) if (!allNotes.some((n) => n.code === code)) mism.push({ missingNote: code });
      if (e.tracksEnabled && stable(r.timeline.tracks.map((t) => t.enabled)) !== stable(e.tracksEnabled)) mism.push({ tracksEnabled: r.timeline.tracks.map((t) => t.enabled) });
      if (e.markers) {
        const ms = r.timeline.markers.map((m) => ({ atFrames: fi(m.at, rate), label: m.label, color: m.color }));
        if (stable(ms) !== stable(e.markers)) mism.push({ markers: ms });
      }
      if (e.noHash && r.timeline.media.some((m) => m.hash)) mism.push({ hashRead: true });
      // planned and placed (the op body, as the server commits it)
      if (e.planned || e.afterImport) {
        const doc = fdoc;
        const byName = new Map(r.timeline.tracks.flatMap((t, ti) => t.items.map((c, ci) => [c.name, `t${ti}c${ci}`] as const)));
        const planned = new Map(plan.args.tracks.flatMap((t) => t.clips.map((c) => [c.key, c] as const)));
        for (const [name, want] of Object.entries((e.planned ?? {}) as Record<string, { transitionIn?: { type: string; frames: number }; crossfadeIn?: number }>)) {
          const pc = planned.get(byName.get(name)!);
          if (want.transitionIn && stable(pc?.transitionIn ?? null) !== stable(want.transitionIn)) mism.push({ planned: name, transitionIn: pc?.transitionIn ?? null });
          if (want.crossfadeIn !== undefined && (!pc?.crossfadeIn || fi(pc.crossfadeIn, rate) !== want.crossfadeIn)) mism.push({ planned: name, crossfadeIn: pc?.crossfadeIn ?? null });
        }
        if (e.afterImport) {
          const res = applyTransaction(doc, [{ op: 'apply_timeline_import', args: plan.args }], { idSeed: 'fxi_', actor: 'proof', allowInternal: true });
          const out = res.results[0]!.output as unknown as ApplyTimelineImportOutput;
          for (const [name, want] of Object.entries(e.afterImport as Record<string, { atFrames: number; durationFrames: number; fadeInFrames?: number; fadeOutFrames?: number }>)) {
            const id = out.clipIds[byName.get(name)!];
            const c = id ? (findClip(res.doc, id)?.clip as MediaClip | undefined) : undefined;
            const g = c && { atFrames: fi(c.start, rate), durationFrames: fi(c.duration, rate), ...(want.fadeInFrames !== undefined ? { fadeInFrames: c.fadeIn ? fi(c.fadeIn, rate) : 0 } : {}), ...(want.fadeOutFrames !== undefined ? { fadeOutFrames: c.fadeOut ? fi(c.fadeOut, rate) : 0 } : {}) };
            if (stable(g ?? null) !== stable(want)) mism.push({ afterImport: name, got: g ?? null, want });
          }
        }
      }
      rows[`${e.fixture}@${rs}`] = { clips: got.length, notes: codes(allNotes), mismatches: mism };
      if (mism.length) bad.push({ fixture: e.fixture, rate: rs, mism });
    }
  }
  // C4 decimals that overflow a safe timescale when read naively, written here by hand: they read and are rounded with a note
  const t = (v: string, r = '24.0') => `{"OTIO_SCHEMA":"RationalTime.1","rate":${r},"value":${v}}`;
  const rng = (s: string, d: string) => `{"OTIO_SCHEMA":"TimeRange.1","start_time":${t(s)},"duration":${t(d)}}`;
  const clip = (name: string, start: string) => `{"OTIO_SCHEMA":"Clip.2","metadata":{},"name":"${name}","enabled":true,"markers":[],"effects":[],"source_range":${rng(start, '24.0')},"media_references":{"DEFAULT_MEDIA":{"OTIO_SCHEMA":"ExternalReference.1","metadata":{},"name":"${name}.mov","target_url":"${name}.mov","available_range":${rng('0.0', '2400.0')}}},"active_media_reference_key":"DEFAULT_MEDIA"}`;
  const c4 = `{"OTIO_SCHEMA":"Timeline.1","metadata":{},"name":"c4","global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","metadata":{},"name":"tracks","source_range":null,"effects":[],"markers":[],"enabled":true,"children":[{"OTIO_SCHEMA":"Track.1","metadata":{},"name":"V1","source_range":null,"effects":[],"markers":[],"enabled":true,"kind":"Video","children":[${clip('noise', '86400.00000000001')},${clip('third', '3.0030030030030033')},${clip('tiny', '1e-7')}]}]}}`;
  let c4row: unknown;
  try {
    const r = readOtio(c4, { projectRate: { num: 24, den: 1 } });
    const at = r.timeline.tracks[0]!.items.map((c) => fi(c.at, { num: 24, den: 1 }));
    c4row = { read: true, at, rounded: r.notes.find((n) => n.code === 'ix_source_rounded') ?? null, sourceIns: r.timeline.tracks[0]!.items.map((c) => c.sourceIn) };
    if (stable(at) !== stable([0, 24, 48]) || !r.notes.some((n) => n.code === 'ix_source_rounded')) bad.push({ c4: c4row });
  } catch (e) { c4row = { read: false, error: String(e).slice(0, 300) }; bad.push({ c4: c4row }); }
  rows.c4Decimals = c4row;
  evidence.i8 = rows;
  return bad.length === 0 ? true : fail('hand-written fixtures', bad);
}

// ---------- I9 ----------
async function i9(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const ex = await exportText(w, 'xmeml');
  let parsed: { error: string | null; timebase: string[]; ntsc: string[]; items: { id: string; kind: string; track: number; start: number; end: number; in: number; out: number; links: string[] }[] };
  let browser;
  try { browser = await chromium.launch(); } catch (e) { return `BLOCKED: Chromium did not start: ${String(e).slice(0, 200)}`; }
  try {
    const page = await browser.newPage();
    await page.evaluate('window.__name = (f) => f'); // tsx keeps function names with a helper the page does not have
    parsed = await page.evaluate((xml: string) => {
      const d = new DOMParser().parseFromString(xml, 'application/xml');
      const err = d.getElementsByTagName('parsererror')[0];
      const num = (el: Element, tag: string) => Number(Array.from(el.children).find((c) => c.tagName === tag)?.textContent ?? 'NaN');
      const items: { id: string; kind: string; track: number; start: number; end: number; in: number; out: number; links: string[] }[] = [];
      for (const kind of ['video', 'audio']) {
        const media = d.querySelector(`sequence > media > ${kind}`);
        const tracks = media ? Array.from(media.children).filter((c) => c.tagName === 'track') : [];
        tracks.forEach((tr, ti) => {
          for (const ci of Array.from(tr.children).filter((c) => c.tagName === 'clipitem')) {
            items.push({ id: ci.getAttribute('id') ?? '', kind, track: ti, start: num(ci, 'start'), end: num(ci, 'end'), in: num(ci, 'in'), out: num(ci, 'out'),
              links: Array.from(ci.children).filter((c) => c.tagName === 'link').map((l) => l.getElementsByTagName('linkclipref')[0]?.textContent ?? '') });
          }
        });
      }
      return { error: err ? err.textContent : null, timebase: Array.from(d.querySelectorAll('sequence > rate > timebase')).map((x) => x.textContent ?? ''), ntsc: Array.from(d.querySelectorAll('sequence > rate > ntsc')).map((x) => x.textContent ?? ''), items };
    }, ex.text);
  } finally { await browser.close().catch(() => undefined); }
  // expected from the document: frames at 29.97; speed / reverse / freeze dropped (source read at speed 1 for the record length);
  // a crossfade's earlier clip at its base length (C2); the clip before a dissolve extended over it (the writer's stated layout)
  const doc = w.s.store.wholeProject(w.pid).doc;
  const want = facts(doc, doc.mainSequenceId);
  const exp: { kind: string; track: number; start: number; end: number; in: number; out: number; link: string | null }[] = [];
  const kinds = want.map((t) => t.kind);
  want.forEach((t, ti) => {
    const track = kinds.slice(0, ti).filter((k) => k === t.kind).length;
    t.clips.forEach((c, k) => {
      const next = t.clips[k + 1];
      const base = c.fadeOut !== null && next?.fadeIn === c.fadeOut && next.start === c.start + c.dur - c.fadeOut ? c.dur - c.fadeOut : c.dur;
      const ext = t.kind === 'video' && next?.transition && next.start === c.start + c.dur ? Number(next.transition.split(':')[1]) : 0;
      const [sv, st] = c.sourceIn.split('/');
      const inF = T.nearestFrameIndex(T.rt(sv!, Number(st)), R);
      exp.push({ kind: t.kind, track, start: c.start, end: c.start + base + ext, in: inF, out: inF + base + ext, link: c.link });
    });
  });
  const got = parsed.items;
  const posBad = exp.flatMap((e, i) => { const g = got[i]; return g && g.kind === e.kind && g.track === e.track && g.start === e.start && g.end === e.end && g.in === e.in && g.out === e.out ? [] : [{ i, want: e, got: g ?? null }]; });
  // link pairs: the clipitems sharing a document link group list each other
  const groupOf = new Map<string, string>();
  exp.forEach((e, i) => { if (e.link && got[i]) groupOf.set(got[i]!.id, e.link); });
  const linkBad = got.flatMap((g) => {
    const mine = groupOf.get(g.id);
    const members = mine ? got.filter((x) => groupOf.get(x.id) === mine).map((x) => x.id).sort() : [];
    const listed = [...g.links].sort();
    return stable(mine && members.length > 1 ? members : []) === stable(listed) ? [] : [{ id: g.id, listed, members }];
  });
  const noteCodes = codes(ex.notes);
  const dropped = ['ix_xml_speed_dropped', 'ix_xml_freeze_dropped', 'ix_xml_audio_dropped'].every((c) => noteCodes.includes(c));
  const absent = !/timeremap|audiolevels|<timecode>/.test(ex.text);
  evidence.i9 = { parserError: parsed.error, timebase: parsed.timebase, ntsc: parsed.ntsc, clipitems: got.length, expected: exp.length, positionMismatches: posBad.slice(0, 6), linkMismatches: linkBad.slice(0, 6), notes: noteCodes, absent, fileName: ex.fileName };
  return parsed.error === null && stable(parsed.timebase) === stable(['30']) && stable(parsed.ntsc) === stable(['TRUE']) && got.length === exp.length && posBad.length === 0 && linkBad.length === 0 && dropped && absent
    ? true : fail('xmeml', evidence.i9);
}

// ---------- I10 ----------
const listFiles = (root: string): string[] => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).filter((p) => !/\.(db|sqlite)(-wal|-shm|-journal)?$/.test(p) && !/[/\\]logs?[/\\]/.test(p)).sort();
function hostile(name: string, url: string, schema = 'Clip.2'): string {
  const t = (v: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: 29.97002997002997, value: v });
  const rng = (d: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: t(0), duration: t(d) });
  return JSON.stringify({ OTIO_SCHEMA: schema, metadata: {}, name, enabled: true, markers: [], effects: [], source_range: rng(30), media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', metadata: {}, name, target_url: url, available_range: rng(240) } }, active_media_reference_key: 'DEFAULT_MEDIA' });
}
const timelineOf = (children: string[], name = 'hostile') => `{"OTIO_SCHEMA":"Timeline.1","metadata":{},"name":${JSON.stringify(name)},"global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","metadata":{},"name":"tracks","source_range":null,"effects":[],"markers":[],"enabled":true,"children":[{"OTIO_SCHEMA":"Track.1","metadata":{},"name":"V1","source_range":null,"effects":[],"markers":[],"enabled":true,"kind":"Video","children":[${children.join(',')}]}]}}`;
async function i10(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const plan = (content: string, fileName = 'x.otio') => http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/timeline-import/plan`, typeof content === 'string' && content.startsWith('RAW:') ? content.slice(4) : { content, fileName });
  const rows: Record<string, unknown> = {};
  const big = await plan(`RAW:${JSON.stringify({ content: 'x'.repeat(9 * 1024 * 1024), fileName: 'big.otio' })}`);
  rows.body9MiB = [big.status, big.body?.error?.code];
  const deep = await plan(`{"OTIO_SCHEMA":"Timeline.1","metadata":${'['.repeat(70)}${']'.repeat(70)}}`);
  rows.depth70 = [deep.status, deep.body?.error?.code];
  const inf = await plan('{"OTIO_SCHEMA":"Timeline.1","name":"x","global_start_time":Infinity}');
  rows.infinity = [inf.status, inf.body?.error?.code];
  const nan = await plan('{"OTIO_SCHEMA":"Timeline.1","name":"x","global_start_time":NaN}');
  rows.nan = [nan.status, nan.body?.error?.code];
  const py = await plan(timelineOf([hostile('fine', 'fine.mov'), hostile('snake', 'snake.mov', 'Python.1')]));
  rows.python = [py.status, py.body?.notes?.some((n: IxNote) => n.code === 'ix_unknown_schema')];
  // the hostile names on a server of their own with no media (no background work that writes files), so a new file can only come from here
  const hdir = path.join(w.base, 'i10');
  const sh = await startServer({ port: 0, dataDir: hdir, speechPython: null, voicePython: null, backupDir: null, libraryDir: null });
  opened.push(sh);
  const ha = { authorization: `Bearer ${sh.auth.tokens.agent}` };
  const hpid = ok(await http(sh, ha, 'POST', '/api/v1/projects', { name: 'hostile', width: W, height: H, frameRate: R }), 'hostile project').project.id as string;
  const before = listFiles(hdir);
  const content = timelineOf([hostile('x', 'http://127.0.0.1:1/x'), hostile('passwd', '../../etc/passwd'), hostile('קליפ\u202E\u0007 שלי', 'file:///C:/clips/%D7%A7%D7%9C%D7%99%D7%A4.mov')], 'ציר\u2066 זמן');
  const p = await http(sh, ha, 'POST', `/api/v1/projects/${hpid}/timeline-import/plan`, { content, fileName: 'עוין.otio' });
  const imp = await http(sh, ha, 'POST', `/api/v1/projects/${hpid}/timeline-import`, { content, fileName: 'עוין.otio' });
  const after = listFiles(hdir);
  const names = (p.body?.media ?? []).map((m: { name: string; binding: { how: string } }) => [m.name, m.binding.how]);
  const doc = sh.store.wholeProject(hpid).doc;
  const labels = imp.status === 200 ? Object.values(doc.markers ?? {}).filter((m) => m.sequenceId === imp.body.sequenceId).map((m) => m.label) : [];
  const seqName = imp.status === 200 ? doc.sequences[imp.body.sequenceId]?.name : null;
  rows.hostile = { planStatus: p.status, names, importStatus: imp.status, labels, seqName, newFiles: after.filter((x) => !before.includes(x)).map((x) => path.relative(hdir, x)) };
  evidence.i10 = rows;
  const clean = (s: string) => !/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(s);
  const h = rows.hostile as { names: [string, string][]; labels: string[]; seqName: string | null; newFiles: string[] };
  const checks = [
    stable(rows.body9MiB) === stable([413, 'ix_too_large']), stable(rows.depth70) === stable([422, 'ix_unreadable']), stable(rows.infinity) === stable([422, 'ix_unreadable']),
    stable(rows.nan) === stable([422, 'ix_unreadable']), stable(rows.python) === stable([200, true]),
    p.status === 200 && imp.status === 200, h.newFiles.length === 0,
    stable(h.names.map((n) => n[1])) === stable(['none', 'none', 'none']) && h.names[0]![0] === 'x' && h.names[1]![0] === 'passwd',
    h.names.every((n) => clean(n[0])) && h.labels.every(clean) && clean(h.seqName ?? ''), h.labels.some((l) => l.includes('קליפ')),
  ];
  return checks.every(Boolean) ? true : fail(`untrusted input (checks ${checks.map((c, i) => (c ? '' : i)).filter((x) => x !== '').join(',')} failed)`, rows);
}

// ---------- I11 ----------
async function i11(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const RATE = '29.97002997002997';
  const t = (v: number) => `{"OTIO_SCHEMA":"RationalTime.1","rate":${RATE},"value":${v}}`;
  const rng = (s: number, d: number) => `{"OTIO_SCHEMA":"TimeRange.1","start_time":${t(s)},"duration":${t(d)}}`;
  const ref = `{"DEFAULT_MEDIA":{"OTIO_SCHEMA":"ExternalReference.1","metadata":{},"name":"camera.mp4","target_url":"camera.mp4","available_range":${rng(0, 240)}}}`;
  const clip = (name: string, src: number, dur: number, link?: string) => `{"OTIO_SCHEMA":"Clip.2","metadata":${link ? `{"pulseframe":{"linkKey":"${link}"}}` : '{}'},"name":"${name}","enabled":true,"markers":[],"effects":[],"source_range":${rng(src, dur)},"media_references":${ref},"active_media_reference_key":"DEFAULT_MEDIA"}`;
  const gap = (dur: number) => `{"OTIO_SCHEMA":"Gap.1","metadata":{},"name":"","enabled":true,"markers":[],"effects":[],"source_range":${rng(0, dur)}}`;
  const trans = `{"OTIO_SCHEMA":"Transition.1","metadata":{},"name":"","transition_type":"SMPTE_Dissolve","in_offset":${t(0)},"out_offset":${t(10)}}`;
  const track = (kind: string, name: string, children: string[]) => `{"OTIO_SCHEMA":"Track.1","metadata":{},"name":"${name}","source_range":null,"effects":[],"markers":[],"enabled":true,"kind":"${kind}","children":[${children.join(',')}]}`;
  // ok 0–30; tail 30–60 reads the file's last 30 frames (no handle) and a dissolve leads into after 60–90; past 90–180 reads 200..290
  // of a 240-frame file; linkv 180–210 and linka 180–195 share a link key but differ in length (link rules: same start and length)
  const content = `{"OTIO_SCHEMA":"Timeline.1","metadata":{},"name":"guards","global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","metadata":{},"name":"tracks","source_range":null,"effects":[],"markers":[],"enabled":true,"children":[${track('Video', 'V1', [clip('ok', 0, 30), clip('tail', 210, 30), trans, clip('after', 0, 30), clip('past', 200, 90), clip('linkv', 0, 30, 'K1')])},${track('Audio', 'A1', [gap(180), clip('linka', 0, 15, 'K1')])}]}}`;
  const plan = await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/timeline-import/plan`, { content, fileName: 'guards.otio' });
  if (plan.status !== 200) return fail('plan', plan.body);
  const imp = await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/timeline-import`, { content, fileName: 'guards.otio', bindings: { m0: w.assets.v30 } });
  if (imp.status !== 200) return fail('import', imp.body);
  const doc = w.s.store.wholeProject(w.pid).doc;
  const seq = doc.sequences[imp.body.sequenceId]!;
  const placed = seq.tracks.flatMap((tr) => tr.clips.filter((c) => c.type === 'media') as MediaClip[]).map((c) => ({ start: fi(c.start), dur: fi(c.duration), transition: c.transition?.type ?? null, link: c.linkGroupId ?? null }));
  const nc = codes(imp.body.notes);
  const linkCode = (IX_NOTE_CODES as readonly string[]).find((c) => c === 'ix_link_dropped') ?? null;
  evidence.i11 = { placed, notes: nc, skipped: imp.body.skipped, linkNoteCode: linkCode };
  await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/undo`, {});
  const starts = placed.map((p) => p.start).sort((a, b) => a - b);
  const checks = [
    stable(starts) === stable([0, 30, 60, 180, 180]), // ok, tail, after, linkv, linka placed; past not placed
    nc.includes('ix_source_outside'), nc.includes('ix_transition_dropped') && placed.every((p) => p.transition === null),
    placed.every((p) => p.link === null), linkCode === null ? false : nc.includes(linkCode),
  ];
  return checks.every(Boolean) ? true : fail(`guards (checks ${checks.map((c, i) => (c ? '' : i)).filter((x) => x !== '').join(',')} failed${linkCode === null ? '; no note code says a link was left off (contract IX_NOTE_CODES has none)' : ''})`, evidence.i11);
}

// ---------- I12 ----------
async function i12(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  if (!w.i2) { const r = await i2(); if (r !== true) return `I2 did not import: ${r}`; }
  const rest = await exportText(w, 'otio');
  const m = await mcpCall(w.s, w.agent, 'export_timeline', { projectId: w.pid, format: 'otio' });
  const sameText = m.result?.text === rest.text;
  const mx = await mcpCall(w.s, w.agent, 'export_timeline', { projectId: w.pid, format: 'xmeml' });
  const sameXml = mx.result?.text === (await exportText(w, 'xmeml')).text;
  const mp = await mcpCall(w.s, w.agent, 'plan_timeline_import', { projectId: w.pid, content: rest.text, fileName: 'mcp.otio' });
  const mi = await mcpCall(w.s, w.agent, 'import_timeline', { projectId: w.pid, content: rest.text, fileName: 'mcp.otio', expectedRevision: mp.result?.revision });
  const doc = w.s.store.wholeProject(w.pid).doc;
  const mcpFacts = mi.result?.sequenceId ? facts(doc, mi.result.sequenceId) : null;
  const sameSeq = !!mcpFacts && diffFacts(w.i2!.facts, mcpFacts).length === 0;
  if (mi.result?.sequenceId) await http(w.s, w.agent, 'POST', `/api/v1/projects/${w.pid}/undo`, {});
  const obs = await http(w.s, w.observer, 'POST', `/api/v1/projects/${w.pid}/timeline-import`, { content: rest.text, fileName: 'o.otio' });
  const obsPlan = await http(w.s, w.observer, 'POST', `/api/v1/projects/${w.pid}/timeline-import/plan`, { content: rest.text, fileName: 'o.otio' });
  const g = w.s.governance.createGrant({ name: 'proposer', mode: 'propose', projectIds: [w.pid] }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }) as { token: string };
  const prop = await http(w.s, { authorization: `Bearer ${g.token}` }, 'POST', `/api/v1/projects/${w.pid}/timeline-import`, { content: rest.text, fileName: 'p.otio' });
  // open mode: a second server, the agent imports like the owner (no new gate)
  const openDir = path.join(w.base, 'open');
  const so = await startServer({ port: 0, dataDir: openDir, mode: 'open', modeFromEnv: true, speechPython: null, voicePython: null, backupDir: null, libraryDir: null });
  opened.push(so);
  const oa = { authorization: `Bearer ${so.auth.tokens.agent}` };
  const opid = ok(await http(so, oa, 'POST', '/api/v1/projects', { name: 'open', width: W, height: H, frameRate: R }), 'open project').project.id as string;
  await upload(so, oa, opid, w.files.v30);
  const oimp = await http(so, oa, 'POST', `/api/v1/projects/${opid}/timeline-import`, { content: timelineOf([hostile('camera.mp4', 'camera.mp4')], 'open'), fileName: 'open.otio' });
  evidence.i12 = { sameText, sameXml, mcpPlanRevision: mp.result?.revision ?? null, mcpImport: mi.result ? { placed: mi.result.placed, sequenceId: mi.result.sequenceId } : mi.error, sameSeq, observer: [obs.status, obs.body?.error?.code], observerPlan: obsPlan.status, propose: [prop.status, prop.body?.error?.code], open: [oimp.status, oimp.body?.placed ?? oimp.body?.error?.code] };
  const checks = [sameText, sameXml, sameSeq, obs.status === 403, obsPlan.status === 200, prop.status === 403 && prop.body?.error?.code === 'insufficient_scope', oimp.status === 200 && oimp.body?.placed === 1];
  return checks.every(Boolean) ? true : fail(`agents (checks ${checks.map((c, i) => (c ? '' : i)).filter((x) => x !== '').join(',')} failed)`, evidence.i12);
}

/** I1–I12 in the order of INTERCHANGE_PROOF_CHECKS. */
export const INTERCHANGE_PROOF_SERVER: Record<string, () => Promise<true | string>> = { I1: i1, I2: i2, I3: i3, I4: i4, I5: i5, I6: i6, I7: i7, I8: i8, I9: i9, I10: i10, I11: i11, I12: i12 };
