/**
 * proof:sounddesign, part server (builder W2): D1, D3, D4, D5, D6, D7, D8, D10 and D11 of sounddesign-proof.ts, over the real server
 * (startServer({ port: 0 }) on 127.0.0.1) with W1's real planner and op and W2's runtime. Until all three are built every check answers
 * "BLOCKED: …", never a pass. No browser and no web bundle: the exports are WAV, mixed by the server (ADR-0005's audio half).
 *
 * SYNTHETIC fixtures only, made here and deleted at the end: one 36 s 320×180 testsrc video at 25 fps with a 440 Hz sine (ffmpeg lavfi),
 * a 4 s SILENT WAV (the "speech", with a TYPED transcript phrase 0.5–3.5 s: nobody spoke; silent so that it adds nothing to the export), owner-review answers written through the
 * booth's own PUT route (LABELLED synthetic answers: nobody listened). The film (25 fps): six 6 s clips of the video on V1 with their
 * linked sound on A1 (no transcript, so A1 is not a speech source), transitions whip-left 8 f at 6 s, flash 6 f at 12 s, dissolve 10 f at
 * 18 s, dip-black 10 f at 24 s; titles at 1 s (2 s), 20 s (1 s) and 33 s (2 s); the speech clip at 19 s on its own track (phrase
 * 19.5–22.5 s on the timeline); a track «mixed» holding the transcribed speech at 0 s and 4 s of camera sound at 30 s (partly transcribed). D3 uses its own 30 fps project of 41 half-second clips with 40 whips. The fixture differs from the
 * pre-pass header's six 2 s clips: the film cap (one sound per 8 s) would leave a 12 s film one or two sounds, too few to measure D6–D8.
 *
 * Nothing is listened to: onsets by cross-correlation with the stored bytes, levels as least-squares scales and sample peaks, all from the
 * exported WAV. The loudness target and the master limiter are absent on every proof project (checked), so the WAV is the mix as planned.
 * D6–D8 export a WAV: the export refuses to start without the web bundle (`pnpm build`), so they answer BLOCKED without it.
 * D10's rebuild half: a family film rebuilt through the recipe route does not count the sounds as its own edits (d10Rebuild); the story
 * rebuild is covered by the unit test apps/server/src/soundDesignRebuild.test.ts (same server regeneration code path, pure).
 * Run alone: `tsx --import ./packages/evals/src/proof-mode.ts packages/evals/src/sounddesign-proof.server.ts` (0 pass, 1 fail, 2 blocked).
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  canonical, CUE_ALTERNATIVES, SOUND_DESIGN_API, SOUND_DESIGN_LIMITS, SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_PLAN_BUILT, SOUND_DESIGN_SOUNDS, SOUND_SKIP_WHY,
  soundDesignRunOf, type ProjectDocument, type SoundDesignPlanView, type SoundDesignSfxId, type SoundDesignSoundsView,
} from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { SFX, sfxFfmpegArgs } from '../../../apps/server/src/sfx.ts';
import { SOUND_DESIGN_RUNTIME_BUILT } from '../../../apps/server/src/soundDesign/runtime.ts';

export const SOUND_DESIGN_SERVER_BUILT = SOUND_DESIGN_PLAN_BUILT && SOUND_DESIGN_OPS_BUILT && SOUND_DESIGN_RUNTIME_BUILT;
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../apps/web/dist');
const NO_WEB = 'BLOCKED: the web bundle is missing (`pnpm build`): the export refuses to start without its render page, even for a WAV';
const NOT_BUILT = 'BLOCKED: the planner (W1), the op body (W1) or the server runtime (W2) is not built in this build';
const R25 = { num: 25, den: 1 }, R30 = { num: 30, den: 1 };
const W = 320, H = 180, SR = 48000;
const sec = (s: number) => T.rt(Math.round(s * 1000), 1000);
const evidence: Record<string, unknown> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', ...args], { maxBuffer: 1 << 28 });
const fail = (what: string, got: unknown) => `${what}: ${JSON.stringify(got).slice(0, 900)}`;
const sha = (b: Buffer) => `sha256:${createHash('sha256').update(b).digest('hex')}`;

type Who = Record<string, string>;
interface World { s: RunningServer; base: string; owner: Who; agent: Who; video: string; speech: string }
let worldP: Promise<World | string> | null = null;
const world = () => (worldP ??= makeWorld().catch((e) => `the fixture could not be built: ${String((e as Error)?.stack ?? e).slice(0, 600)}`));

async function makeWorld(): Promise<World | string> {
  if (!SOUND_DESIGN_SERVER_BUILT) return NOT_BUILT;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sounddesign-proof-'));
  const video = path.join(base, 'film.mp4'), speech = path.join(base, 'speech.wav');
  ff(['-f', 'lavfi', '-i', `testsrc=size=${W}x${H}:rate=25:duration=36`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=36', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video]);
  // the speech is SILENT with a typed phrase: the engine ducks under phrases of clips with gain > 0 (packages/engine/src/audio.ts
  // speechRanges), and a silent speech clip at gain 1 adds nothing to the effects-only export
  ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '4', '-ac', '1', '-c:a', 'pcm_s16le', speech]);
  evidence.fixtureBytes = { video: fs.statSync(video).size, speech: fs.statSync(speech).size };
  const s = await startServer({ port: 0, dataDir: path.join(base, 'data'), webDist: WEB, speechPython: null, voicePython: null, backupDir: null });
  const cookie = s.auth.issueSession(new Request(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner } })).split(';')[0]!;
  return { s, base, video, speech, owner: { origin: s.url, cookie, connection: 'close' }, agent: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } };
}

async function call(w: World, who: Who, method: string, p: string, body?: unknown): Promise<{ status: number; body: any; raw: Buffer }> {
  const r = await fetch(`${w.s.url}/api/v1${p}`, { method, headers: { ...who, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = Buffer.from(await r.arrayBuffer());
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? JSON.parse(raw.toString('utf8')) : null, raw };
}
const ok = <B>(r: { status: number; body: B }, what: string): B => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
async function mcp(w: World, token: string, name: string, args: unknown): Promise<{ isError: boolean; text: string }> {
  const r = await fetch(`${w.s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } }) });
  const text = await r.text();
  const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
  return { isError: msg.result?.isError === true, text: msg.result?.content?.[0]?.text ?? JSON.stringify(msg.error ?? msg) };
}
const tx = async (w: World, pid: string, ops: { op: string; args: unknown }[]) => ok(await call(w, w.owner, 'POST', `/projects/${pid}/transactions`, { ops }), `commit ${ops.map((o) => o.op).join(',')}`) as { revision: number; results: { output?: Record<string, any> }[] };
const doc = (w: World, pid: string): ProjectDocument => w.s.store.wholeProject(pid).doc;
const rev = (w: World, pid: string) => w.s.store.wholeProject(pid).revision;
const clips = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips.map((c) => ({ c, t })));

async function upload(w: World, pid: string, file: string): Promise<string> {
  const r = await fetch(`${w.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...w.owner, 'x-filename': path.basename(file) }, body: new Uint8Array(fs.readFileSync(file)) });
  const j = (await r.json()) as { assetId?: string };
  if (!j.assetId) throw new Error(`upload of ${path.basename(file)}: ${JSON.stringify(j).slice(0, 300)}`);
  return j.assetId;
}
/** The automatic footage analysis an import starts lands as a background commit: let it finish so revisions count only our edits. */
async function settle(w: World, pid: string): Promise<void> {
  const t0 = Date.now();
  for (;;) {
    const u = (await call(w, w.owner, 'GET', `/projects/${pid}/understand`)).body;
    if (u?.job == null && (u?.last != null || Date.now() - t0 > 3000)) return;
    if (Date.now() - t0 > 90_000) throw new Error(`the automatic footage analysis did not end within 90 s: ${JSON.stringify(u?.job).slice(0, 200)}`);
    await sleep(200);
  }
}

interface Film { pid: string; ids: Record<string, string>; tracks: Record<string, string>; phrase: [number, number] }
async function film(w: World, name: string): Promise<Film> {
  const pid = ok(await call(w, w.owner, 'POST', '/projects', { name, width: W, height: H, frameRate: R25 }), 'create project').project.id as string;
  const vid = await upload(w, pid, w.video), sp = await upload(w, pid, w.speech);
  await settle(w, pid);
  const ids: Record<string, string> = {}, tracks: Record<string, string> = {};
  for (let i = 0; i < 6; i++) ids[`v${i}`] = (await tx(w, pid, [{ op: 'add_clip', args: { assetId: vid, start: sec(6 * i), sourceIn: sec(6 * i), duration: sec(6) } }])).results[0]!.output!.clipId;
  const tr: [string, string, number][] = [['v1', 'whip-left', 8], ['v2', 'flash', 6], ['v3', 'dissolve', 10], ['v4', 'dip-black', 10]];
  await tx(w, pid, tr.map(([k, type, frames]) => ({ op: 'set_transition', args: { clipId: ids[k], type, frames } })));
  for (const [k, s, d] of [['t1', 1, 2], ['t20', 20, 1], ['t33', 33, 2]] as const) ids[k] = (await tx(w, pid, [{ op: 'add_text', args: { text: `כותרת ${s}`, start: sec(s), duration: sec(d) } }])).results[0]!.output!.clipId;
  tracks.speech = (await tx(w, pid, [{ op: 'add_track', args: { kind: 'audio', name: 'speech' } }])).results[0]!.output!.trackId;
  ids.speech = (await tx(w, pid, [{ op: 'add_clip', args: { assetId: sp, trackId: tracks.speech, start: sec(19) } }])).results[0]!.output!.clipId;
  await tx(w, pid, [{ op: 'set_transcript', args: { assetId: sp, language: 'he', origin: 'manual', segments: [{ start: sec(0.5), duration: sec(3), text: 'טקסט מוקלד לבדיקה' }] } }]);
  // a PARTLY transcribed track (C5): the transcribed speech at 0 s and the camera sound 30–34 s (its picture removed)
  tracks.mixed = (await tx(w, pid, [{ op: 'add_track', args: { kind: 'audio', name: 'mixed' } }])).results[0]!.output!.trackId;
  ids.mixedSpeech = (await tx(w, pid, [{ op: 'add_clip', args: { assetId: sp, trackId: tracks.mixed, start: T.ZERO } }])).results[0]!.output!.clipId;
  const pic = (await tx(w, pid, [{ op: 'add_clip', args: { assetId: vid, start: sec(30), sourceIn: sec(30), duration: sec(4), audioTrackId: tracks.mixed } }])).results[0]!.output!.clipId;
  await tx(w, pid, [{ op: 'delete_clip', args: { clipId: pic, includeLinked: false } }]);
  const d = doc(w, pid);
  tracks.camera = clips(d).find(({ c, t }) => t.kind === 'audio' && c.type === 'media' && c.assetId === vid)?.t.id ?? '';
  return { pid, ids, tracks, phrase: [19.5, 22.5] };
}

const sounds = async (w: World, who: Who): Promise<SoundDesignSoundsView> => ok(await call(w, who, 'GET', '/sound-design/sounds'), 'sounds');
const planOf = async (w: World, who: Who, pid: string): Promise<SoundDesignPlanView> => ok(await call(w, who, 'GET', `/projects/${pid}/sound-suggestions`), 'plan');
const apply = (w: World, who: Who, pid: string, body: unknown) => call(w, who, 'POST', `/projects/${pid}/sound-suggestions/apply`, body);
const ALL_OK = Object.fromEntries(SOUND_DESIGN_SOUNDS.map((s) => [s.id, 'ok'])) as Record<SoundDesignSfxId, 'ok'>;
/** Answers through the booth's own routes (LABELLED synthetic answers): every row of the ten is cleared first, then the given verdicts. */
async function answer(w: World, verdicts: Partial<Record<SoundDesignSfxId, 'ok' | 'bad'>>, played: 'this-build' | 'other' = 'this-build'): Promise<void> {
  const rows = (await sounds(w, w.owner)).sounds;
  for (const r of rows) await call(w, w.owner, 'DELETE', `/booth/answers/${encodeURIComponent(r.boothItemId)}`);
  for (const [id, verdict] of Object.entries(verdicts)) {
    const r = rows.find((x) => x.sfxId === id)!;
    ok(await call(w, w.owner, 'PUT', `/booth/answers/${encodeURIComponent(r.boothItemId)}`, { verdict, recipe: r.recipe, played: played === 'this-build' ? r.contentSha256 : `sha256:${'d'.repeat(64)}` }), `answer ${id}`);
  }
}
const withMode = async <R>(w: World, mode: 'open' | 'guarded', f: () => Promise<R>): Promise<R> => {
  const before = w.s.auth.serverMode; // the server mode as every check reads it (auth.serverMode → routes' warnsOpen and actsAsOwner)
  w.s.auth.serverMode = () => mode;
  try { return await f(); } finally { w.s.auth.serverMode = before; }
};

// ---------- WAV helpers ----------
function wavData(b: Buffer): { channels: number; rate: number; data: Buffer } {
  let at = 12, channels = 0, rate = 0;
  while (at + 8 <= b.length) {
    const id = b.toString('ascii', at, at + 4), size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') { channels = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); }
    if (id === 'data') return { channels, rate, data: b.subarray(at + 8, at + 8 + size) };
    at += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
}
/** stereo s16 → interleaved floats in [-1, 1) */
const pcm = (b: Buffer): Float32Array => { const { data } = wavData(b); const out = new Float32Array(data.length / 2); for (let i = 0; i < out.length; i++) out[i] = data.readInt16LE(2 * i) / 32768; return out; };
const peakDb = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let i = Math.max(0, from); i < Math.min(x.length, to); i++) m = Math.max(m, Math.abs(x[i]!)); return m === 0 ? null : 20 * Math.log10(m); };

async function exportWav(w: World, pid: string, name: string): Promise<Float32Array | string> {
  const r = await call(w, w.owner, 'POST', `/projects/${pid}/exports`, { format: 'wav' });
  if (!r.body?.jobId) return `the export ${name} did not start: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;
  const until = Date.now() + 10 * 60_000;
  for (;;) {
    const j = (await call(w, w.owner, 'GET', `/jobs/${r.body.jobId}`)).body;
    if (j.status === 'succeeded') return pcm((await call(w, w.owner, 'GET', `/jobs/${j.id}/output`)).raw);
    if (['failed', 'canceled'].includes(j.status) || Date.now() > until) return `the export ${name} ${j.status}: ${JSON.stringify(j.error).slice(0, 300)}`;
    await sleep(250);
  }
}

// ---------- D1 ----------
async function d1(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const rows = (await sounds(w, w.owner)).sounds;
  const out: unknown[] = [];
  let bad = 0;
  for (const s of SOUND_DESIGN_SOUNDS) {
    const def = SFX.find((x) => x.id === s.id);
    const row = rows.find((r) => r.sfxId === s.id);
    const file = path.join(w.base, `d1-${s.id}.wav`);
    if (def) ff(sfxFfmpegArgs(def.graph, file).slice(4)); // the production ffmpeg line, rendered here independently of the server
    const bytes = def ? fs.readFileSync(file) : Buffer.alloc(0);
    const mine = def ? { sha: sha(bytes), peak: peakDb(pcm(bytes)) } : null;
    fs.rmSync(file, { force: true });
    const r = { id: s.id, inSfx: !!def, seconds: def?.seconds, category: def?.category, pinned: [T.toSeconds(s.seconds), s.category], route: row ? { peak: row.peakDbfs, sha: row.contentSha256 } : null, here: mine };
    if (!def || def.seconds !== T.toSeconds(s.seconds) || def.category !== s.category || !row || row.contentSha256 !== mine!.sha || row.peakDbfs === null || mine!.peak === null || Math.abs(row.peakDbfs - mine!.peak) > 1e-9) bad++;
    out.push(r);
  }
  evidence.D1 = { note: 'peak = sample peak, stereo 48 kHz s16, max over both channels, of this machine\'s render; not claimed for another ffmpeg build', rows: out };
  return bad ? fail('the ten sounds', out) : true;
}

// ---------- D3 ----------
async function d3(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const pid = ok(await call(w, w.owner, 'POST', '/projects', { name: 'density', width: W, height: H, frameRate: R30 }), 'project').project.id as string;
  const vid = await upload(w, pid, w.video);
  await settle(w, pid);
  const half = T.frameTime(15, R30);
  const made = await tx(w, pid, Array.from({ length: 41 }, (_, i) => ({ op: 'add_clip', args: { assetId: vid, start: T.frameTime(15 * i, R30), sourceIn: T.frameTime(15 * i + 30, R30), duration: half, withLinkedAudio: false } })));
  const ids = made.results.map((r) => r.output!.clipId as string);
  await tx(w, pid, ids.slice(1).map((clipId) => ({ op: 'set_transition', args: { clipId, type: 'whip-left', frames: 4 } })));
  await answer(w, ALL_OK);
  const p = (await planOf(w, w.owner, pid)).plan;
  const starts = p.suggestions.map((s) => T.toSeconds(s.start)).sort((a, b) => a - b);
  const dur = T.toSeconds(T.frameTime(15 * 41, R30));
  const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
  const crowded = starts.some((a) => starts.filter((b) => b >= a && b < a + T.toSeconds(SOUND_DESIGN_LIMITS.window)).length > SOUND_DESIGN_LIMITS.perWindow);
  const cap = Math.min(SOUND_DESIGN_LIMITS.filmMax, Math.ceil(dur / SOUND_DESIGN_LIMITS.filmSecondsPerSound));
  const whys = [...new Set(p.skipped.map((x) => x.why))];
  // C5/D8 second half: no transcript in this film → the track the op creates has no ducking
  const r = await apply(w, w.owner, pid, { expectedRevision: (await planOf(w, w.owner, pid)).revision, keys: [p.suggestions[0]!.key] });
  const track = r.status === 200 ? doc(w, pid).sequences[doc(w, pid).mainSequenceId]!.tracks.find((t) => t.id === r.body.trackId) : undefined;
  evidence.D3 = { seconds: dur, transitions: 40, starts, minGapSeconds: gaps.length ? Math.min(...gaps) : null, cap, skippedWhy: whys, skipped: p.skipped.length, speechSources: p.speechSources, createdTrackDuck: track?.audio?.duck ?? null };
  const okD3 = starts.length > 0 && starts.length <= cap && gaps.every((g) => g >= T.toSeconds(SOUND_DESIGN_LIMITS.minGap) - 1e-9) && !crowded && p.skipped.length > 0 && whys.every((x) => (SOUND_SKIP_WHY as readonly string[]).includes(x));
  return okD3 && r.status === 200 && !!track && !track.audio?.duck && p.speechSources.length === 0 ? true : fail('density', { ...(evidence.D3 as object), apply: r.status === 200 ? 200 : r.body });
}

// ---------- D4 ----------
async function d4(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  const f = await film(w, 'heard');
  const rows: Record<string, unknown> = {};
  // guarded, forced (the proof default is guarded, but PF_MODE=open must not turn this half into an open-mode run)
  await withMode(w, 'guarded', async () => {
  await answer(w, { ...ALL_OK, 'sfx.whoosh-short': 'bad' });
  const g1 = (await planOf(w, w.owner, f.pid)).plan;
  rows.whooshShortBad = { used: g1.suggestions.filter((s) => s.sfxId === 'sfx.whoosh-short').length, inAlternatives: g1.suggestions.filter((s) => s.alternatives.includes('sfx.whoosh-short')).length, kinds: g1.suggestions.map((s) => `${s.kind}:${s.sfxId}`) };
  await answer(w, { ...ALL_OK, ...Object.fromEntries(CUE_ALTERNATIVES['transition-move'].map((x) => [x, 'bad'])) });
  const g2 = (await planOf(w, w.owner, f.pid)).plan;
  rows.allMoveBad = { moveSuggestions: g2.suggestions.filter((s) => s.kind === 'transition-move').length, droppedBad: g2.droppedBad };
  await answer(w, {});
  const g3 = await planOf(w, w.owner, f.pid);
  const key = g1.suggestions[0]?.key ?? 'none';
  const nh = await apply(w, w.owner, f.pid, { expectedRevision: g3.revision, keys: [key] });
  rows.unanswered = { offered: g3.plan.suggestions.length, apply: [nh.status, nh.body?.error?.code] };
  await answer(w, ALL_OK, 'other');
  rows.otherBytes = (await sounds(w, w.owner)).sounds.map((s) => s.heard);
  });
  // open
  const open = await withMode(w, 'open', async () => {
    await answer(w, {});
    const p = await planOf(w, w.owner, f.pid);
    const s = p.plan.suggestions[0]!;
    const alt = CUE_ALTERNATIVES[s.kind].find((x) => x !== s.sfxId)!;
    await answer(w, { [alt]: 'bad' });
    const badR = await apply(w, w.owner, f.pid, { expectedRevision: p.revision, keys: [s.key], replace: { [s.key]: alt } });
    const p2 = await planOf(w, w.owner, f.pid);
    const placed = await apply(w, w.owner, f.pid, { expectedRevision: p2.revision, keys: [s.key] });
    const ow = (await call(w, w.owner, 'GET', '/open-warnings')).body;
    const entries = (ow?.entries ?? []).filter((e: { type: string; projectId: string }) => e.type === 'sounddesign.apply' && e.projectId === f.pid);
    return { badReplace: [badR.status, badR.body?.error?.code], badOffered: p2.plan.suggestions.filter((x) => x.sfxId === alt).length, placed: placed.status === 200 ? placed.body.placed : placed.body, warnings: placed.body?.openWarnings, openWarningRows: entries.map((e: { warning: { code: string } }) => e.warning.code) };
  });
  rows.open = open;
  evidence.D4 = { note: 'LABELLED synthetic booth answers through the booth routes; nobody listened', ...rows };
  const wr = rows.whooshShortBad as { used: number; inAlternatives: number }, mv = rows.allMoveBad as { moveSuggestions: number; droppedBad?: number }, un = rows.unanswered as { offered: number; apply: unknown[] };
  const good = wr.used === 0 && wr.inAlternatives === 0 && mv.moveSuggestions === 0 && (mv.droppedBad ?? 0) >= 1 && un.offered === 0 && un.apply[0] === 409 && un.apply[1] === SOUND_DESIGN_API.notHeard.code
    && (rows.otherBytes as string[]).every((h) => h === 'unheard')
    && open.badReplace[0] === 409 && open.badReplace[1] === SOUND_DESIGN_API.markedBad.code && open.badOffered === 0
    && Array.isArray(open.placed) && open.placed.length === 1 && open.placed[0].heard === false && open.warnings?.[0]?.code === 'sound_unheard' && open.openWarningRows.length === 1 && open.openWarningRows[0] === 'sound_unheard';
  return good ? true : fail('heard in both modes', rows);
}

// ---------- D5 ----------
async function d5(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  await answer(w, ALL_OK);
  const f = await film(w, 'undo');
  const p = await planOf(w, w.owner, f.pid);
  const keys = p.plan.suggestions.filter((s) => s.default === 'on').map((s) => s.key);
  const before = canonical(doc(w, f.pid));
  const r = await apply(w, w.owner, f.pid, { expectedRevision: p.revision, keys });
  if (r.status !== 200) return fail('accept all', r.body);
  const applied = canonical(doc(w, f.pid));
  const events = w.s.store.eventsSince(f.pid, p.revision);
  const u = await call(w, w.owner, 'POST', `/projects/${f.pid}/undo`, {});
  const undoneSame = canonical(doc(w, f.pid)) === before;
  const re = await call(w, w.owner, 'POST', `/projects/${f.pid}/redo`, {});
  const redoneSame = canonical(doc(w, f.pid)) === applied;
  // D5a / D5b / D5c on a second film
  const g = await film(w, 'undo-assets');
  const sfx = (await planOf(w, w.owner, g.pid)).plan.suggestions[0]!.sfxId;
  const hash = (await sounds(w, w.owner)).sounds.find((x) => x.sfxId === sfx)!.contentSha256!;
  const count = () => Object.values(doc(w, g.pid).assets).filter((a) => a.contentHash === hash).length;
  const one = async (keyOf: (pl: SoundDesignPlanView) => { key: string; replace?: SoundDesignSfxId } | undefined) => {
    const pl = await planOf(w, w.owner, g.pid);
    const k = keyOf(pl);
    if (!k) return null;
    return apply(w, w.owner, g.pid, { expectedRevision: pl.revision, keys: [k.key], ...(k.replace ? { replace: { [k.key]: k.replace } } : {}) });
  };
  const first = await one((pl) => pl.plan.suggestions.find((s) => s.sfxId === sfx));
  const b5 = { afterApply: count(), afterUndo: -1, afterRedo: -1, secondApply: -1, a: { before: -1, afterApply: -1, afterUndo: -1, sameDoc: false } };
  await call(w, w.owner, 'POST', `/projects/${g.pid}/undo`, {}); b5.afterUndo = count();
  await call(w, w.owner, 'POST', `/projects/${g.pid}/redo`, {}); b5.afterRedo = count();
  const second = await one((pl) => { const s = pl.plan.suggestions.find((x) => x.sfxId === sfx) ?? pl.plan.suggestions.find((x) => x.alternatives.includes(sfx)); return s ? { key: s.key, ...(s.sfxId === sfx ? {} : { replace: sfx }) } : undefined; });
  b5.secondApply = second?.status === 200 ? count() : -1;
  // D5a: the sound is in the project (from the first apply); a third apply that uses it, undone: the asset stays, document as before
  const beforeA = canonical(doc(w, g.pid));
  b5.a.before = count();
  const third = await one((pl) => { const s = pl.plan.suggestions.find((x) => x.sfxId === sfx) ?? pl.plan.suggestions.find((x) => x.alternatives.includes(sfx)); return s ? { key: s.key, ...(s.sfxId === sfx ? {} : { replace: sfx }) } : undefined; });
  b5.a.afterApply = count();
  if (third?.status === 200) { await call(w, w.owner, 'POST', `/projects/${g.pid}/undo`, {}); b5.a.afterUndo = count(); b5.a.sameDoc = canonical(doc(w, g.pid)) === beforeA; }
  evidence.D5 = { keys: keys.length, revisionBefore: p.revision, revisionAfter: r.body.revision, history: events.map((e) => `${e.revision} ${e.kind} ${e.actor} ${(e.ops ?? []).join(',')}`), undo: u.status, undoneSame, redo: re.status, redoneSame, assets: b5, first: first?.status, second: second?.status, third: third?.status ?? null };
  const good = r.body.revision === p.revision + 1 && events.length === 1 && u.status === 200 && undoneSame && re.status === 200 && redoneSame
    && first?.status === 200 && b5.afterApply === 1 && b5.afterUndo === 0 && b5.afterRedo === 1 && b5.secondApply === 1 && third?.status === 200 && b5.a.before === 1 && b5.a.afterApply === 1 && b5.a.afterUndo === 1 && b5.a.sameDoc;
  return good ? true : fail('one transaction, exact undo, assets', evidence.D5);
}

// ---------- D6, D7, D8: one film, every suggestion accepted, everything but the effects track at gain 0, one WAV ----------
interface Measured { key: string; sfxId: string; startSample: number; length: number; lag: number; corr: number; scaleDb: number | null; peakDbfs: number | null; where: 'under' | 'outside' | 'edge' }
let mixP: Promise<{ rows: Measured[]; outsideMax: number; plan: SoundDesignPlanView; duck: unknown; settings: unknown; leftOut: unknown } | string> | null = null;
const mixed = () => (mixP ??= measureMix().catch((e) => `threw: ${String((e as Error)?.stack ?? e).slice(0, 600)}`));
async function measureMix() {
  const w = await world(); if (typeof w === 'string') return w;
  if (!fs.existsSync(path.join(WEB, 'render.html'))) return NO_WEB;
  await answer(w, ALL_OK);
  const f = await film(w, 'levels');
  const plan = await planOf(w, w.owner, f.pid);
  const r = await apply(w, w.owner, f.pid, { expectedRevision: plan.revision, keys: plan.plan.suggestions.map((s) => s.key) });
  if (r.status !== 200) return fail('accept every suggestion', r.body);
  const d0 = doc(w, f.pid);
  const settings = { loudness: (d0.settings as { loudness?: unknown }).loudness ?? null, limiter: (d0.settings as { limiter?: unknown }).limiter ?? null };
  if (settings.loudness !== null || settings.limiter !== null) return fail('the proof copy must have no loudness target and no limiter', settings);
  // the proof copy: every other sound clip at gain 0, except the silent speech (a clip at gain 0, or a muted track, is no ducking source)
  const others = clips(d0).filter(({ c, t }) => t.kind === 'audio' && t.id !== r.body.trackId && t.id !== f.tracks.speech && c.type === 'media').map(({ c }) => c.id);
  await tx(w, f.pid, others.map((clipId) => ({ op: 'set_clip_gain', args: { clipId, gain: 0 } })));
  const x = await exportWav(w, f.pid, 'effects-only');
  if (typeof x === 'string') return x;
  const d = doc(w, f.pid);
  const effects = d.sequences[d.mainSequenceId]!.tracks.find((t) => t.id === r.body.trackId)!;
  const mask = new Uint8Array(x.length / 2);
  const rows: Measured[] = [];
  const att = SOUND_DESIGN_LIMITS.duckAttackMs / 1000, rel = SOUND_DESIGN_LIMITS.duckReleaseMs / 1000;
  for (const pl of r.body.placed as { key: string; clipId: string; sfxId: string; gain: number }[]) {
    const c = effects.clips.find((k) => k.id === pl.clipId)!;
    if (c.type !== 'media') continue;
    const ref = pcm(fs.readFileSync(w.s.store.blobPath(d.assets[c.assetId]!.contentHash)));
    const at = T.nearestSampleIndex(c.start, SR), len = Math.min(ref.length / 2, T.nearestSampleIndex(c.duration, SR));
    for (let i = Math.max(0, at - 2); i < Math.min(mask.length, at + len + 2); i++) mask[i] = 1;
    // best lag in ±3 samples by normalised correlation over both channels; then the least-squares scale at that lag
    let best = { lag: 0, corr: -2 };
    for (let lag = -3; lag <= 3; lag++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < len * 2; i++) { const xi = x[(at + lag) * 2 + i] ?? 0, yi = ref[i]!; xy += xi * yi; xx += xi * xi; yy += yi * yi; }
      const corr = xy / Math.sqrt(Math.max(1e-30, xx * yy));
      if (corr > best.corr) best = { lag, corr };
    }
    let xy = 0, yy = 0;
    for (let i = 0; i < len * 2; i++) { const xi = x[(at + best.lag) * 2 + i] ?? 0, yi = ref[i]! * pl.gain; xy += xi * yi; yy += yi * yi; }
    const a0 = T.toSeconds(c.start), a1 = a0 + len / SR;
    const where = a0 >= f.phrase[0] && a1 <= f.phrase[1] ? 'under' : a1 <= f.phrase[0] - att || a0 >= f.phrase[1] + rel ? 'outside' : 'edge';
    rows.push({ key: pl.key, sfxId: pl.sfxId, startSample: at, length: len, lag: best.lag, corr: Number(best.corr.toFixed(6)), scaleDb: xy > 0 ? Number((20 * Math.log10(xy / yy)).toFixed(3)) : null, peakDbfs: peakDb(x, at * 2, (at + len) * 2), where });
  }
  let outsideMax = 0;
  for (let i = 0; i < mask.length; i++) if (!mask[i]) outsideMax = Math.max(outsideMax, Math.abs(x[2 * i]!), Math.abs(x[2 * i + 1]!));
  return { rows, outsideMax, plan, duck: effects.audio?.duck ?? null, settings, leftOut: { sources: plan.plan.speechSources, leftOut: plan.plan.speechLeftOut, speechTrack: f.tracks.speech, cameraTrack: f.tracks.camera, mixedTrack: f.tracks.mixed } };
}
async function d6(): Promise<true | string> {
  const m = await mixed(); if (typeof m === 'string') return m;
  evidence.D6 = { note: 'onset = best lag of the normalised cross-correlation with the stored bytes (±3 searched); silence outside every placed sound ±2 samples', rows: m.rows.map(({ key, sfxId, startSample, lag, corr }) => ({ key, sfxId, startSample, lag, corr })), outsideMaxAbs: m.outsideMax };
  return m.rows.length > 0 && m.rows.every((r) => Math.abs(r.lag) <= 1 && r.corr > 0.99) && m.outsideMax === 0 ? true : fail('onsets and silence', evidence.D6);
}
async function d7(): Promise<true | string> {
  const m = await mixed(); if (typeof m === 'string') return m;
  evidence.D7 = { note: 'loudness target and master limiter absent on the proof copy (checked); sample peak of the effects track alone, not true peak', settings: m.settings, ceilingDbfs: SOUND_DESIGN_LIMITS.ceilingDbfs, rows: m.rows.map(({ key, sfxId, peakDbfs }) => ({ key, sfxId, peakDbfs })) };
  return m.rows.length > 0 && m.rows.every((r) => r.peakDbfs === null || r.peakDbfs <= SOUND_DESIGN_LIMITS.ceilingDbfs + 1e-9) ? true : fail('peaks', evidence.D7);
}
async function d8(): Promise<true | string> {
  const m = await mixed(); if (typeof m === 'string') return m;
  const lo = m.leftOut as { sources: string[]; leftOut: { trackId: string }[]; speechTrack: string; cameraTrack: string; mixedTrack: string };
  const duck = m.duck as { sourceTrackIds?: string[]; reductionDb?: number } | null;
  const under = m.rows.filter((r) => r.where === 'under'), outside = m.rows.filter((r) => r.where === 'outside');
  evidence.D8 = { note: 'scale = least-squares gain of the exported sound against stored bytes × stored gain; under the typed phrase expected −10 dB (±0.5), outside 0 (±0.5); sounds across a ramp edge are not judged', duck, sources: lo, under: under.map((r) => [r.key, r.scaleDb]), outside: outside.map((r) => [r.key, r.scaleDb]), edge: m.rows.filter((r) => r.where === 'edge').map((r) => r.key) };
  const good = lo.sources.length === 1 && lo.sources[0] === lo.speechTrack && lo.leftOut.some((x) => x.trackId === lo.mixedTrack) && !lo.sources.includes(lo.cameraTrack) && duck?.sourceTrackIds?.length === 1 && duck.sourceTrackIds[0] === lo.speechTrack && duck.reductionDb === SOUND_DESIGN_LIMITS.speechDuckDb
    && under.length >= 1 && outside.length >= 1 && under.every((r) => r.scaleDb !== null && Math.abs(r.scaleDb + SOUND_DESIGN_LIMITS.speechDuckDb) <= 0.5) && outside.every((r) => r.scaleDb !== null && Math.abs(r.scaleDb) <= 0.5);
  return good ? true : fail('ducking under the transcript (D3 holds the no-transcript half)', evidence.D8);
}

// ---------- D10 ----------
async function d10(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  await answer(w, ALL_OK);
  const f = await film(w, 'gone');
  const p = await planOf(w, w.owner, f.pid);
  const r = await apply(w, w.owner, f.pid, { expectedRevision: p.revision, keys: p.plan.suggestions.map((s) => s.key) });
  if (r.status !== 200) return fail('accept every suggestion', r.body);
  const placed = r.body.placed as { key: string; clipId: string }[];
  const byKey = new Map(p.plan.suggestions.map((s) => [s.key, s]));
  // the anchor of one cue removed (what a rebuild does to the clips it replaces), and another placed sound deleted by hand
  const gone = placed.find((x) => byKey.get(x.key)!.kind !== 'title') ?? placed[0]!;
  const hand = placed.find((x) => x.key !== gone.key);
  await tx(w, f.pid, [{ op: 'delete_clip', args: { clipId: byKey.get(gone.key)!.anchorClipId } }]);
  if (hand) await tx(w, f.pid, [{ op: 'delete_clip', args: { clipId: hand.clipId } }]);
  const q = (await planOf(w, w.owner, f.pid)).plan;
  const d = doc(w, f.pid);
  const run = soundDesignRunOf(d)!;
  const liveStarts = run.run.createdIds.flatMap((id) => clips(d).filter(({ c }) => c.id === id).map(({ c }) => T.toSeconds(c.start)));
  const near = q.suggestions.filter((s) => liveStarts.some((a) => Math.abs(T.toSeconds(s.start) - a) < T.toSeconds(SOUND_DESIGN_LIMITS.minGap)));
  evidence.D10 = { cueGone: q.kept, removedByHand: q.removedByHand.map((x) => x.key), offered: q.suggestions.map((s) => s.key), near: near.map((s) => s.key) };
  const good = q.kept.some((k) => k.clipId === gone.clipId && k.why === 'cue-gone') && (!hand || (q.removedByHand.some((x) => x.key === hand.key) && !q.suggestions.some((s) => s.key === hand.key))) && near.length === 0;
  if (!good) return fail('cue-gone, removed by hand, min gap', evidence.D10);
  const rb = await d10Rebuild(w);
  return rb === true ? true : rb;
}
/**
 * D10's rebuild half: a family film made through the recipe route, every sound suggestion accepted, then the film rebuilt through
 * POST …/recipe-runs/:runId/regenerate (another length). The rebuild must not count the sounds as its own edits: none of them (nor the
 * effects track) among its protected clips or the film run's createdIds/slots, every sound still where and as loud as placed, the
 * sounddesign run unchanged, the sounds whose anchor the rebuild replaced listed cue-gone, nothing new offered within minGap of them.
 * The three pictures are synthetic ffmpeg test patterns (testsrc, smptebars, rgbtestsrc; 10 s each, made here).
 */
async function d10Rebuild(w: World): Promise<true | string> {
  const pid = ok(await call(w, w.owner, 'POST', '/projects', { name: 'rebuild', width: W, height: H, frameRate: R25 }), 'project').project.id as string;
  const ids: string[] = [];
  for (const src of ['testsrc', 'smptebars', 'rgbtestsrc']) {
    const file = path.join(w.base, `rebuild-${src}.mp4`);
    if (!fs.existsSync(file)) ff(['-f', 'lavfi', '-i', `${src}=size=${W}x${H}:rate=25:duration=10`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
    ids.push(await upload(w, pid, file));
  }
  await settle(w, pid);
  const made = await call(w, w.owner, 'POST', `/projects/${pid}/recipes/family-film/apply`, { params: { assetIds: ids, targetSeconds: 30, order: 'given', openingText: 'יום כיף' } });
  if (made.status !== 200) return fail('family film apply', made.body);
  const filmRun = made.body.runId as string;
  const p = await planOf(w, w.owner, pid);
  if (!p.plan.suggestions.length) return fail('the family film gives sound suggestions', p.plan);
  const r = await apply(w, w.owner, pid, { expectedRevision: p.revision, keys: p.plan.suggestions.map((s) => s.key) });
  if (r.status !== 200) return fail('accept every suggestion on the film', r.body);
  const placed = r.body.placed as { key: string; clipId: string }[];
  const ours = new Set([...placed.map((x) => x.clipId), r.body.trackId as string]);
  const facts = (d: ProjectDocument) => placed.map((x) => { const f = clips(d).find(({ c }) => c.id === x.clipId); return f ? canonical({ t: f.t.id, start: f.c.start, dur: f.c.duration, gain: (f.c as { gain?: number }).gain ?? null }) : null; });
  const before = doc(w, pid);
  const factsBefore = facts(before), runBefore = canonical(soundDesignRunOf(before));
  const rg = await call(w, w.owner, 'POST', `/projects/${pid}/recipe-runs/${filmRun}/regenerate`, { params: { targetSeconds: 60 } });
  if (rg.status !== 200) return fail('family film rebuild', rg.body);
  const after = doc(w, pid);
  const run = after.recipeRuns[filmRun]!;
  const q = (await planOf(w, w.owner, pid)).plan;
  const byKey = new Map(p.plan.suggestions.map((s) => [s.key, s]));
  const anchorGone = placed.filter((x) => !clips(after).some(({ c }) => c.id === byKey.get(x.key)!.anchorClipId));
  const starts = placed.map((x) => T.toSeconds(clips(after).find(({ c }) => c.id === x.clipId)?.c.start ?? T.ZERO));
  const near = q.suggestions.filter((s) => starts.some((a) => Math.abs(T.toSeconds(s.start) - a) < T.toSeconds(SOUND_DESIGN_LIMITS.minGap)));
  const rows = {
    placed: placed.length, replacedByRebuild: rg.body.replaced, protectedOurs: (rg.body.protected as string[]).filter((id) => ours.has(id)),
    filmCreatedOurs: run.createdIds.filter((id) => ours.has(id)), filmSlotsOurs: (run.slots ?? []).filter((x) => ours.has(x.clipId)).map((x) => x.key),
    soundsUnchanged: canonical(facts(after)) === canonical(factsBefore), soundRunUnchanged: canonical(soundDesignRunOf(after)) === runBefore,
    anchorGone: anchorGone.map((x) => x.key), cueGoneListed: anchorGone.filter((x) => q.kept.some((k) => k.clipId === x.clipId && k.why === 'cue-gone')).map((x) => x.key),
    offeredAfter: q.suggestions.length, near: near.map((s) => s.key),
  };
  (evidence.D10 as Record<string, unknown>).rebuild = rows;
  const good = rows.protectedOurs.length === 0 && rows.filmCreatedOurs.length === 0 && rows.filmSlotsOurs.length === 0 && rows.soundsUnchanged && rows.soundRunUnchanged
    && rows.anchorGone.length > 0 && rows.cueGoneListed.length === rows.anchorGone.length && rows.near.length === 0;
  return good ? true : fail('a family-film rebuild does not count the sounds as its own edits', rows);
}

// ---------- D11 ----------
async function d11(): Promise<true | string> {
  const w = await world(); if (typeof w === 'string') return w;
  await answer(w, ALL_OK);
  const f = await film(w, 'agents');
  const rows: Record<string, unknown> = {};
  // guarded, forced (see D4); the propose rows hold in both modes
  const key = await withMode(w, 'guarded', async () => {
  const got = await mcp(w, w.s.auth.tokens.agent, 'get_sound_suggestions', { projectId: f.pid });
  rows.guardedRead = { leaks: ['"heard"', '"recipe"', 'droppedBad', 'unheard', 'marked'].filter((x) => got.text.includes(x)), contractKeys: 'boothItemId/boothBuilt are contract fields of every reader', guardedNote: got.text.includes('guarded_reader') };
  const p = await planOf(w, w.owner, f.pid);
  const key = p.plan.suggestions[0]!.key;
  const restA = await apply(w, w.agent, f.pid, { expectedRevision: p.revision, keys: [key] });
  const mcpA = await mcp(w, w.s.auth.tokens.agent, 'apply_sound_suggestions', { projectId: f.pid, expectedRevision: p.revision, keys: [key] });
  rows.guardedApply = { rest: [restA.status, restA.body?.error?.code], mcp: mcpA.text.includes(SOUND_DESIGN_API.ownerRequired.code) };
  const grant = ok(await call(w, w.owner, 'POST', '/grants', { name: 'sd-proposer', mode: 'propose' }), 'propose grant') as { token: string };
  const prop = { authorization: `Bearer ${grant.token}`, connection: 'close' };
  const pr = await apply(w, prop, f.pid, { expectedRevision: p.revision, keys: [key] });
  const generic = await call(w, prop, 'POST', `/projects/${f.pid}/transactions`, { ops: [{ op: 'apply_sound_suggestions', args: { assets: [], track: { create: true, name: 'x' }, duck: null, placements: [], steps: [] } }] });
  rows.propose = { apply: [pr.status, pr.body?.error?.code], generic: [generic.status, generic.body?.error?.code] };
  return key;
  });
  const open = await withMode(w, 'open', async () => {
    const before = canonical(doc(w, f.pid)), r0 = rev(w, f.pid);
    const m = await mcp(w, w.s.auth.tokens.agent, 'apply_sound_suggestions', { projectId: f.pid, expectedRevision: r0, keys: [key] });
    const ev = w.s.store.eventsSince(f.pid, r0).map((e) => ({ actor: e.actor, ops: e.ops }));
    const u = await call(w, w.agent, 'POST', `/projects/${f.pid}/undo`, {});
    return { isError: m.isError, text: m.isError ? m.text.slice(0, 300) : undefined, events: ev, undo: u.status, undoneSame: canonical(doc(w, f.pid)) === before };
  });
  rows.open = open;
  evidence.D11 = rows;
  const gr = rows.guardedRead as { leaks: string[]; guardedNote: boolean }, ga = rows.guardedApply as { rest: unknown[]; mcp: boolean }, pp = rows.propose as { apply: unknown[]; generic: unknown[] };
  const good = gr.leaks.length === 0 && gr.guardedNote && ga.rest[0] === 403 && ga.rest[1] === SOUND_DESIGN_API.ownerRequired.code && ga.mcp
    && pp.apply[0] === 403 && pp.apply[1] === SOUND_DESIGN_API.proposeOnly.code && pp.generic[0] === 403 && pp.generic[1] === 'forbidden_op'
    && !open.isError && open.events.length === 1 && open.events[0]!.actor === 'agent:local' && (open.events[0]!.ops ?? []).join() === 'apply_sound_suggestions' && open.undo === 200 && open.undoneSame;
  return good ? true : fail('agents in both modes', rows);
}

export async function closeSoundDesignProofServer(): Promise<void> {
  if (!worldP) return;
  const w = await worldP;
  worldP = null; mixP = null;
  if (typeof w === 'string') return;
  await w.s.close();
  fs.rmSync(w.base, { recursive: true, force: true });
}
/**
 * The fixture of the browser half (sounddesign-proof.ui.ts, D9 and D13): the server, a fresh copy of the film with NO sound answered
 * (the ten booth rows cleared through the booth's own routes), and answerAllTen() writing ten LABELLED synthetic `ok` answers whose
 * `played` is this build's hash (nobody listened). A string when the server half cannot run.
 */
export async function soundDesignUiFixture(): Promise<{ server: RunningServer; projectId: string; answerAllTen(): Promise<void> } | string> {
  const w = await world(); if (typeof w === 'string') return w;
  await answer(w, {});
  const f = await film(w, 'ui');
  return { server: w.s, projectId: f.pid, answerAllTen: () => answer(w, ALL_OK) };
}
const guard = (run: () => Promise<true | string>) => async (): Promise<true | string> => { try { return await run(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 700)}`; } };
/** By check id (the prefix of SOUND_DESIGN_PROOF_CHECKS). */
export const SOUND_DESIGN_PROOF_SERVER: { built: boolean; checks: Record<string, () => Promise<true | string>>; evidence: Record<string, unknown> } = {
  built: SOUND_DESIGN_SERVER_BUILT,
  checks: { D1: guard(d1), D3: guard(d3), D4: guard(d4), D5: guard(d5), D6: guard(d6), D7: guard(d7), D8: guard(d8), D10: guard(d10), D11: guard(d11) },
  evidence,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    let failed = 0, blocked = 0;
    try {
      for (const [id, run] of Object.entries(SOUND_DESIGN_PROOF_SERVER.checks)) {
        const t0 = Date.now();
        const r = await run();
        const tag = r === true ? 'PASS' : r.startsWith('BLOCKED') ? 'BLOCKED' : 'FAIL';
        if (tag === 'FAIL') failed++; if (tag === 'BLOCKED') blocked++;
        console.log(`${tag}  ${id}  (${((Date.now() - t0) / 1000).toFixed(1)} s)${r === true ? '' : `  ${r}`}`);
      }
    } finally { await closeSoundDesignProofServer(); }
    console.log(JSON.stringify(evidence, null, 1).slice(0, 8000));
    process.exit(failed ? 1 : blocked ? 2 : 0);
  })();
}
