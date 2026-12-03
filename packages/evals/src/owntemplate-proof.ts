/**
 * pnpm proof:owntemplate — «שמירת הסרט כתבנית» (wave 8 owntemplate; owntemplate-plan.md §5 with owntemplate-verify.md C1–C12).
 * The server through REST (Node only; no browser), on a server listening on port 0. Exits 0 when every check passes, 1 when one
 * fails, 2 (blocked, never a pass) when the core capture is not built in this tree. Writes docs/evidence/owntemplate-proof.json.
 *
 * FIXTURE (synthetic, made by the proof in a fresh temp dir, deleted at the end, < 5 MB): ffmpeg testsrc2 clips 160x90 at 30 fps
 * (6 s each, so every slot fits at half tempo), PNG stills, a .cube colour table, a sine narration, built-in music of music.calm
 * (80 BPM: half a beat is 11.25 frames, not under flashGapFrames(30) = 11, verifier C5) and music.cinematic (72 BPM), and a drum
 * loop whose beats are replaced by hand with an uneven list (edit_analysis). The ORIGINAL film (30 fps, music.calm placed at 0, its
 * first bar at 0) is built through REST ops: pictures on V1 cut at beats 2, 4, 5½, 6, 8⅔, 10 and 12 (the first picture two beats
 * after the bar start, so the lead is 384 ticks and frame-aligned), a gap, a seventh picture; a ken-burns preset at amount 0.6
 * (camera_move), a redact region, a speed-2 clip, an ink drawing, a still on V2, a narration clip with a transcript, a library
 * song with its credits card, a date-stamp effect with typed digits and a colour table on one shot, a transition with beat sync,
 * an adjustment look, two people, a title with {name:<person>} and a font outside the catalogue, a title with the live field {year}.
 * The library song is a music FILE with a hand-set beat list (edit_analysis), placed after the film's last picture so it is not the
 * rhythm's music: capture lists it music_file; the built-in music.calm under the film is the rhythm and is carried as the template's
 * built-in music style, so «מה לא נשמר» has no row for it (capture's rule, ownTemplate.ts).
 * What capture does with the gap before the seventh picture is its documented rule: the gap is added to the shot before it
 * (gap_closed), so the seventh picture keeps its own place on the beat axis (13 beats from the bar, 2112 ticks after the lead) and
 * the sixth shot is longer by the gap. The checks below measure that.
 * Fixture parts that cannot be made through REST (a library song needs a library on disk) are imported straight into the store
 * with the internal import_asset op: labelled here, synthetic, and only to give add_credits_card something to credit.
 * K18 calls backupDataDir, the function `pnpm backup` runs.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  BUILTIN_TEMPLATES, canonical, createProject, creativeProjection, DEFAULT_TEXT_STYLE, OWN_TEMPLATE_REFUSALS, OWN_TEXT_STYLE_KEYS, partitionProblems, planTemplate,
  type OwnTemplateReport, type ProjectDocument, type TemplateDef,
} from '@pulseframe/core';
import { parityHashes } from '@pulseframe/core/templateParity.fixture.ts';
import { parity2Hashes } from '@pulseframe/core/templateParity2.fixture.ts';
import { startServer, type RunningServer } from '@pulseframe/server';
import { backupDataDir } from '../../../apps/server/src/backup.ts';
import { BEAT_SR } from '../../../apps/server/src/beats.ts';
import { drumLoop } from '../../../apps/server/src/beats.fixtures.ts';
import { settleImports } from './settle-understand.ts';

export const OWNTEMPLATE_PROOF_BUILT = true;
export const OWNTEMPLATE_CHECKS: Readonly<Record<string, string>> = {
  K1: 'capture of the fixture film gives lead 384 (two beats after the bar start) and slot starts [0, 384, 672, 768, 1280, 1536, 2112] ticks relative to the lead (whole, half and third beats with the smallest denominator; the gap before the seventh picture is added to the sixth shot, gap_closed)',
  K2: 'applied in a new project with the same music and other media, the first picture starts EXACTLY at `at` (C3) and every cut is on the original film\'s exact frame (rational equality of clip starts)',
  K3: 'with music.cinematic (72 BPM) every cut start equals nearestFrame(at + (ticks − lead)/192 · 60/72) computed independently in the proof (music shifted by the lead)',
  K4: 'with the uneven hand-set grid every cut equals the independent interpolation between the two measured beats around it',
  K5: 'tempo half and double put cuts at (position − lead)·2 and ÷2 on the same grid (C12); at double tempo a cut that falls within the flash gap of the one before it is merged (cuts_merged) and every remaining cut is on its exact frame',
  K6: 'frames axis (the film without music): cuts reproduce exactly at 30 fps; in a 25 fps project each cut is nearestFrame(frames/30)',
  K7: 'a pair of cuts closer than the flash gap gives cuts_merged on apply; the same pair in a hand-edited film is reported cuts_close at save with the time of the later cut of the pair (C5)',
  K8: 'titles start and end at their own from/to on the new grid, not at slot edges; style fields equal the original\'s (fontFamily outside the catalogue became the default: font_family); the live token {year} is kept in the definition (with a placeholder fallback, used with the notice field_no_date when the pictures under it have no capture date); person tokens and words are placeholders',
  K9: 'with «להשאיר את הטקסט» the words equal the original for the owner; the agent and observer tokens and a grant of another project read the placeholders in GET /api/v1/templates, catalog() and the plan (C2h); without it, none of the words is in the stored file',
  K10: 'the bytes of own-templates.json hold no asset id, asset name or stem, project name, people name, title / caption / transcript word or date shape',
  K11: 'an asset named color.mp4 does not refuse a template that carries a color.* effect (C2f: the deny check runs on free-text leaves only); a definition with an injected file name in an effect string param is refused 500 privacy_scan_failed naming the path only (the value absent from the answer)',
  K12: 'the report lists exactly: gap_closed, camera_move, redact, speed, drawn, other_pictures, own_sound, music_file, effect_text_param, lut, credits_card, person_field, font_family (with times); the built-in music under the film has no row (its style is carried); the template holds none of them (the date-stamp effect is kept without its typed text); every clip of the main sequence is in exactly one list (partitionProblems)',
  K13: 'preview and save carry expectedRevision; a commit between them makes save answer 409 stale_revision; the «מה נשמר» counts equal the saved definition\'s',
  K14: 'apply is one transaction; one undo returns the document byte-identical; replaying the log after deleting the own template gives the same document',
  K15: 'regenerate (shuffle) of an own run works; after DELETE it answers 404 «התבנית הזו לא שמורה במחשב הזה…» (C10), also through music fit',
  K16: 'saving with the agent or observer token → 403 owner_required; the gallery lists the own template to an observer with name and schematic only',
  K17: 'the same film twice → 409 already_saved; the 51st → 409 too_many_templates; a film whose ops exceed 2000 → 409 too_many_operations at save (C8)',
  K18: 'pnpm backup of the data directory holds own-templates.json byte for byte, and a restore lists the template (C1)',
  K19: 'built-in templates: templateParity.golden.json (36) and templateParity2.golden.json (96) unchanged',
  K20: 'the agent path in both server modes: guarded, the agent token cannot save (403 owner_required) but lists the template (role words), plans and applies it through REST and MCP (list_catalog, plan_template, apply_template); open (ADR-0036, gate A17), the agent saves a film as a template, lists it with its words, plans and applies it through REST and MCP; in both the observer and a propose grant are refused (403) and the observer reads role words',
};

if (!OWNTEMPLATE_PROOF_BUILT) {
  console.error(`owntemplate-proof: not built yet; ${Object.keys(OWNTEMPLATE_CHECKS).length} checks pending (${Object.keys(OWNTEMPLATE_CHECKS).join(', ')}); nothing was saved or applied`);
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '../../..');
const evidenceFile = path.join(root, 'docs/evidence/owntemplate-proof.json');
const results: { id: string; ok: boolean; detail: unknown }[] = [];
const check = (id: string, ok: boolean, detail?: unknown) => { results.push({ id, ok, detail }); console.log(`${ok ? '  ok  ' : ' FAIL '} ${id} ${OWNTEMPLATE_CHECKS[id] ?? ''}${ok ? '' : `\n       ${JSON.stringify(detail).slice(0, 1500)}`}`); };
class Blocked extends Error {}

const R = { num: 30, den: 1 };
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
const nf = (t: T.RationalTime, rate = R) => T.nearestFrameIndex(t, rate);
const fr = (n: number, rate = R) => T.frameTime(n, rate);
/** The time of `n/d` beats at `bpm` (exact). */
const beats = (n: number, d: number, bpm: number) => T.rt(n * 60, d * bpm);
/** The original film's slot boundaries in beats from the music's first bar (n/d), and the seventh picture after the gap. */
const B: [number, number][] = [[2, 1], [4, 1], [11, 2], [6, 1], [26, 3], [10, 1], [12, 1]];
const SEVENTH: [[number, number], [number, number]] = [[13, 1], [14, 1]];
/** K1: the slot starts relative to the lead, in ticks (192 a beat). */
const K1_TICKS = [0, 384, 672, 768, 1280, 1536];
/** Every slot start relative to the lead after capture (the gap is added to the sixth shot, so the seventh keeps its own place), and the end. */
const REL_TICKS = [0, 384, 672, 768, 1280, 1536, 2112];
const REL_END = 2304;
const WORDS = { title1: 'at the lake', title2: 'Picnic', transcript: 'shoreline', credit: 'Example Band', people: ['Noa Example', 'Avi Example'] };

type Who = Record<string, string>;
type Doc = ProjectDocument;

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-owntemplate-proof-'));
  const art = path.join(tmp, 'media');
  fs.mkdirSync(art);
  const servers: RunningServer[] = [];
  try {
    // ------------------------------------------------------------ fixtures
    const videos = Array.from({ length: 12 }, (_, i) => { const f = path.join(art, `clip-${String(i + 1).padStart(2, '0')}.mp4`); ff(['-f', 'lavfi', '-i', `testsrc2=s=160x90:r=30:d=6`, '-vf', `hue=h=${i * 30}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]); return f; });
    const stills = Array.from({ length: 6 }, (_, i) => { const f = path.join(art, `still-${i + 1}.png`); ff(['-f', 'lavfi', '-i', `color=c=0x${(0x203040 + i * 0x101010).toString(16)}:s=160x90`, '-frames:v', '1', f]); return f; });
    const colorMp4 = path.join(art, 'color.mp4');
    fs.copyFileSync(videos[11]!, colorMp4);
    const narration = path.join(art, 'narration.wav');
    ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=4', '-ar', '48000', '-ac', '1', narration]);
    const cube = path.join(art, 'grade-table.cube');
    fs.writeFileSync(cube, `LUT_3D_SIZE 2\n${['0 0 0', '1 0 0', '0 1 0', '1 1 0', '0 0 1', '1 0 1', '0 1 1', '1 1 1'].join('\n')}\n`);
    const loop = drumLoop(() => 120, 40, 0.5, 5, 4);
    const raw = path.join(art, 'loop.f32');
    fs.writeFileSync(raw, Buffer.from(loop.x.buffer, loop.x.byteOffset, loop.x.byteLength));
    const drums = path.join(art, 'uneven.wav');
    ff(['-f', 'f32le', '-ar', String(BEAT_SR), '-ac', '1', '-i', raw, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', drums]);
    fs.rmSync(raw);

    const dataDir = path.join(tmp, 'data');
    const s = await startServer({ port: 0, dataDir, backupDir: null });
    servers.push(s);
    const sessionOf = async (srv: RunningServer): Promise<Who> => {
      const origin = srv.url;
      const cookie = (await fetch(`${origin}/api/v1/session`, { headers: { origin, connection: 'close', 'x-pf-owner-key': srv.auth.tokens.owner } })).headers.get('set-cookie')!.split(';')[0]!;
      return { origin, cookie, connection: 'close' };
    };
    const OWNER = await sessionOf(s);
    const AGENT: Who = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
    const OBSERVER: Who = { authorization: `Bearer ${s.auth.tokens.observer}`, connection: 'close' };
    const callOn = (srv: RunningServer) => async (who: Who, method: string, p: string, body?: unknown) => {
      const r = await fetch(`${srv.url}/api/v1${p}`, { method, headers: { ...who, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null } as { status: number; body: any };
    };
    const call = callOn(s);
    const must = async (who: Who, method: string, p: string, body?: unknown) => { const r = await call(who, method, p, body); if (r.status >= 300) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.body).slice(0, 600)}`); return r.body; };
    const tx = async (pid: string, ops: unknown[]) => (await must(OWNER, 'POST', `/projects/${pid}/transactions`, { ops })).results as { output?: Record<string, any> }[];
    const upload = async (pid: string, file: string, name = path.basename(file)) => {
      const r = await fetch(`${s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { ...OWNER, 'x-filename': name }, body: fs.readFileSync(file) }); await settleImports({ origin: s.url, headers: OWNER }, pid);
      const b = (await r.json()) as any;
      if (!b.assetId) throw new Error(`upload of ${name} failed: ${JSON.stringify(b).slice(0, 300)}`);
      return b.assetId as string;
    };
    const getDoc = async (pid: string, revision?: number) => (await must(OWNER, 'GET', `/projects/${pid}${revision === undefined ? '' : `?revision=${revision}`}`)) as { project: Doc; revision: number };
    const project = async (name: string, rate = R) => (await must(OWNER, 'POST', '/projects', { name, width: 320, height: 180, frameRate: rate })).project.id as string;
    const tracksOf = (doc: Doc) => doc.sequences[doc.mainSequenceId]!.tracks;
    const trackId = async (pid: string, kind: 'video' | 'text' | 'audio') => {
      const t = tracksOf((await getDoc(pid)).project).find((x) => x.kind === kind);
      return t ? t.id : (await tx(pid, [{ op: 'add_track', args: { kind } }]))[0]!.output!.trackId as string;
    };
    const builtinMusic = async (pid: string, styleId: string, bars: number) => (await must(OWNER, 'POST', `/projects/${pid}/music`, { styleId, bars, seed: 1, start: T.ZERO })).assetId as string;
    const ownFile = () => path.join(dataDir, 'own-templates.json');
    const storedDefs = () => (fs.existsSync(ownFile()) ? (JSON.parse(fs.readFileSync(ownFile(), 'utf8')).templates as { def: TemplateDef }[]).map((t) => t.def) : []);
    const save = (pid: string, b: Record<string, unknown>, who: Who = OWNER) => call(who, 'POST', `/projects/${pid}/own-templates`, { lang: 'en', keepWords: false, genre: 'montage', ...b });
    const preview = (pid: string, b: Record<string, unknown>) => call(OWNER, 'POST', `/projects/${pid}/own-templates/preview`, { lang: 'en', keepWords: false, ...b });
    /** The picture slots of a run, in slot order, with their clips. */
    const runPictures = (doc: Doc, runId: string) => {
      const clips = tracksOf(doc).flatMap((t) => t.clips);
      const num = (k: string) => Number(k.replace(/\D+/g, ''));
      return (doc.recipeRuns[runId]!.slots ?? []).filter((x) => x.kind === 'picture').sort((a, b) => num(a.key) - num(b.key)).map((x) => ({ key: x.key, clip: clips.find((c) => c.id === x.clipId)! }));
    };
    const runTitles = (doc: Doc, runId: string) => {
      const made = new Set(doc.recipeRuns[runId]!.createdIds);
      return tracksOf(doc).flatMap((t) => t.clips).filter((c) => made.has(c.id) && c.type === 'text').sort((a, b) => T.cmp(a.start, b.start));
    };

    // ------------------------------------------------------------ the original film (music.calm at 0, its first bar at 0)
    const orig = await project('Lake weekend');
    const vids: string[] = [];
    for (const v of videos.slice(0, 7)) vids.push(await upload(orig, v));
    const pipStill = await upload(orig, stills[0]!);
    const narr = await upload(orig, narration);
    const lut = await upload(orig, cube);
    await builtinMusic(orig, 'music.calm', 8);
    const v1 = await trackId(orig, 'video');
    const p1 = (await tx(orig, [{ op: 'add_person', args: { name: WORDS.people[0] } }]))[0]!.output!.personId as string;
    await tx(orig, [{ op: 'add_person', args: { name: WORDS.people[1] } }]);
    const fb = (b: [number, number], bpm = 80) => nf(beats(b[0], b[1], bpm));
    const slot: string[] = [];
    for (let i = 0; i < 6; i++) {
      const start = fb(B[i]!), len = fb(B[i + 1]!) - start;
      // the fourth shot plays at speed 2: placed twice as long, so its length halves onto its slot (whole frames)
      const speed = i === 3;
      const id = (await tx(orig, [{ op: 'add_clip', args: { assetId: vids[i], trackId: v1, start: fr(start), duration: fr(speed ? len * 2 : len), withLinkedAudio: false } }]))[0]!.output!.clipId as string;
      if (speed) await tx(orig, [{ op: 'set_clip_speed', args: { clipId: id, speed: 2 } }]);
      slot.push(id);
    }
    const s7 = fb(SEVENTH[0]);
    slot.push((await tx(orig, [{ op: 'add_clip', args: { assetId: vids[6], trackId: v1, start: fr(s7), duration: fr(fb(SEVENTH[1]) - s7), withLinkedAudio: false } }]))[0]!.output!.clipId as string);
    await tx(orig, [
      { op: 'apply_motion_preset', args: { clipId: slot[1], presetId: 'motion.move.ken-burns-in', amount: 0.6 } },
      { op: 'set_redact_region', args: { clipId: slot[2], region: { shape: 'ellipse', x: 0, y: 0 } } },
      { op: 'add_effect', args: { clipId: slot[4], type: 'stylize.date-stamp', params: { text: '14.07.19' } } },
      { op: 'apply_lut', args: { clipId: slot[4], assetId: lut } },
      { op: 'set_transition', args: { clipId: slot[5], type: 'dissolve', frames: 8 } },
      { op: 'set_transition_options', args: { clipId: slot[5], sync: 'beat' } },
      { op: 'add_adjustment', args: { span: { start: fr(fb(B[0]!)), duration: fr(fb(B[3]!) - fb(B[0]!)) }, effects: [{ type: 'color.adjust', params: { saturation: 1.2 } }] } },
    ]);
    const v2 = (await tx(orig, [{ op: 'add_track', args: { kind: 'video' } }]))[0]!.output!.trackId as string;
    await tx(orig, [{ op: 'add_clip', args: { assetId: pipStill, trackId: v2, start: fr(fb(B[1]!)), duration: fr(30) } }]);
    const tt = await trackId(orig, 'text');
    const title1 = { start: fb([3, 1]), end: fb([7, 1]) }, title2 = { start: fb([9, 1]), end: fb([11, 1]) };
    const t1 = (await tx(orig, [{ op: 'add_text', args: { trackId: tt, text: `{name:${p1}} ${WORDS.title1}`, start: fr(title1.start), duration: fr(title1.end - title1.start), fields: true, style: { fontFamily: 'Not In The Catalogue', color: '#FFCC00' } } }]))[0]!.output!.clipId as string;
    const t2 = (await tx(orig, [{ op: 'add_text', args: { trackId: tt, text: `${WORDS.title2} {year}`, start: fr(title2.start), duration: fr(title2.end - title2.start), fields: true } }]))[0]!.output!.clipId as string;
    await tx(orig, [{ op: 'add_ink', args: { start: fr(fb(B[0]!)), duration: fr(30), strokes: [{ brush: 'marker', color: '#FF3300', width: 60, at: 0, x: [0, 800, 1600], y: [0, 200, 0], t: [0, 120, 240] }] } }]);
    await tx(orig, [{ op: 'add_clip', args: { assetId: narr, start: fr(fb(B[0]!)), duration: fr(90) } }]);
    await tx(orig, [{ op: 'set_transcript', args: { assetId: narr, language: 'en', segments: [{ start: T.ZERO, duration: T.rt(2, 1), text: `we walked the ${WORDS.transcript} together` }] } }]);
    // LABELLED FIXTURE STEP: a library song (a library needs files on disk), imported straight into the store so that
    // add_credits_card has a credit to put on screen; synthetic record, no real person or file
    const libSong = { kind: 'audio', name: 'lib-song.wav', contentHash: `sha256:${'7'.repeat(64)}`, byteSize: 1000, container: 'wav', mimeType: 'audio/wav', duration: T.rt(20, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' },
      provenance: { origin: 'upload', importedAt: '2026-11-26T00:00:00Z', importedBy: 'user:local', library: { itemId: 'proof-src/song.wav', sourceId: 'proof-src', kind: 'music', title: 'Song', sourceSha256: 'a'.repeat(64), ledger: { item: 'proof-src' }, licence: { id: 'CC-BY-4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }, credit: { text: `Song by ${WORDS.credit}, CC BY 4.0`, placement: 'on_screen' }, flags: {} } } };
    const lib = s.store.commit({ projectId: orig, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: libSong } }] as never }).results[0]!.output!.assetId as string;
    // a music file: a hand-set beat list (every 0.75 s), placed after the last picture so it is not the film's rhythm (music_file)
    await tx(orig, [{ op: 'edit_analysis', args: { assetId: lib, kind: 'beats', replace: Array.from({ length: 20 }, (_, k) => T.rt(750 * k, 1000)), bpm: 80 } }]);
    const libAt = fb(SEVENTH[1]) + 15;
    await tx(orig, [{ op: 'add_clip', args: { assetId: lib, start: fr(libAt), duration: fr(60) } }]);
    await tx(orig, [{ op: 'add_credits_card', args: { lang: 'en', seconds: 3 } }]);
    const origDoc = (await getDoc(orig)).project;
    const origStarts = slot.map((id) => nf(tracksOf(origDoc).flatMap((t) => t.clips).find((c) => c.id === id)!.start));

    // ------------------------------------------------------------ K16 (refusals), K13 (stale revision), save A
    const r0 = (await getDoc(orig)).revision;
    const asAgent = await save(orig, { name: 'My rhythm', expectedRevision: r0 }, AGENT);
    const asObserver = await save(orig, { name: 'My rhythm', expectedRevision: r0 }, OBSERVER);
    const forbidden = [asAgent, asObserver].every((x) => x.status === 403 && x.body.error.code === 'owner_required');
    const pre = await preview(orig, { expectedRevision: r0, name: 'My rhythm' });
    if (pre.status === 501 && pre.body.error.code === 'own_template_not_built') throw new Blocked(`the core capture is not built in this tree (${pre.body.error.message})`);
    if (pre.status !== 200) throw new Error(`preview failed: ${JSON.stringify(pre.body).slice(0, 600)}`);
    const moved = (await tx(orig, [{ op: 'update_text', args: { clipId: t2, style: { color: '#FFFFFE' } } }]));
    void moved;
    const stale = await save(orig, { name: 'My rhythm', expectedRevision: r0 });
    await must(OWNER, 'POST', `/projects/${orig}/undo`, {});
    const r1 = (await getDoc(orig)).revision;
    const saveA = await save(orig, { name: 'My rhythm', expectedRevision: r1 });
    if (saveA.status !== 200) throw new Error(`save A failed: ${JSON.stringify(saveA.body).slice(0, 800)}`);
    const idA = saveA.body.templateId as string;
    const defA = storedDefs().find((d) => d.id === idA)!;
    const report = saveA.body.report as OwnTemplateReport;
    const countOf = (kind: string) => report.kept.find((k) => k.kind === kind)?.count ?? 0;
    const fromDef = { shots: defA.slots.length, titles: defA.texts.length, looks: defA.adjust.length, transitions: defA.slots.filter((x) => !!x.transitionIn).length, shot_effects: defA.slots.reduce((n, x) => n + (x.effects?.length ?? 0), 0) };
    check('K13', stale.status === 409 && stale.body.error.code === 'stale_revision' && stale.body.error.message === OWN_TEMPLATE_REFUSALS.staleRevision.message(r0, r0 + 1)
      && Object.entries(fromDef).every(([k, n]) => countOf(k) === n), { stale: stale.status, code: stale.body?.error?.code, counts: Object.fromEntries(Object.keys(fromDef).map((k) => [k, countOf(k)])), fromDef });

    // K1: the spans of the stored definition
    const spans = defA.slots.map((x) => ('ticks' in x.span ? x.span.ticks : NaN));
    const starts = spans.reduce<number[]>((a, n, i) => [...a, i === 0 ? 0 : a[i - 1]! + spans[i - 1]!], []);
    check('K1', defA.own?.axis === 'beats' && defA.own.lead === 384 && JSON.stringify(starts.slice(0, 6)) === JSON.stringify(K1_TICKS) && JSON.stringify(starts) === JSON.stringify(REL_TICKS) && starts[6]! + spans[6]! === REL_END && report.notKept.some((x) => x.code === 'gap_closed'),
      { axis: defA.own?.axis, lead: defA.own?.lead, spans, starts });

    // K10: the file's bytes (only template A is stored now, saved without its words)
    const bytes = fs.readFileSync(ownFile(), 'utf8');
    const assetNames = Object.values(origDoc.assets).flatMap((a) => [a.name, a.name.replace(/\.[^.]+$/, '')]).filter((x) => x.length >= 3);
    const forbiddenStrings = [...Object.keys(origDoc.assets), ...assetNames, origDoc.name, ...WORDS.people, ...WORDS.people.map((n) => n.split(' ')[0]!), 'lake', WORDS.title2, WORDS.transcript, WORDS.credit, p1];
    const found = forbiddenStrings.filter((x) => bytes.toLowerCase().includes(x.toLowerCase()));
    const dates = bytes.match(/\d{4}-\d{2}-\d{2}|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g) ?? [];
    check('K10', found.length === 0 && dates.length === 0, { found, dates, bytes: bytes.length });

    // K12: the report
    const EXPECTED = ['gap_closed', 'camera_move', 'redact', 'speed', 'drawn', 'other_pictures', 'own_sound', 'music_file', 'effect_text_param', 'lut', 'credits_card', 'person_field', 'font_family'].sort();
    const codes = report.notKept.map((x) => x.code).sort();
    const defJson = JSON.stringify(defA);
    const held = ['color.lut', '14.07.19', 'motion.move', '{name:', 'redact', lut, lib].filter((x) => defJson.includes(x));
    const problems = partitionProblems((await getDoc(orig)).project, report);
    const rowOf = (code: string) => report.notKept.find((x) => x.code === code);
    const builtinClip = tracksOf(origDoc).flatMap((t) => t.clips).find((c) => c.type === 'media' && origDoc.assets[c.assetId]?.provenance.procedural?.id === 'music.calm');
    const builtinVerdict = report.clips.find((v) => v.clipId === builtinClip?.id);
    check('K12', JSON.stringify(codes) === JSON.stringify(EXPECTED) && report.notKept.every((x) => x.count > 0 && x.atFrames.length > 0) && held.length === 0 && problems.length === 0
      && JSON.stringify(rowOf('music_file')?.atFrames) === JSON.stringify([libAt]) && JSON.stringify(rowOf('own_sound')?.atFrames) === JSON.stringify([fb(B[0]!)])
      && defA.music.builtin === 'music.calm' && !!builtinVerdict && countOf('music_style') === 1,
      { codes, expected: EXPECTED, rows: report.notKept, held, problems, builtin: defA.music.builtin, builtinVerdict, musicStyle: countOf('music_style') });

    // ------------------------------------------------------------ K11: color.mp4 and an injected file name
    const colorFilm = await project('Colour film');
    const cAsset = await upload(colorFilm, colorMp4, 'color.mp4');
    const cv = await trackId(colorFilm, 'video');
    await tx(colorFilm, [{ op: 'add_clip', args: { assetId: cAsset, trackId: cv, start: T.ZERO, duration: fr(40), withLinkedAudio: false } }, { op: 'add_adjustment', args: { span: 'edit', effects: [{ type: 'color.adjust', params: { contrast: 1.1 } }] } }]);
    const cSave = await save(colorFilm, { name: 'Colour', expectedRevision: (await getDoc(colorFilm)).revision });
    const injectedId = 'tpl.own-0000000000aa';
    const injected = { ...structuredClone(defA), id: injectedId, slots: defA.slots.map((x, i) => (i === 0 ? { ...x, effects: [{ type: 'color.adjust', params: { saturation: 1.1, note: 'lake-trip.mp4' } }] } : x)) };
    const fileNow = JSON.parse(fs.readFileSync(ownFile(), 'utf8'));
    fs.writeFileSync(ownFile(), JSON.stringify({ ...fileNow, templates: [...fileNow.templates, { def: injected }] }));
    const injPlan = await call(OWNER, 'POST', `/projects/${orig}/templates/${injectedId}/plan`, { params: { media: vids } });
    const injListed = ((await must(OWNER, 'GET', '/templates')).templates as any[]).find((x) => x.id === injectedId);
    check('K11', cSave.status === 200 && injPlan.status === 500 && injPlan.body.error.code === 'privacy_scan_failed' && (injPlan.body.error.details.paths as string[]).some((x) => x.includes('slots')) && !JSON.stringify(injPlan.body).includes('lake-trip') && injListed?.available === false && !JSON.stringify(injListed).includes('lake-trip'),
      { colourSave: cSave.status, colourCode: cSave.body?.error?.code, plan: injPlan.status, code: injPlan.body?.error?.code, paths: injPlan.body?.error?.details?.paths, listed: injListed?.available });
    await must(OWNER, 'DELETE', `/own-templates/${injectedId}`);
    const idColour = cSave.body?.templateId as string | undefined;

    // ------------------------------------------------------------ K2, K8, K14 (same music)
    const seedTarget = async (name: string, rate = R, count = 7) => { const pid = await project(name, rate); const m: string[] = []; for (const v of videos.slice(5, 5 + count)) m.push(await upload(pid, v)); return { pid, media: m }; };
    const plan = (pid: string, id: string, params: Record<string, unknown>, who: Who = OWNER) => call(who, 'POST', `/projects/${pid}/templates/${id}/plan`, { params });
    const apply = (pid: string, id: string, params: Record<string, unknown>, who: Who = OWNER) => call(who, 'POST', `/projects/${pid}/templates/${id}/apply`, { params });
    const same = await seedTarget('Same music');
    const sameMusic = await builtinMusic(same.pid, 'music.calm', 8);
    const pSame = { media: same.media, musicAssetId: sameMusic, lang: 'en' };
    const planSame = await plan(same.pid, idA, pSame);
    const at = planSame.body.params?.at as T.RationalTime;
    const atF = nf(at);
    const before = await getDoc(same.pid);
    const appliedSame = await apply(same.pid, idA, pSame);
    const afterSame = await getDoc(same.pid);
    const runSame = appliedSame.body.runId as string;
    const pics = runPictures(afterSame.project, runSame);
    const sameStarts = pics.map((x) => nf(x.clip.start) - atF);
    // every picture, the seventh included, at its own frame of the original film (the gap before it went to the sixth shot)
    const origRel = origStarts.map((f) => f - origStarts[0]!);
    check('K2', appliedSame.status === 200 && T.eq(pics[0]!.clip.start, at) && JSON.stringify(sameStarts) === JSON.stringify(origRel) && pics.every((x, i) => T.eq(x.clip.start, T.add(at, fr(origRel[i]!)))),
      { status: appliedSame.status, at, first: pics[0]?.clip.start, applied: sameStarts, original: origRel });
    // K8: the titles of the run on the new grid; style; tokens
    const titles = runTitles(afterSame.project, runSame);
    const o1 = tracksOf(origDoc).flatMap((t) => t.clips).find((c) => c.id === t1)!, o2 = tracksOf(origDoc).flatMap((t) => t.clips).find((c) => c.id === t2)!;
    const wantT = [[title1.start - origStarts[0]!, title1.end - origStarts[0]!], [title2.start - origStarts[0]!, title2.end - origStarts[0]!]];
    const gotT = titles.map((c) => [nf(c.start) - atF, nf(T.add(c.start, c.duration)) - atF]);
    const styleOf = (c: typeof o1) => (c.type === 'text' ? Object.fromEntries(OWN_TEXT_STYLE_KEYS.map((k) => [k, (c.style as Record<string, unknown>)[k] ?? null])) : {});
    const want1 = { ...styleOf(o1), fontFamily: DEFAULT_TEXT_STYLE.fontFamily };
    const text = (c: (typeof titles)[number] | undefined) => (c?.type === 'text' ? c.text : '');
    const liveTitle = defA.texts[1];
    const notices = ((appliedSame.body.notices ?? []) as { code: string }[]).map((x) => x.code);
    const yearKept = liveTitle?.default.en === '{year}' && !!liveTitle.fallback && (text(titles[1]).includes('{year}') || (text(titles[1]) === liveTitle.fallback.en && notices.includes('field_no_date')));
    check('K8', titles.length === 2 && JSON.stringify(gotT) === JSON.stringify(wantT) && canonical(styleOf(titles[0]!)) === canonical(want1) && canonical(styleOf(titles[1]!)) === canonical(styleOf(o2))
      && yearKept && !text(titles[1]).includes(WORDS.title2) && !text(titles[0]).includes('{name:') && !text(titles[0]).includes(WORDS.title1) && report.notKept.some((x) => x.code === 'font_family'),
      { titles: gotT, want: wantT, texts: titles.map(text), stored: liveTitle && { default: liveTitle.default, fallback: liveTitle.fallback }, notices, style: styleOf(titles[0]!), want1 });
    // K14: one transaction, one undo back to the same creative document
    const undone = await must(OWNER, 'POST', `/projects/${same.pid}/undo`, {});
    const afterUndo = await getDoc(same.pid);
    const k14a = { applyRevisions: afterSame.revision - before.revision, undoRevision: undone.revision, equal: creativeProjection(afterUndo.project) === creativeProjection(before.project) };

    // ------------------------------------------------------------ K3, K5 (music.cinematic, 72 BPM)
    const cine = await seedTarget('Other tempo');
    const cineMusic = await builtinMusic(cine.pid, 'music.cinematic', 12);
    const pCine = { media: cine.media, musicAssetId: cineMusic, lang: 'en' };
    const appliedCine = await apply(cine.pid, idA, pCine);
    const docCine = (await getDoc(cine.pid)).project;
    const runCine = appliedCine.body.runId as string;
    const cinePics = runPictures(docCine, runCine);
    const atC = cinePics[0]?.clip.start ?? T.ZERO;
    const wantCine = REL_TICKS.map((tk) => nf(T.add(atC, beats(tk, 192, 72))));
    check('K3', appliedCine.status === 200 && JSON.stringify(cinePics.map((x) => nf(x.clip.start))) === JSON.stringify(wantCine), { status: appliedCine.status, got: cinePics.map((x) => nf(x.clip.start)), want: wantCine });
    const k5: Record<string, unknown> = {};
    let k5ok = true;
    for (const [tempo, num, den] of [['half', 2, 1], ['double', 1, 2]] as const) {
      const pl = await plan(cine.pid, idA, { ...pCine, tempo });
      const at5 = (pl.body.params?.at ?? T.ZERO) as T.RationalTime;
      const got = (pl.body.predicted?.slots ?? []).map((x: { startFrame: number }) => x.startFrame);
      const want = REL_TICKS.map((tk) => nf(T.add(at5, beats(tk * num, 192 * den, 72))));
      const warned = (pl.body.warnings ?? []).map((w: { code: string }) => w.code) as string[];
      // a cut missing from the plan must be one within the flash gap (11 frames at 30 fps) of the cut before it, and be reported
      const missing = want.filter((f) => !got.includes(f));
      const merges = missing.every((f) => { const prev = want.filter((x) => x < f && got.includes(x)).pop(); return prev !== undefined && f - prev < 11; });
      k5[tempo] = { status: pl.status, got, want, missing, warnings: warned };
      k5ok &&= pl.status === 200 && got.every((f: number) => want.includes(f)) && merges && (missing.length === 0 || warned.includes('cuts_merged')) && (tempo === 'half' ? missing.length === 0 : true);
    }
    check('K5', k5ok, k5);

    // ------------------------------------------------------------ K4 (an uneven measured grid)
    const unev = await seedTarget('Uneven beats');
    const drumAsset = await upload(unev.pid, drums);
    const an = await call(OWNER, 'POST', `/projects/${unev.pid}/assets/${drumAsset}/analyze`, { kind: 'beats' });
    const steps = [700, 800, 750, 650];
    const gms: number[] = [500];
    while (gms.length < 36) gms.push(gms[gms.length - 1]! + steps[(gms.length - 1) % 4]!);
    const grid = gms.map((ms) => T.rt(ms, 1000));
    await tx(unev.pid, [{ op: 'edit_analysis', args: { assetId: drumAsset, kind: 'beats', replace: grid, bpm: null, downbeats: grid.filter((_, i) => i % 4 === 0) } }]);
    const appliedUnev = await apply(unev.pid, idA, { media: unev.media, musicAssetId: drumAsset, lang: 'en' });
    const docUnev = (await getDoc(unev.pid)).project;
    const unevPics = appliedUnev.status === 200 ? runPictures(docUnev, appliedUnev.body.runId) : [];
    const atU = unevPics[0]?.clip.start ?? T.ZERO;
    /** The time of grid position n/d beats from grid beat 0: a fraction of the way between the two measured beats around it. */
    const interp = (n: number, d: number) => { const k = Math.floor(n / d); return T.rt(gms[k]! * d + (gms[k + 1]! - gms[k]!) * (n - k * d), 1000 * d); };
    const leadT = interp(384, 192);
    const wantUnev = REL_TICKS.map((tk) => nf(T.add(atU, T.sub(interp(384 + tk, 192), leadT))));
    check('K4', an.status === 200 && appliedUnev.status === 200 && JSON.stringify(unevPics.map((x) => nf(x.clip.start))) === JSON.stringify(wantUnev), { analyze: an.status, status: appliedUnev.status, error: appliedUnev.body?.error, got: unevPics.map((x) => nf(x.clip.start)), want: wantUnev });

    // ------------------------------------------------------------ K6 (frames axis), K7 (cuts closer than the gap)
    const framesFilm = async (name: string, lens: number[]) => {
      const pid = await project(name);
      const tv = await trackId(pid, 'video');
      let at0 = 0;
      for (const [i, n] of lens.entries()) { const a = await upload(pid, videos[i]!); await tx(pid, [{ op: 'add_clip', args: { assetId: a, trackId: tv, start: fr(at0), duration: fr(n), withLinkedAudio: false } }]); at0 += n; }
      return pid;
    };
    const LENS = [40, 25, 33, 50];
    const noMusic = await framesFilm('No music', LENS);
    const saveF = await save(noMusic, { name: 'Own lengths', expectedRevision: (await getDoc(noMusic)).revision });
    const idF = saveF.body?.templateId as string;
    const cum = LENS.reduce<number[]>((a, n, i) => [...a, i === 0 ? 0 : a[i - 1]! + LENS[i - 1]!], []);
    const k6: Record<string, unknown> = { save: saveF.status, axis: saveF.body?.report?.axis };
    let k6ok = saveF.status === 200 && saveF.body.report.axis === 'frames';
    for (const rate of [R, { num: 25, den: 1 }]) {
      const t = await seedTarget(`Frames at ${rate.num}`, rate, 4);
      const ap = await apply(t.pid, idF, { media: t.media, lang: 'en' });
      const d = (await getDoc(t.pid)).project;
      const ps = ap.status === 200 ? runPictures(d, ap.body.runId) : [];
      const a0 = ps[0]?.clip.start ?? T.ZERO;
      const got = ps.map((x) => nf(x.clip.start, rate) - nf(a0, rate));
      const want = cum.map((f) => nf(T.rt(f, 30), rate));
      k6[`${rate.num}fps`] = { status: ap.status, got, want };
      k6ok &&= ap.status === 200 && JSON.stringify(got) === JSON.stringify(want);
    }
    check('K6', k6ok, k6);
    const close = await framesFilm('Close cuts', [30, 6, 30]);
    const saveC = await save(close, { name: 'Close cuts', expectedRevision: (await getDoc(close)).revision });
    const idC = saveC.body?.templateId as string;
    const tc = await seedTarget('Close target', R, 3);
    const apC = await apply(tc.pid, idC, { media: tc.media, lang: 'en' });
    const cc = saveC.body?.report?.cutsClose as OwnTemplateReport['cutsClose'];
    check('K7', saveC.status === 200 && !!cc && JSON.stringify(cc.atFrames) === JSON.stringify([36]) && cc.gapFrames === 11 && apC.status === 200 && (apC.body.warnings as { code: string }[]).some((w) => w.code === 'cuts_merged'),
      { save: saveC.status, cutsClose: cc, apply: apC.status, warnings: apC.body?.warnings?.map((w: { code: string }) => w.code) });

    // ------------------------------------------------------------ K9 (kept words), K16 (the observer's gallery)
    const rB = (await getDoc(orig)).revision;
    const saveB = await save(orig, { name: 'My rhythm with words', keepWords: true, expectedRevision: rB });
    const idB = saveB.body?.templateId as string;
    const elsewhere = await project('Another project');
    const otherGrant = s.governance.createGrant({ name: 'other project', mode: 'edit', projectIds: [elsewhere] }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }).token;
    const OTHER: Who = { authorization: `Bearer ${otherGrant}`, connection: 'close' };
    const ownerEntry = ((await must(OWNER, 'GET', '/templates')).templates as any[]).find((x) => x.id === idB);
    const ownerWords = (ownerEntry?.texts ?? []).map((x: { default: { en: string } }) => x.default.en) as string[];
    const leaks: Record<string, string[]> = {};
    const hasWords = (v: unknown) => { const j = JSON.stringify(v); return [WORDS.title1, WORDS.title2].filter((w) => j.includes(w)); };
    for (const [name, who] of [['agent', AGENT], ['observer', OBSERVER], ['grant of another project', OTHER]] as const) {
      leaks[`${name}: templates`] = hasWords((await call(who, 'GET', '/templates')).body);
      leaks[`${name}: catalog`] = hasWords((await call(who, 'GET', '/catalog')).body);
    }
    const agentTarget = await seedTarget('Agent target');
    const agentMusic = await builtinMusic(agentTarget.pid, 'music.calm', 8);
    const pAgent = { media: agentTarget.media, musicAssetId: agentMusic, lang: 'en' };
    const agentPlan = await plan(agentTarget.pid, idB, pAgent, AGENT);
    const agentApply = await apply(agentTarget.pid, idB, pAgent, AGENT);
    leaks['agent: plan'] = hasWords(agentPlan.body);
    leaks['agent: created titles'] = agentApply.status === 200 ? hasWords(runTitles((await getDoc(agentTarget.pid)).project, agentApply.body.runId).map(text)) : ['(apply failed)'];
    check('K9', saveB.status === 200 && ownerWords.some((w) => w.endsWith(WORDS.title1) && !w.includes('{name:')) && ownerWords.includes(`${WORDS.title2} {year}`) && agentPlan.status === 200 && agentApply.status === 200 && Object.values(leaks).every((x) => x.length === 0) && found.length === 0,
      { save: saveB.status, ownerWords, leaks, plan: agentPlan.status, apply: agentApply.status, fileWithoutWords: found });
    const obsEntry = ((await must(OBSERVER, 'GET', '/templates')).templates as any[]).find((x) => x.id === idB);
    check('K16', forbidden && !!obsEntry && obsEntry.name?.en === 'My rhythm with words' && Array.isArray(obsEntry.own?.schematic?.slots) && obsEntry.own.schematic.slots.length === defA.slots.length && hasWords(obsEntry).length === 0,
      { agent: asAgent.status, observer: asObserver.status, listed: !!obsEntry, name: obsEntry?.name, schematicSlots: obsEntry?.own?.schematic?.slots?.length });

    // ------------------------------------------------------------ K17 (limits)
    const again = await save(orig, { name: 'My rhythm again', expectedRevision: (await getDoc(orig)).revision });
    const heavy = await project('Heavy film');
    const hv = await trackId(heavy, 'video'), hAsset = await upload(heavy, videos[0]!);
    // 120 shots (the most a template holds) with 16 effects each: over 2000 ops to apply; a transaction holds at most 200 ops
    for (let i = 0; i < 120; i += 12) {
      const ops: unknown[] = [];
      for (let j = i; j < i + 12; j++) ops.push({ op: 'add_clip', args: { assetId: hAsset, trackId: hv, start: fr(j * 12), duration: fr(12), withLinkedAudio: false } });
      const out = await tx(heavy, ops);
      await tx(heavy, out.flatMap((o) => Array.from({ length: 16 }, () => ({ op: 'add_effect', args: { clipId: o.output!.clipId, type: 'color.adjust', params: { saturation: 1.1 } } }))));
    }
    const heavySave = await save(heavy, { name: 'Heavy', expectedRevision: (await getDoc(heavy)).revision });
    const many = await project('Many shots');
    const mv = await trackId(many, 'video'), mAsset = await upload(many, videos[1]!);
    await tx(many, Array.from({ length: 121 }, (_, j) => ({ op: 'add_clip', args: { assetId: mAsset, trackId: mv, start: fr(j * 12), duration: fr(12), withLinkedAudio: false } })));
    const manySave = await save(many, { name: 'Many', expectedRevision: (await getDoc(many)).revision });
    const kept = fs.readFileSync(ownFile());
    const filled = JSON.parse(kept.toString('utf8'));
    while (filled.templates.length < 50) filled.templates.push({ def: { ...defA, id: `tpl.own-${filled.templates.length.toString(16).padStart(12, 'f')}` } });
    fs.writeFileSync(ownFile(), JSON.stringify(filled));
    const fiftyFirst = await save(colorFilm, { name: 'Colour 2', keepWords: true, expectedRevision: (await getDoc(colorFilm)).revision });
    fs.writeFileSync(ownFile(), kept);
    check('K17', again.status === 409 && again.body.error.code === 'already_saved' && again.body.error.details?.templateId === idA && fiftyFirst.status === 409 && fiftyFirst.body.error.code === 'too_many_templates'
      && heavySave.status === 409 && heavySave.body.error.code === 'too_many_operations' && manySave.status === 409 && manySave.body.error.code === 'too_many_slots',
      { again: again.body?.error?.code, fiftyFirst: fiftyFirst.body?.error?.code, heavy: [heavySave.status, heavySave.body?.error?.message], many: [manySave.status, manySave.body?.error?.message] });

    // ------------------------------------------------------------ K20 (the agent path, guarded then open)
    const mcpTool = async (token: string, name: string, args: Record<string, unknown>) => {
      const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      const raw = await r.text();
      const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : raw);
      if (msg.error) return { isError: true, text: JSON.stringify(msg.error), body: null as any };
      const text = msg.result.content[0].text as string;
      let body: any = null; try { body = JSON.parse(text); } catch { /* a text answer */ }
      return { isError: msg.result.isError === true, text, body };
    };
    const proposeGrant = s.governance.createGrant({ name: 'proposer', mode: 'propose' }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }).token;
    const PROPOSE: Who = { authorization: `Bearer ${proposeGrant}`, connection: 'close' };
    /** The agent path once: list (REST and MCP), plan and apply (REST and MCP); the words the agent and the observer read. */
    const agentPath = async (id: string, expectWords: boolean) => {
      const out: Record<string, unknown> = {};
      const listed = ((await must(AGENT, 'GET', '/templates')).templates as any[]).find((x) => x.id === id);
      const catalogue = await mcpTool(s.auth.tokens.agent, 'list_catalog', {});
      const t1 = await seedTarget(`Agent REST ${id}`, R, 7), t2 = await seedTarget(`Agent MCP ${id}`, R, 7);
      const restPlan = await plan(t1.pid, id, { media: t1.media, lang: 'en' }, AGENT);
      const restApply = await apply(t1.pid, id, { media: t1.media, lang: 'en' }, AGENT);
      const mcpPlan = await mcpTool(s.auth.tokens.agent, 'plan_template', { projectId: t2.pid, templateId: id, params: { media: t2.media, lang: 'en' } });
      const mcpApply = await mcpTool(s.auth.tokens.agent, 'apply_template', { projectId: t2.pid, templateId: id, params: { media: t2.media, lang: 'en' }, expectedRevision: (await getDoc(t2.pid)).revision });
      const made = [
        ...(restApply.status === 200 ? runTitles((await getDoc(t1.pid)).project, restApply.body.runId).map(text) : []),
        ...(!mcpApply.isError && mcpApply.body?.runId ? runTitles((await getDoc(t2.pid)).project, mcpApply.body.runId).map(text) : []),
      ];
      const proposed = await apply(t1.pid, id, { media: t1.media, lang: 'en' }, PROPOSE);
      const observed = ((await must(OBSERVER, 'GET', '/templates')).templates as any[]).find((x) => x.id === id);
      const agentWords = hasWords(listed).length > 0, catalogueHas = (catalogue.body?.templates ?? []).some((x: { id: string }) => x.id === id);
      Object.assign(out, { listed: !!listed, agentWords, catalogueHas, restPlan: restPlan.status, restApply: restApply.status, mcpPlan: !mcpPlan.isError, mcpApply: !mcpApply.isError, madeTitles: made, propose: proposed.status, observerWords: hasWords(observed) });
      const ok = !!listed && agentWords === expectWords && catalogueHas && (expectWords || hasWords(catalogue.text).length === 0) && restPlan.status === 200 && restApply.status === 200 && !mcpPlan.isError && !mcpApply.isError
        && made.length === 2 * (listed.texts?.length ?? 0) && (expectWords ? made.some((x) => hasWords(x).length > 0) : made.every((x) => hasWords(x).length === 0)) && proposed.status === 403 && !!observed && hasWords(observed).length === 0;
      return { ok, out };
    };
    const modeNow = (await must(OWNER, 'GET', '/autonomy')).mode as string;
    const guardedSave = await save(orig, { name: 'Agent try', expectedRevision: (await getDoc(orig)).revision }, AGENT);
    const guardedPath = await agentPath(idB, false);
    const toOpen = await call(OWNER, 'PUT', '/autonomy', { mode: 'open' });
    const openFilm = await framesFilm('Agent film', [45, 30, 60]);
    await tx(openFilm, [{ op: 'add_text', args: { trackId: await trackId(openFilm, 'text'), text: WORDS.title2, start: T.ZERO, duration: fr(40) } }]);
    const openRev = (await getDoc(openFilm)).revision;
    const agentPreview = await call(AGENT, 'POST', `/projects/${openFilm}/own-templates/preview`, { lang: 'en', keepWords: true, expectedRevision: openRev });
    const agentSave = await save(openFilm, { name: 'Saved by an agent', keepWords: true, expectedRevision: openRev }, AGENT);
    const observerSave = await save(openFilm, { name: 'Observer try', expectedRevision: openRev }, OBSERVER);
    const proposeSave = await save(openFilm, { name: 'Propose try', expectedRevision: openRev }, PROPOSE);
    const idAgent = agentSave.body?.templateId as string;
    const openPath = agentSave.status === 200 ? await agentPath(idAgent, true) : { ok: false, out: {} };
    const toGuarded = await call(OWNER, 'PUT', '/autonomy', { mode: 'guarded' });
    check('K20', modeNow === 'guarded' && guardedSave.status === 403 && guardedSave.body.error.code === 'owner_required' && guardedPath.ok
      && toOpen.status === 200 && agentPreview.status === 200 && agentSave.status === 200 && observerSave.status === 403 && proposeSave.status === 403 && openPath.ok && toGuarded.status === 200,
      { modeAtStart: modeNow, guarded: { save: guardedSave.status, path: guardedPath.out }, open: { switch: toOpen.status, preview: agentPreview.status, save: agentSave.status, observerSave: observerSave.status, proposeSave: proposeSave.status, path: openPath.out }, back: toGuarded.status });
    if (idAgent) await call(OWNER, 'DELETE', `/own-templates/${idAgent}`);

    // ------------------------------------------------------------ K18 (backup and restore)
    const backupTo = path.join(tmp, 'backup');
    await backupDataDir(dataDir, backupTo);
    const sameBytes = fs.readFileSync(path.join(backupTo, 'own-templates.json')).equals(fs.readFileSync(ownFile()));
    const restored = await startServer({ port: 0, dataDir: backupTo, backupDir: null });
    servers.push(restored);
    const restoredList = ((await callOn(restored)(await sessionOf(restored), 'GET', '/templates')).body.templates as { id: string }[]).map((x) => x.id);
    await restored.close();
    servers.pop();
    const wantIds = [idA, idColour, idF, idC, idB].filter((x): x is string => !!x);
    check('K18', sameBytes && wantIds.every((id) => restoredList.includes(id)), { sameBytes, want: wantIds, restored: restoredList.filter((x) => x.startsWith('tpl.own-')) });

    // ------------------------------------------------------------ K15 (regenerate, DELETE, music fit), K14 (replay after DELETE)
    const regen = await call(OWNER, 'POST', `/projects/${cine.pid}/template-runs/${runCine}/regenerate`, { params: { order: 'shuffle', seed: 2 } });
    const del = await call(OWNER, 'DELETE', `/own-templates/${idA}`);
    const message = OWN_TEMPLATE_REFUSALS.notOnThisComputer.message(idA);
    const regenGone = await call(OWNER, 'POST', `/projects/${cine.pid}/template-runs/${runCine}/regenerate`, { params: { order: 'shuffle', seed: 3 } });
    const fitGone = await call(OWNER, 'POST', `/projects/${cine.pid}/music-fit/plan`, { target: { runId: runCine }, music: { keep: true }, tailor: false });
    check('K15', regen.status === 200 && del.status === 200 && regenGone.status === 404 && regenGone.body.error.message === message && fitGone.status === 404 && fitGone.body.error.message === message,
      { regen: regen.status, regenError: regen.body?.error, del: del.status, regenGone: [regenGone.status, regenGone.body?.error?.message], fitGone: [fitGone.status, fitGone.body?.error?.message] });
    const live = await getDoc(cine.pid);
    const replayed = await getDoc(cine.pid, live.revision);
    check('K14', appliedSame.status === 200 && k14a.applyRevisions === 1 && k14a.equal && JSON.stringify(replayed.project) === JSON.stringify(live.project), { ...k14a, replayEqual: JSON.stringify(replayed.project) === JSON.stringify(live.project) });

    // ------------------------------------------------------------ K19 (the built-in parity goldens)
    const g1 = JSON.parse(fs.readFileSync(path.join(root, 'packages/core/src/templateParity.golden.json'), 'utf8')) as Record<string, string>;
    const g2 = JSON.parse(fs.readFileSync(path.join(root, 'packages/core/src/templateParity2.golden.json'), 'utf8')) as Record<string, string>;
    const now1 = parityHashes({ createProject, planTemplate, canonical, TEMPLATES: BUILTIN_TEMPLATES } as never), now2 = parity2Hashes();
    check('K19', Object.keys(g1).length === 36 && Object.keys(g2).length === 96 && canonical(now1) === canonical(g1) && canonical(now2) === canonical(g2), { golden1: Object.keys(g1).length, golden2: Object.keys(g2).length, same1: canonical(now1) === canonical(g1), same2: canonical(now2) === canonical(g2) });
  } finally {
    for (const srv of servers) await srv.close().catch(() => undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function run() {
  const started = Date.now();
  let blocked: string | null = null;
  try { await main(); } catch (e) {
    if (e instanceof Blocked) blocked = e.message;
    else { console.error(e); results.push({ id: 'run', ok: false, detail: String((e as Error).stack ?? e).slice(0, 2000) }); }
  }
  if (blocked) {
    console.error(`owntemplate-proof: blocked: ${blocked}; nothing is written as evidence`);
    process.exit(2);
  }
  const ran = new Set(results.map((r) => r.id));
  const missing = Object.keys(OWNTEMPLATE_CHECKS).filter((k) => !ran.has(k));
  const ok = results.every((r) => r.ok) && missing.length === 0;
  fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
  fs.writeFileSync(evidenceFile, `${JSON.stringify({ proof: 'owntemplate', ok, seconds: Math.round((Date.now() - started) / 1000), note: 'one run, one sample; synthetic fixtures made and deleted by the proof; nobody has looked at a film made from a saved template', checks: OWNTEMPLATE_CHECKS, results, missing }, null, 2)}\n`);
  console.log(`\nowntemplate-proof: ${results.filter((r) => r.ok).length}/${results.length} passed${missing.length ? `; not run: ${missing.join(', ')}` : ''} -> ${path.relative(root, evidenceFile)}`);
  process.exit(ok ? 0 : 1);
}
await run();
