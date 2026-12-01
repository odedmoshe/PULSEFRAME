/**
 * pnpm proof:understand, part core (W1): checks 2, 4, 9, 10, 11 and 12 of understand-proof.ts UNDERSTAND_PROOF_CHECKS, on core alone.
 *
 * SYNTHETIC ONLY: the document and the notes below are written here, in memory — U1 (30 fps, 750 frames, cuts at 150 and 270), U2 (the
 * same with the picture 0.5 s late, captured 2025-03-14), a photo, a sound file, and notes «written» by the LABELLED test double
 * (TEST-DOUBLE-describer/1, every caption starting «כפיל בדיקה» / "TEST DOUBLE"). No media is read and no model is called: these
 * checks prove the arithmetic, the search over notes and the pages. The barcodes, the job and the routes are the server part (W2);
 * the browser side of the parity of understandSpans / searchNotes is packages/evals/src/understand-parity.test.ts.
 * Run alone: `tsx packages/evals/src/understand-proof.core.ts` (prints each check; exits 1 on a failure). Writes no file.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import * as T from '@pulseframe/time';
import {
  AGENT_LIMITS, AgentFootageAnswerSchema, agentAnswerOf, applyTransaction, createProject, cutFramesOf, cutsDigest, FootageNotesDataSchema, notesPage, searchNotes, shotsPage, sourceTimeOfFrame,
  UNDERSTAND_LIMITS, understandSpans, understandStateOf, validateProject, type FootageNotesData, type NoteMoment, type ProjectDocument,
} from '@pulseframe/core';

export interface UnderstandProofPart { built: boolean; checks: Record<string, () => Promise<true | string>>; evidence: Record<string, unknown> }
const evidence: Record<string, unknown> = {};
const R = { num: 30, den: 1 };
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'proof' };
const hashOf = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
const sec = (n: number, d = 1) => T.normalize(T.rt(n, d));
const fail = (what: string, got: unknown) => `${what}: ${JSON.stringify(got).slice(0, 600)}`;
const check = (run: () => true | string | Promise<true | string>) => async (): Promise<true | string> => {
  try { return await run(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 600)}`; }
};
export const PROOF_PRODUCER = { id: '0123456789abcdef', describer: 'TEST-DOUBLE-describer' as const, providerId: 'test-double', model: 'TEST-DOUBLE-describer/1', modelFile: null, prompt: 'pf-describe/1' as const, longSide: 768, density: 10, framesPerSpan: 3, minSpanSeconds: 2 };
/** What the labelled double «sees» in each span of U1/U2: blue, red, green, green; on-screen the frame number of the middle key and, in span 1, «2025». */
const SPAN_TEXT: [string, string, string[], string[]][] = [
  ['כפיל בדיקה: תמונה כחולה', 'TEST DOUBLE: a blue picture', ['כחול'], ['F1-75']],
  ['כפיל בדיקה: תמונה אדומה', 'TEST DOUBLE: a red picture', ['אדום'], ['F1-210', '2025']],
  ['כפיל בדיקה: תמונה ירוקה', 'TEST DOUBLE: a green picture', ['ירוק'], ['F1-390']],
  ['כפיל בדיקה: תמונה ירוקה', 'TEST DOUBLE: a green picture', ['ירוק'], ['F1-630']],
];
const tx = (doc: ProjectDocument, ops: unknown[], seed: string) => applyTransaction(doc, ops as never, { idSeed: seed, actor: 'server:understand', allowInternal: true }).doc;

/** The synthetic document (U1, U2, photo, sound; scenes on U1 and U2; notes pointers on U1, U2 and the photo) and its notes by asset id. A new object on each call. */
export function understandProofFixture(): { doc: ProjectDocument; notes: Map<string, FootageNotesData>; ids: { u1: string; u2: string; photo: string; sound: string } } {
  let doc = createProject({ id: 'prj_understand_proof', name: 'מה יש בקליפ', frameRate: R });
  const video = (id: string, name: string, extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ id, kind: 'video', name, contentHash: hashOf(name), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.frameTime(750, R), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 750, ...extra }, provenance: prov, ...more });
  const ids = { u1: 'ast_u1', u2: 'ast_u2', photo: 'ast_photo', sound: 'ast_sound' };
  doc.assets[ids.u1] = video(ids.u1, 'U1.mp4', {}, { audio: { sampleRate: 48000, channels: 1, codec: 'aac' } }) as never;
  doc.assets[ids.u2] = video(ids.u2, 'U2.mp4', { startTime: T.rt(1, 2) }, { capture: { at: '2025-03-14T10:00:00', utcOffsetMinutes: null, source: 'filename' } }) as never;
  doc.assets[ids.photo] = { id: ids.photo, kind: 'image', name: 'photo.png', contentHash: hashOf('photo.png'), byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 64, height: 64, codec: 'png', hasAlpha: false }, provenance: prov } as never;
  doc.assets[ids.sound] = { id: ids.sound, kind: 'audio', name: 'sound.wav', contentHash: hashOf('sound.wav'), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(5, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov } as never;
  const u2 = doc.assets[ids.u2]!;
  doc = tx(doc, [
    { op: 'attach_analysis', args: { assetId: ids.u1, kind: 'scenes', method: 'ffmpeg scene score on the editing proxy (hard cuts only; dissolves are not detected)', params: { threshold: 0.3 }, createdAt: '2026-11-26T00:00:00Z', times: [T.frameTime(150, R), T.frameTime(270, R)] } },
    { op: 'attach_analysis', args: { assetId: ids.u2, kind: 'scenes', method: 'ffmpeg scene score on the editing proxy (hard cuts only; dissolves are not detected)', params: { threshold: 0.3 }, createdAt: '2026-11-26T00:00:00Z', times: [sourceTimeOfFrame(u2, 150), sourceTimeOfFrame(u2, 270)] } },
  ], 'uproof_a_');
  doc.transcripts[ids.u1] = { assetId: ids.u1, language: 'he', origin: { kind: 'manual', provider: null, model: null, createdAt: prov.importedAt, createdBy: 'proof' }, segments: [{ id: 'seg_0', start: sec(1), duration: sec(6), text: 'שלום לכולם', original: null, speaker: null, timing: 'word', words: [{ id: 'w0', text: 'שלום', start: sec(1), duration: sec(1, 2), confidence: null }, { id: 'w1', text: 'לכולם', start: sec(6), duration: sec(1, 2), confidence: null }] }] } as never;
  const notes = new Map<string, FootageNotesData>();
  for (const id of [ids.u1, ids.u2]) {
    const frames = cutFramesOf(doc, id)!;
    const { spans } = understandSpans(frames, 750, R, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 3 });
    notes.set(id, FootageNotesDataSchema.parse({ format: 1, contentHash: doc.assets[id]!.contentHash, producer: PROOF_PRODUCER, rate: R, frameCount: 750, cuts: cutsDigest(frames),
      spans: spans.map((s, i) => ({ ...s, state: 'described', caption: { he: SPAN_TEXT[i]![0], en: SPAN_TEXT[i]![1] }, tags: { he: SPAN_TEXT[i]![2], en: [] }, text: SPAN_TEXT[i]![3], size: 'wide' })) }));
  }
  notes.set(ids.photo, FootageNotesDataSchema.parse({ format: 1, contentHash: doc.assets[ids.photo]!.contentHash, producer: PROOF_PRODUCER, rate: null, frameCount: 1, cuts: cutsDigest([]), spans: [{ i: 0, shots: [0, 0], start: 0, end: 1, keys: [0], state: 'described', caption: { he: 'כפיל בדיקה: תמונה כתומה', en: 'TEST DOUBLE: an orange picture' } }] }));
  doc = tx(doc, [{ op: 'attach_footage_notes', args: { method: 'TEST-DOUBLE-describer test-double, pf-describe/1', createdAt: '2026-11-26T12:00:00Z', items: [ids.u1, ids.u2, ids.photo].map((id) => {
    const d = notes.get(id)!;
    return { assetId: id, producer: PROOF_PRODUCER.id, model: PROOF_PRODUCER.model, data: hashOf(JSON.stringify(d)), spans: d.spans.length, described: d.spans.length, failed: 0 };
  }) } }], 'uproof_b_');
  return { doc, notes, ids };
}
/** The queries of the Node/Chromium parity of searchNotes (understand-parity.test.ts): captions, tags, on-screen text, a year, forms, nothing. */
export const UNDERSTAND_PARITY_QUERIES: readonly string[] = ['כחול', 'כחולה', 'הכחולה', 'blue', 'BLUE', 'F1-210', 'f1 390', '2025', 'כחול 2025', 'אדום 2024', 'ירוקה U1', 'תמונה', 'picture', 'כתומה', 'מרץ', 'זזזקק'];
export const understandParityJson = (f = understandProofFixture()): string[] => UNDERSTAND_PARITY_QUERIES.map((q) => JSON.stringify(searchNotes(f.doc, f.notes, q, { lang: /[א-ת]/.test(q) ? 'he' : 'en', limit: 30 })));

const C2 = check(() => {
  const { doc, notes, ids } = understandProofFixture();
  const issues = validateProject(doc);
  if (issues.length) return fail('the synthetic document is not valid', issues);
  const shots = shotsPage(doc, ids.u1, null, {});
  if (!shots.measured || shots.total !== 3 || shots.shots.map((s) => `${s.startFrame}-${s.endFrame}`).join(' ') !== '0-150 150-270 270-750') return fail('get_shots does not list the 3 shots', shots);
  const one = understandSpans(cutFramesOf(doc, ids.u1)!, 750, R, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 1 }).spans;
  const want = [[0, 150, [75]], [150, 270, [210]], [270, 510, [390]], [510, 750, [630]]];
  if (JSON.stringify(one.map((s) => [s.start, s.end, s.keys])) !== JSON.stringify(want)) return fail('spans at density 10, minSpan 2 are not [0,150) [150,270) [270,510) [510,750) with middle keys', one);
  const three = notes.get(ids.u1)!.spans.map((s) => s.keys);
  const bare = structuredClone(doc); delete bare.analyses[ids.u1]!.notes;
  const state = understandStateOf(bare, ids.u1, null, null, false);
  if (state !== 'shots_only') return fail('without notes and without a describer the state is not shots_only', state);
  evidence['2'] = { shots: shots.shots.map((s) => [s.startFrame, s.endFrame]), spans1: one.map((s) => [s.start, s.end, s.keys]), keys3: three, state };
  return true;
});

const C4 = check(() => {
  const { doc, notes, ids } = understandProofFixture();
  const u2 = doc.assets[ids.u2]!;
  const page = notesPage(doc, ids.u2, notes.get(ids.u2)!, { defaultLang: 'he', rational: true });
  for (const r of page.rows) {
    if (!r.start || !r.end || !T.eq(r.start, sourceTimeOfFrame(u2, r.startFrame)) || !T.eq(r.end, sourceTimeOfFrame(u2, r.endFrame))) return fail(`row ${r.i}: rational times are not sourceTimeOfFrame of its frames`, r);
  }
  const first = page.rows[0]!;
  if (!T.eq(first.start!, sec(1, 2)) || T.eq(first.start!, T.frameTime(0, R))) return fail('U2\'s first span does not start at the picture\'s 0.5 s', first);
  evidence['4'] = { u2: page.rows.map((r) => ({ frames: [r.startFrame, r.endFrame], start: r.start, end: r.end })), pictureStart: u2.video!.startTime };
  return true;
});

const C9 = check(() => {
  const { doc, notes, ids } = understandProofFixture();
  const s = (q: string) => searchNotes(doc, notes, q, { lang: 'he', limit: 30 });
  const blue = s('כחול').filter((m) => m.assetId === ids.u1);
  if (blue.length !== 1 || JSON.stringify(blue[0]!.sources) !== '["seen"]' || !T.eq(blue[0]!.start!, sec(0)) || !T.eq(blue[0]!.end!, sec(5))) return fail('«כחול» is not exactly U1\'s blue span [0 s, 5 s) found by seen', blue);
  const f1 = s('F1-210').filter((m) => m.assetId === ids.u1);
  if (f1.length !== 1 || JSON.stringify(f1[0]!.sources) !== '["onscreen"]' || !T.eq(f1[0]!.start!, sec(5)) || !T.eq(f1[0]!.end!, sec(9))) return fail('«F1-210» is not exactly the span holding frame 210 (onscreen)', f1);
  const year = s('2025');
  if (year.length !== 2 || year.some((m) => JSON.stringify(m.sources) !== '["onscreen"]')) return fail('«2025» on screen is not found in both files (it parses as a year)', year);
  const none = s('זזזקק');
  if (none.length) return fail('a word in no span found something', none);
  if (blue[0]!.by !== PROOF_PRODUCER.model || !blue[0]!.snippet?.startsWith('כפיל בדיקה')) return fail('the moment is not labelled with the model and its caption', blue[0]);
  evidence['9'] = { blue: s('כחול'), f1_210: f1, year2025: year.map((m) => [m.assetId, m.start, m.sources]), nothing: none, heuristic: 'word-form matching over a model\'s text (the labelled double here)' };
  return true;
});

const C10 = check(() => {
  const { doc, notes } = understandProofFixture();
  const section = searchNotes(doc, notes, 'כחול', { lang: 'he', limit: 30 });
  const agent = AgentFootageAnswerSchema.parse(agentAnswerOf({ exact: [], notes: section as NoteMoment[], notesState: 'ready' }));
  if (JSON.stringify(agent.notes) !== JSON.stringify(section) || agent.notesState !== 'ready') return fail('agentAnswerOf does not pass the notes section as it is', agent);
  evidence['10'] = { core: 'agentAnswerOf passes the notes section unchanged; the server part shows it through find_in_footage for an agent in open and guarded mode', notes: agent.notes!.length };
  return true;
});

const C11 = check(() => {
  const { doc, notes, ids } = understandProofFixture();
  // 60 spans of one file with long captions in both languages: pages of at most 20, ended early by size, every row once
  const many = structuredClone(notes.get(ids.u1)!);
  many.spans = understandSpans(Array.from({ length: 59 }, (_, k) => (k + 1) * 12), 750, R, { densitySeconds: 10, minSpanSeconds: 0, framesPerSpan: 1 }).spans.map((sp) => ({ ...sp, state: 'described' as const, caption: { he: `כפיל בדיקה ${sp.i} ${'א'.repeat(170)}`, en: `TEST DOUBLE ${sp.i} ${'b'.repeat(170)}` }, text: [`F1-${sp.keys[0]}`] }));
  const pages: number[] = [];
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const p = notesPage(doc, ids.u1, many, { defaultLang: 'he', ...(cursor ? { cursor } : {}) });
    const chars = JSON.stringify(p).length, bytes = Buffer.byteLength(JSON.stringify(p));
    if (p.rows.length > UNDERSTAND_LIMITS.pageSpans || bytes > UNDERSTAND_LIMITS.pageBytes || chars > AGENT_LIMITS.toolAnswerChars) return fail('a page is larger than 20 rows, 16 KB or the agent loop\'s answer', { rows: p.rows.length, bytes, chars });
    if (p.rows.some((r) => r.captionLang !== 'he' || 'captionOther' in r || 'said' in r)) return fail('a row carries two languages or the words said without asking', p.rows[0]);
    pages.push(p.rows.length); seen.push(...p.rows.map((r) => r.i)); cursor = p.next;
  } while (cursor);
  if (seen.join() !== Array.from({ length: 60 }, (_, i) => i).join()) return fail('the cursor did not walk every row once', seen);
  const said = notesPage(doc, ids.u1, notes.get(ids.u1)!, { defaultLang: 'he', withSaid: true, both: true }).rows[0]!;
  if (said.said !== 'שלום' || !said.captionOther) return fail('withSaid / both did not add the words said and the other caption', said);
  const shots = shotsPage(doc, ids.u1, notes.get(ids.u1)!, { limit: 2 });
  if (shots.shots.length !== 2 || !shots.next || shots.shots[0]!.caption !== 'כפיל בדיקה: תמונה כחולה' || shots.shots.some((x) => (x.caption ?? '').length > UNDERSTAND_LIMITS.shotCaptionChars)) return fail('get_shots is not paged with each shot\'s first caption', shots);
  evidence['11'] = { pageRows: pages, said: said.said, shotsPage1: shots.shots.map((x) => [x.i, x.caption]), limits: { rows: UNDERSTAND_LIMITS.pageSpans, bytes: UNDERSTAND_LIMITS.pageBytes, chars: AGENT_LIMITS.toolAnswerChars } };
  return true;
});

const C12 = check(() => {
  const { doc, notes, ids } = understandProofFixture();
  const state = understandStateOf(doc, ids.u1, notes.get(ids.u1)!, 'fedcba9876543210', false);
  if (state !== 'stale_model') return fail('another producer does not make the state stale_model', state);
  const still = searchNotes(doc, notes, 'כחול', { lang: 'he', limit: 30 });
  if (!still.length || still.some((m) => m.by !== PROOF_PRODUCER.model)) return fail('old notes are not found, labelled with the old model', still);
  evidence['12'] = { state, foundBy: [...new Set(still.map((m) => m.by))], note: 'core computes the state; nothing re-describes (no job here)' };
  return true;
});

export const UNDERSTAND_PROOF_CORE: UnderstandProofPart = { built: true, checks: { '2': C2, '4': C4, '9': C9, '10': C10, '11': C11, '12': C12 }, evidence };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  let failed = 0;
  for (const [name, run] of Object.entries(UNDERSTAND_PROOF_CORE.checks)) {
    const r = await run();
    if (r !== true) failed++;
    console.log(`${r === true ? '  ok  ' : ' FAIL '} ${name}${r === true ? '' : `  ${r}`}`);
  }
  console.log(JSON.stringify(evidence, null, 1));
  process.exit(failed ? 1 : 0);
}
