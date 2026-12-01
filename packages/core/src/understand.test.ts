/**
 * «מה יש בקליפ» — the pure functions of understand.ts (W1): spans (C5), cut frames and their digest, notesFor through time-preserving
 * copies, the search section (C9), the pages (C10) and the states. SYNTHETIC: documents and notes are written here; every caption is
 * labelled TEST DOUBLE / «כפיל בדיקה» and proves plumbing only, nothing about any model.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  AGENT_LIMITS, agentAnswerOf, applyTransaction, createProject, cutFramesOf, cutsDigest, FootageNotesDataSchema, notesFor, notesPage, searchNotes, shotsPage, sourceTimeOfFrame, UNDERSTAND_LIMITS,
  understandSpans, understandStateOf, UnderstandRefusal, NoteMomentSchema, type Asset, type FootageNotesData, type NoteMoment, type ProjectDocument,
} from './index.ts';

const R = { num: 30, den: 1 };
const opts = (o: Partial<{ densitySeconds: number; minSpanSeconds: number; framesPerSpan: number }> = {}) => ({ densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 1, ...o });
const prov = { origin: 'upload' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const hash = (c: string) => `sha256:${c.repeat(64)}`;
const vid = (name: string, c: string, extra: Partial<NonNullable<Asset['video']>> = {}, more: Partial<Asset> = {}) => ({ kind: 'video' as const, name, contentHash: hash(c), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.frameTime(750, R), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 750, ...extra }, provenance: prov, ...more });
let seed = 0;
const tx = (doc: ProjectDocument, ops: unknown[]) => applyTransaction(doc, ops as never, { idSeed: `ut${seed++}_`, actor: 'server:understand', allowInternal: true });
const PRODUCER = { id: '0123456789abcdef', describer: 'TEST-DOUBLE-describer' as const, providerId: 'test-double', model: 'TEST-DOUBLE-describer/1', modelFile: null, prompt: 'pf-describe/1' as const, longSide: 768, density: 10, framesPerSpan: 1, minSpanSeconds: 2 };

/** U1 (cuts at 150 and 270), U2 (the same picture starting 0.5 s late), a photo, a sound; scenes on U1 and U2. */
function fixture() {
  let doc = createProject({ id: 'p', name: 'p', frameRate: R });
  const r = tx(doc, [
    { op: 'import_asset', args: { asset: vid('U1.mp4', '1') } },
    { op: 'import_asset', args: { asset: vid('U2.mp4', '2', { startTime: T.rt(1, 2) }, { capture: { at: '2025-03-14T10:00:00', utcOffsetMinutes: null, source: 'filename' } }) } },
    { op: 'import_asset', args: { asset: { kind: 'image', name: 'photo.png', contentHash: hash('3'), byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 64, height: 64, codec: 'png', hasAlpha: false }, provenance: prov } } },
    { op: 'import_asset', args: { asset: { kind: 'audio', name: 'a.wav', contentHash: hash('4'), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(5, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov } } },
  ]);
  const [u1, u2, ph, au] = r.results.map((x) => x.output!.assetId as string) as [string, string, string, string];
  doc = r.doc;
  const u2a = doc.assets[u2]!;
  doc = tx(doc, [
    { op: 'attach_analysis', args: { assetId: u1, kind: 'scenes', method: 'm', params: {}, createdAt: 'x', times: [T.frameTime(150, R), T.frameTime(270, R)] } },
    { op: 'attach_analysis', args: { assetId: u2, kind: 'scenes', method: 'm', params: {}, createdAt: 'x', times: [sourceTimeOfFrame(u2a, 150), sourceTimeOfFrame(u2a, 270)] } },
  ]).doc;
  return { doc, u1, u2, ph, au };
}
const CAPTIONS: [string, string, string[], string[]][] = [
  ['כפיל בדיקה: תמונה כחולה', 'TEST DOUBLE: a blue picture', ['כחול'], ['F1-75']],
  ['כפיל בדיקה: תמונה אדומה', 'TEST DOUBLE: a red picture', ['אדום'], ['F1-210', '2025']],
  ['כפיל בדיקה: תמונה ירוקה', 'TEST DOUBLE: a green picture', ['ירוק'], ['F1-390']],
  ['כפיל בדיקה: תמונה ירוקה בנרות', 'TEST DOUBLE: a green picture', ['ירוק'], ['F1-630']],
];
function notesData(c: string, frames: number[], over: Partial<FootageNotesData> = {}): FootageNotesData {
  const { spans } = understandSpans(frames, 750, R, opts());
  return FootageNotesDataSchema.parse({
    format: 1, contentHash: hash(c), producer: PRODUCER, rate: R, frameCount: 750, cuts: cutsDigest(frames),
    spans: spans.map((s, i) => ({ ...s, state: 'described', caption: { he: CAPTIONS[i]![0], en: CAPTIONS[i]![1] }, tags: { he: CAPTIONS[i]![2], en: [] }, text: CAPTIONS[i]![3], size: 'wide' })),
    ...over,
  });
}
const pointer = (doc: ProjectDocument, items: { assetId: string; spans: number; failed?: number; producer?: string; model?: string }[]) =>
  tx(doc, [{ op: 'attach_footage_notes', args: { method: 'TEST-DOUBLE', createdAt: '2026-11-26T12:00:00Z', items: items.map((i) => ({ assetId: i.assetId, producer: i.producer ?? PRODUCER.id, model: i.model ?? PRODUCER.model, data: hash('c'), spans: i.spans, described: i.spans - (i.failed ?? 0), failed: i.failed ?? 0 })) } }]).doc;
const sec = (n: number, d = 1) => T.normalize(T.rt(n, d));

describe('understandSpans (C5)', () => {
  it('the plan\'s U1 numbers: [0,150) [150,270) [270,510) [510,750), keys at their middles; 3 frames evenly inside', () => {
    const one = understandSpans([150, 270], 750, R, opts());
    expect(one.truncated).toBe(false);
    expect(one.spans.map((s) => [s.start, s.end, s.keys, s.shots])).toEqual([[0, 150, [75], [0, 0]], [150, 270, [210], [1, 1]], [270, 510, [390], [2, 2]], [510, 750, [630], [2, 2]]]);
    expect(understandSpans([150, 270], 750, R, opts({ framesPerSpan: 3 })).spans.slice(0, 2).map((s) => s.keys)).toEqual([[37, 75, 112], [180, 210, 240]]);
    expect(understandSpans([150, 270], 750, R, opts({ densitySeconds: 30 })).spans.map((s) => [s.start, s.end])).toEqual([[0, 150], [150, 270], [270, 750]]);
  });
  it('joins consecutive short shots (C5) and names the shots each span covers; near-equal split of a long run; unordered and outside cuts', () => {
    // shots: [0,30) [30,45) [45,60) short, [60,600) long, [600,610) short
    const r = understandSpans([610, 30, 45, 60, 600, 45, 0, 750, 900], 750, R, opts());
    expect(r.spans.map((s) => [s.start, s.end, s.shots])).toEqual([[0, 60, [0, 2]], [60, 330, [3, 3]], [330, 600, [3, 3]], [600, 610, [4, 4]], [610, 750, [5, 5]]]);
    // 1 cut a second for 40 s: one run of 40 short shots → 4 spans of 10 s, each naming its own shots
    const false1s = Array.from({ length: 39 }, (_, k) => (k + 1) * 30);
    const run = understandSpans(false1s, 1200, R, opts({ minSpanSeconds: 2 }));
    expect(run.spans.map((s) => [s.start, s.end, s.shots])).toEqual([[0, 300, [0, 9]], [300, 600, [10, 19]], [600, 900, [20, 29]], [900, 1200, [30, 39]]]);
    // L mod n: 10 frames at a density of 4 frames → n 3: 4, 3, 3
    expect(understandSpans([], 10, { num: 1, den: 1 }, opts({ densitySeconds: 4, minSpanSeconds: 0 })).spans.map((s) => s.end - s.start)).toEqual([4, 3, 3]);
  });
  it('keys are ascending, distinct and inside; a span shorter than k frames gets fewer; a photo is [0,1) key 0', () => {
    const s = understandSpans([1, 3], 6, R, opts({ minSpanSeconds: 0, framesPerSpan: 4 })).spans;
    expect(s.map((x) => x.keys)).toEqual([[0], [1, 2], [3, 4, 5]]);
    for (const x of understandSpans([150, 270, 271, 500], 750, { num: 30000, den: 1001 }, opts({ framesPerSpan: 4 })).spans) {
      expect(x.keys.every((k, i) => k >= x.start && k < x.end && (i === 0 || k > x.keys[i - 1]!))).toBe(true);
    }
    expect(understandSpans([5], 9, null, opts({ framesPerSpan: 3 }))).toEqual({ spans: [{ i: 0, shots: [0, 0], start: 0, end: 1, keys: [0] }], truncated: false });
  });
  it('the cap: density doubles until it fits; truncated only when 30 s still does not fit', () => {
    // 5000 × 10 s at 1 fps = 50,000 frames: 10 s → 5000 spans, 20 s → 2500 (fits)
    const fits = understandSpans([], 50_000, { num: 1, den: 1 }, opts({ minSpanSeconds: 0 }));
    expect([fits.spans.length, fits.truncated]).toEqual([2500, false]);
    // 200,000 frames at 1 fps: 30 s → 6667 spans: truncated to 4000
    const cutOff = understandSpans([], 200_000, { num: 1, den: 1 }, opts({ minSpanSeconds: 0 }));
    expect([cutOff.spans.length, cutOff.truncated, cutOff.spans[3999]!.i, cutOff.spans[0]!.end]).toEqual([UNDERSTAND_LIMITS.maxSpansPerFile, true, 3999, 30]);
    expect(() => understandSpans([], 10, R, opts({ framesPerSpan: 5 }))).toThrow(RangeError);
    expect(() => understandSpans([1.5], 10, R, opts())).toThrow(RangeError);
  });
});

describe('cut frames, digest, notesFor, states', () => {
  it('cutsDigest is sha256 of the ascending frames; cutFramesOf goes through sourceFrameOfTime (U2 starts 0.5 s late)', () => {
    expect(cutsDigest([270, 150])).toBe(cutsDigest([150, 270]));
    expect(cutsDigest([150, 270])).toBe(`sha256:${createHash('sha256').update('150,270').digest('hex')}`);
    expect(cutsDigest([])).toMatch(/^sha256:[0-9a-f]{64}$/);
    const { doc, u1, u2, ph } = fixture();
    expect(cutFramesOf(doc, u1)).toEqual([150, 270]);
    expect(cutFramesOf(doc, u2)).toEqual([150, 270]);
    expect(cutFramesOf(doc, ph)).toBeNull();
  });
  it('notesFor follows a time-preserving copy with its offset; understandStateOf gives every state', () => {
    const f = fixture();
    let doc = f.doc;
    const copy = tx(doc, [{ op: 'import_asset', args: { asset: vid('U1-enhanced.mp4', '5', {}, { provenance: { ...prov, origin: 'derived', derived: { jobId: 'j', capabilityId: 'c', capabilityVersion: '1', graphDigest: 'g', params: {}, sourceAssetIds: [f.u1], outputName: 'o', outputRole: 'r', encoding: 'e', provider: {}, sourceRangeStart: sec(2) } } as never }) } }]);
    doc = copy.doc;
    const cp = copy.results[0]!.output!.assetId as string;
    expect(notesFor(doc, f.u1)).toBeNull();
    expect(understandStateOf(doc, f.au, null, null, false)).toBe('no_picture');
    expect(understandStateOf(doc, f.u1, null, null, false)).toBe('shots_only');
    expect(understandStateOf(doc, f.ph, null, null, false)).toBe('shots_only');
    expect(understandStateOf(doc, f.u1, null, null, true)).toBe('describing');
    const bare = tx(createProject({ id: 'q', name: 'q', frameRate: R }), [{ op: 'import_asset', args: { asset: vid('x.mp4', '6') } }]);
    expect(understandStateOf(bare.doc, bare.results[0]!.output!.assetId as string, null, null, false)).toBe('shots_pending');
    doc = pointer(doc, [{ assetId: f.u1, spans: 4 }]);
    const n = notesFor(doc, cp)!;
    expect([n.assetId, T.eq(n.offset, sec(2)), n.pointer.model]).toEqual([f.u1, true, PRODUCER.model]);
    const data = notesData('1', [150, 270]);
    expect(understandStateOf(doc, f.u1, data, PRODUCER.id, false)).toBe('described');
    expect(understandStateOf(doc, f.u1, data, null, false)).toBe('described');
    expect(understandStateOf(doc, f.u1, data, 'ffffffffffffffff', false)).toBe('stale_model');
    expect(understandStateOf(doc, f.u1, { ...data, spans: [data.spans[0]!, { ...data.spans[1]!, state: 'failed', why: 'invalid_reply' }] }, PRODUCER.id, false)).toBe('partly_failed');
    const edited = tx(doc, [{ op: 'attach_analysis', args: { assetId: f.u1, kind: 'scenes', method: 'by hand', params: {}, createdAt: 'y', times: [T.frameTime(150, R)] } }]).doc;
    expect(understandStateOf(edited, f.u1, data, PRODUCER.id, false)).toBe('shots_changed');
    expect(() => understandStateOf(doc, 'ast_none', null, null, false)).toThrow(RangeError);
  });
});

describe('searchNotes (C9)', () => {
  const setup = () => {
    const f = fixture();
    const doc = pointer(f.doc, [{ assetId: f.u1, spans: 4 }, { assetId: f.u2, spans: 4 }]);
    const notes = new Map([[f.u1, notesData('1', [150, 270])], [f.u2, notesData('2', [150, 270])]]);
    return { ...f, doc, notes };
  };
  it('«כחול» finds exactly the blue span of each file (seen), times through sourceTimeOfFrame, snippet in the query\'s language, by the model', () => {
    const { doc, notes, u1, u2 } = setup();
    const r = searchNotes(doc, notes, 'כחול', { lang: 'he', limit: 30 });
    // U2 (dated) before U1 (undated): order as searchFootage
    expect(r).toEqual([
      { assetId: u2, start: sec(1, 2), end: sec(330, 60), sources: ['seen'], snippet: 'כפיל בדיקה: תמונה כחולה', by: PRODUCER.model },
      { assetId: u1, start: sec(0), end: sec(5), sources: ['seen'], snippet: 'כפיל בדיקה: תמונה כחולה', by: PRODUCER.model },
    ]);
    expect(T.eq(r[0]!.start!, sourceTimeOfFrame(doc.assets[u2]!, 0))).toBe(true);
    for (const m of r) expect(NoteMomentSchema.safeParse(m).success).toBe(true);
    expect(searchNotes(doc, notes, 'blue', { lang: 'en', limit: 30 })[0]!.snippet).toBe('TEST DOUBLE: a blue picture');
  });
  it('«F1-210» finds the span holding frame 210 (onscreen, both tokens AND); Hebrew forms; AND with the file name; nothing for a word in no span', () => {
    const { doc, notes, u1 } = setup();
    expect(searchNotes(doc, notes, 'F1-210', { lang: 'he', limit: 30 }).map((m) => [m.assetId, m.sources, m.start])).toContainEqual([u1, ['onscreen'], sec(5)]);
    expect(searchNotes(doc, notes, 'F1-210', { lang: 'he', limit: 30 })).toHaveLength(2);
    expect(searchNotes(doc, notes, 'נרות', { lang: 'he', limit: 30 }).map((m) => m.start)).toEqual([sec(1050, 60), sec(17)]); // «בנרות» in U2 then U1
    expect(searchNotes(doc, notes, 'ירוקה U1', { lang: 'he', limit: 30 }).map((m) => [m.assetId, m.start])).toEqual([[u1, sec(9)], [u1, sec(17)]]);
    expect(searchNotes(doc, notes, 'כחול אדום', { lang: 'he', limit: 30 })).toEqual([]);
    expect(searchNotes(doc, notes, 'זזזקק', { lang: 'he', limit: 30 })).toEqual([]);
    expect(searchNotes(doc, notes, 'U1', { lang: 'he', limit: 30 })).toEqual([]); // the file's name alone is the exact section's
    expect(searchNotes(doc, notes, 'ירוק', { lang: 'he', limit: 1 })).toHaveLength(1);
  });
  it('a year token: «2025» written on screen is found though it parses as a year; the capture year finds only with a notes word (decision 6)', () => {
    const { doc, notes, u1, u2 } = setup();
    expect(searchNotes(doc, notes, '2025', { lang: 'he', limit: 30 }).map((m) => [m.assetId, m.sources, m.start])).toEqual([[u2, ['onscreen'], sec(330, 60)], [u1, ['onscreen'], sec(5)]]);
    expect(searchNotes(doc, notes, 'כחול 2025', { lang: 'he', limit: 30 }).map((m) => m.assetId)).toEqual([u2]); // U2 captured in 2025
    expect(searchNotes(doc, notes, 'כחול 2024', { lang: 'he', limit: 30 })).toEqual([]);
    expect(searchNotes(doc, notes, 'מרץ כחול', { lang: 'he', limit: 30 }).map((m) => m.assetId)).toEqual([u2]);
  });
  it('a time-preserving copy gets its source\'s spans on its own clock; failed spans and non-picture keys are never found; a photo is the whole file', () => {
    const f = setup();
    const copy = tx(f.doc, [{ op: 'import_asset', args: { asset: vid('copy.mp4', '7', { frameCount: 600 }, { duration: T.frameTime(600, R), provenance: { ...prov, origin: 'derived', derived: { jobId: 'j', capabilityId: 'c', capabilityVersion: '1', graphDigest: 'g', params: {}, sourceAssetIds: [f.u1], outputName: 'o', outputRole: 'r', encoding: 'e', provider: {}, sourceRangeStart: sec(2) } } as never }) } }]);
    const cp = copy.results[0]!.output!.assetId as string;
    let doc = pointer(copy.doc, [{ assetId: f.ph, spans: 1 }]);
    const notes = new Map(f.notes);
    notes.set(cp, f.notes.get(f.u1)!);
    notes.set(f.ph, FootageNotesDataSchema.parse({ ...notesData('3', []), rate: null, frameCount: 1, spans: [{ i: 0, shots: [0, 0], start: 0, end: 1, keys: [0], state: 'described', caption: { en: 'TEST DOUBLE: a blue photo' } }] }));
    notes.set(f.au, f.notes.get(f.u1)!);
    const r = searchNotes(doc, notes, 'blue', { lang: 'he', limit: 30 });
    expect(r.find((m) => m.assetId === cp)).toEqual({ assetId: cp, start: sec(0), end: sec(3), sources: ['seen'], snippet: 'כפיל בדיקה: תמונה כחולה', by: PRODUCER.model });
    expect(r[r.length - 1]).toEqual({ assetId: f.ph, start: null, end: null, sources: ['seen'], snippet: 'TEST DOUBLE: a blue photo', by: PRODUCER.model });
    expect(r.some((m) => m.assetId === f.au)).toBe(false);
    const failed = new Map([[f.u1, { ...f.notes.get(f.u1)!, spans: f.notes.get(f.u1)!.spans.map((s) => ({ ...s, state: 'failed' as const })) }]]);
    doc = f.doc;
    expect(searchNotes(doc, failed, 'כחול', { lang: 'he', limit: 30 })).toEqual([]);
  });
  it('the notes section is not withheld from agents: agentAnswerOf keeps it (C8)', () => {
    const { doc, notes } = setup();
    const notesSection = searchNotes(doc, notes, 'כחול', { lang: 'he', limit: 30 });
    expect(agentAnswerOf({ exact: [], notes: notesSection as NoteMoment[], notesState: 'partly' })).toMatchObject({ notes: notesSection, notesState: 'partly' });
  });
});

describe('pages (C10)', () => {
  const big = () => {
    const f = fixture();
    const frames0 = Array.from({ length: 74 }, (_, k) => (k + 1) * 10);
    const doc = pointer(tx(f.doc, [{ op: 'attach_analysis', args: { assetId: f.u1, kind: 'scenes', method: 'm', params: {}, createdAt: 'x', times: frames0.map((k) => T.frameTime(k, R)) } }]).doc, [{ assetId: f.u1, spans: 75 }]);
    // 75 spans of 10 frames, long captions in both languages and on-screen text (≈ 1 KB a row)
    const frames = Array.from({ length: 74 }, (_, k) => (k + 1) * 10);
    const spans = understandSpans(frames, 750, R, opts({ minSpanSeconds: 0 })).spans.map((s) => ({ ...s, state: 'described' as const, caption: { he: `כפיל בדיקה ${s.i} ${'א'.repeat(150)}`, en: `TEST DOUBLE ${s.i} ${'b'.repeat(150)}` }, tags: { he: ['תג'], en: ['tag'] }, text: [`F1-${s.keys[0]}`, 'x'.repeat(100)] }));
    const data = FootageNotesDataSchema.parse({ ...notesData('1', frames), spans });
    return { ...f, doc, data };
  };
  it('20 rows by default, ended early at 16 KB with next; the cursor walks every row once; a foreign cursor is refused', () => {
    const { doc, u1, u2, data } = big();
    const p1 = notesPage(doc, u1, data, { defaultLang: 'he', limit: 100 });
    expect(p1.rows.length).toBeLessThan(75);
    expect(new TextEncoder().encode(JSON.stringify(p1)).length).toBeLessThanOrEqual(UNDERSTAND_LIMITS.pageBytes);
    expect(JSON.stringify(p1).length).toBeLessThanOrEqual(AGENT_LIMITS.toolAnswerChars); // what the agent loop sends of one answer
    expect(p1.rows.length).toBeGreaterThan(1);
    expect(p1.next).toMatch(/^\d+\.[0-9a-f]{16}$/);
    const seen: number[] = [];
    let cur: string | null = null;
    do { const p = notesPage(doc, u1, data, { defaultLang: 'he', ...(cur ? { cursor: cur } : {}) }); expect(p.rows.length).toBeLessThanOrEqual(20); seen.push(...p.rows.map((r) => r.i)); cur = p.next; } while (cur);
    expect(seen).toEqual(Array.from({ length: 75 }, (_, i) => i));
    // get_shots of the same 75 shots with captions: pages within the agent's answer size, every shot once
    const shotIds: number[] = [];
    let sc: string | null = null;
    do { const p = shotsPage(doc, u1, data, sc ? { cursor: sc, limit: 200 } : { limit: 200 }); expect(JSON.stringify(p).length).toBeLessThanOrEqual(AGENT_LIMITS.toolAnswerChars); expect(p.shots[0]!.caption).toMatch(/^כפיל בדיקה/); shotIds.push(...p.shots.map((x) => x.i)); sc = p.next; } while (sc);
    expect(shotIds).toEqual(Array.from({ length: 75 }, (_, i) => i));
    const small = notesPage(doc, u1, data, { defaultLang: 'he', limit: 3 });
    expect(small.rows.map((r) => r.i)).toEqual([0, 1, 2]);
    expect(() => notesPage(doc, u1, data, { defaultLang: 'he', cursor: '3.0000000000000000' })).toThrow(UnderstandRefusal);
    const other = pointer(doc, [{ assetId: u1, spans: 75, producer: 'fedcba9876543210' }]);
    other.analyses[u1]!.notes!.data = hash('d');
    expect(() => notesPage(other, u1, data, { defaultLang: 'he', cursor: small.next! })).toThrow(UnderstandRefusal);
    expect(() => notesPage(doc, u2, data, { defaultLang: 'he', cursor: small.next! })).toThrow(UnderstandRefusal);
  });
  it('ONE caption language per row (the other only with both); said only with withSaid; rational times on request = sourceTimeOfFrame; from/to frames', () => {
    const f = fixture();
    let doc = pointer(f.doc, [{ assetId: f.u2, spans: 4 }]);
    doc = structuredClone(doc);
    doc.transcripts[f.u2] = { assetId: f.u2, language: 'he', origin: { kind: 'manual', provider: null, model: null, createdAt: 'x', createdBy: 't' }, segments: [{ id: 's0', start: sec(1), duration: sec(1), text: 'שלום לכולם', original: null, speaker: null, timing: 'word', words: [{ id: 'w0', text: 'שלום', start: sec(1), duration: sec(1, 2), confidence: null }, { id: 'w1', text: 'לכולם', start: sec(6), duration: sec(1, 2), confidence: null }] }] } as never;
    const data = notesData('2', [150, 270]);
    const p = notesPage(doc, f.u2, data, { defaultLang: 'he' });
    expect(p.rows[0]).toEqual({ i: 0, shots: [0, 0], startFrame: 0, endFrame: 150, keys: [75], state: 'described', size: 'wide', caption: 'כפיל בדיקה: תמונה כחולה', captionLang: 'he', tags: ['כחול'], text: ['F1-75'] });
    expect(p).toMatchObject({ assetId: f.u2, rate: R, state: 'described', by: { model: PRODUCER.model, describer: 'TEST-DOUBLE-describer' }, next: null, heuristic: true });
    const both = notesPage(doc, f.u2, data, { defaultLang: 'he', lang: 'en', both: true, withSaid: true, rational: true, from: 100, to: 200 });
    expect(both.rows.map((r) => r.i)).toEqual([0, 1]);
    expect(both.rows[0]).toMatchObject({ caption: 'TEST DOUBLE: a blue picture', captionLang: 'en', captionOther: 'כפיל בדיקה: תמונה כחולה', tags: ['כחול'], said: 'שלום' });
    expect(both.rows[1]!.said).toBe('לכולם');
    const u2a = doc.assets[f.u2]!;
    expect(T.eq(both.rows[1]!.start!, sourceTimeOfFrame(u2a, 150)) && T.eq(both.rows[1]!.end!, sourceTimeOfFrame(u2a, 270))).toBe(true);
    expect(T.eq(both.rows[0]!.start!, sec(1, 2))).toBe(true); // the picture starts 0.5 s late: not T.frameTime(0, rate)
    expect('said' in p.rows[0]! || 'start' in p.rows[0]!).toBe(false);
    // no notes: an honest empty page with the state
    expect(notesPage(f.doc, f.u1, null, { defaultLang: 'he' })).toMatchObject({ rows: [], next: null, by: null, state: 'shots_only' });
    expect(() => notesPage(f.doc, f.au, null, { defaultLang: 'he' })).toThrow(UnderstandRefusal);
    expect(() => notesPage(f.doc, 'ast_none', null, { defaultLang: 'he' })).toThrow(UnderstandRefusal);
  });
  it('get_shots: 3 shots with exact times and each shot\'s first caption (≤ 120); paged; measured false with hint before cuts; captions only for the current cuts', () => {
    const f = fixture();
    const doc = pointer(f.doc, [{ assetId: f.u2, spans: 4 }]);
    const data = notesData('2', [150, 270]);
    const s = shotsPage(doc, f.u2, data, {});
    const u2a = doc.assets[f.u2]!;
    expect(s).toMatchObject({ assetId: f.u2, measured: true, method: 'm', edited: false, rate: R, total: 3, next: null });
    expect(s.shots.map((x) => [x.i, x.startFrame, x.endFrame, x.caption])).toEqual([[0, 0, 150, 'כפיל בדיקה: תמונה כחולה'], [1, 150, 270, 'כפיל בדיקה: תמונה אדומה'], [2, 270, 750, 'כפיל בדיקה: תמונה ירוקה']]);
    expect(T.eq(s.shots[2]!.start, sourceTimeOfFrame(u2a, 270))).toBe(true);
    const p1 = shotsPage(doc, f.u2, data, { limit: 2, lang: 'en' });
    expect([p1.shots.map((x) => x.caption), p1.next !== null]).toEqual([['TEST DOUBLE: a blue picture', 'TEST DOUBLE: a red picture'], true]);
    expect(shotsPage(doc, f.u2, data, { cursor: p1.next! }).shots.map((x) => x.i)).toEqual([2]);
    expect(() => shotsPage(doc, f.u1, data, { cursor: p1.next! })).toThrow(UnderstandRefusal);
    expect(shotsPage(doc, f.u2, { ...data, cuts: cutsDigest([150]) }, {}).shots.every((x) => x.caption === undefined)).toBe(true);
    const bare = tx(createProject({ id: 'q', name: 'q', frameRate: R }), [{ op: 'import_asset', args: { asset: vid('x.mp4', '6') } }]);
    expect(shotsPage(bare.doc, bare.results[0]!.output!.assetId as string, null, {})).toEqual({ assetId: bare.results[0]!.output!.assetId, measured: false, method: null, edited: false, rate: R, total: 0, shots: [], next: null, hint: 'understand_footage' });
    expect(shotsPage(doc, f.ph, null, {})).toMatchObject({ measured: false, total: 0, rate: null });
  });
});
