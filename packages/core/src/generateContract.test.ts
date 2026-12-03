/**
 * «יצירה» core contract (wave 8 generate, lead pre-pass): the record and its validation rule (verify C7), the complete pure functions
 * (estimateCents, sentLine from attachments — C5 —, priceStale, generatedOrigins, the ledger id), and apply_generation through the
 * shared apply body (place = one undo; library only; replace a picture clip; a picture for a sound clip refused gen_then_kind;
 * both place and replace refused gen_one_then; no record refused gen_no_record). Fixtures are hand-built assets with hand-written
 * generation records (labelled: no service was called).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, creativeProjection, diffEntities, estimateCents, findClip, GEN_LIMITS, GENERATE_OP, GenerateRequestBodySchema, generatedOrigins,
  GenerationRecordSchema, generationLedgerId, getOp, LEARN, OpError, priceStale, restoreEntities, sentLine, validateProject, type OpCall, type ProjectDocument,
} from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const hash = (c: string) => `sha256:${c.repeat(64)}`;
const record = (sha: string, over: Record<string, unknown> = {}) => ({
  v: 1, jobId: 'job_g', service: 'gemini', model: 'gemini-3.1-flash-image', task: 'image', prompt: 'צלחת שקשוקה על שולחן עץ', params: { size: '2048x2048' },
  sent: [], candidate: { index: 1, of: 2 }, cost: { estimatedCents: 12, actualCents: null, basis: 'price-table' }, watermark: 'synthid',
  terms: ['gemini.synthid'], providerRequestId: null, wireStatus: 'documented-unverified', requestedAt: '2026-12-02T00:00:00Z', finishedAt: '2026-12-02T00:00:09Z', sha256: sha, ...over,
});
const picture = (c: string, rec: Record<string, unknown> | null = record(hash(c))) => ({ kind: 'image', name: `gen-${c}.png`, contentHash: hash(c), byteSize: 1, container: 'png', mimeType: 'image/png', duration: f(0),
  image: { width: 2048, height: 2048, codec: 'png', hasAlpha: false }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:10Z', importedBy: 'user:local', ...(rec ? { generation: rec } : {}) } });
const tone = { kind: 'audio', name: 'tone.wav', contentHash: hash('a'), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: f(90), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'fixture', importedAt: 'x', importedBy: 'test' } };
const still = { ...picture('b', null), provenance: { origin: 'fixture', importedAt: 'x', importedBy: 'test' } };

let seedN = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `g${seedN++}_`, actor: 'user:local', allowInternal: true });
const call = (args: Record<string, unknown>): OpCall => ({ op: GENERATE_OP, args });
const out = (r: ReturnType<typeof tx>, i = 0) => r.results[i]!.output as Record<string, any>;
const undoOf = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
const refusal = (doc: ProjectDocument, ops: OpCall[]): OpError => { try { tx(doc, ops); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('accepted'); };

describe('the generation record (verify C7)', () => {
  it('parses; service is a plain string (C7c); candidate index below of', () => {
    expect(GenerationRecordSchema.safeParse(record(hash('c'))).success).toBe(true);
    expect(GenerationRecordSchema.safeParse(record(hash('c'), { service: 'a-later-service' })).success).toBe(true);
    expect(GenerationRecordSchema.safeParse(record(hash('c'), { candidate: { index: 2, of: 2 } })).success).toBe(false);
  });
  it('generation_provenance: origin, original bytes, exclusivity, kind', () => {
    const d0 = createProject({ id: 'p', name: 'p', frameRate: R });
    const ok = tx(d0, [call({ asset: picture('c') })]).doc;
    expect(validateProject(ok)).toEqual([]);
    const codes = (asset: unknown) => { const d = structuredClone(ok); const id = Object.keys(d.assets)[0]!; d.assets[id] = { ...(asset as object), id } as never; return validateProject(d).filter((i) => i.code === 'generation_provenance').length; };
    expect(codes({ ...picture('c'), provenance: { ...picture('c').provenance, origin: 'upload' } })).toBe(1);
    expect(codes(picture('c', record(hash('d'))))).toBe(1);
    expect(codes({ ...picture('c'), provenance: { ...picture('c').provenance, upload: { method: 'file' } } })).toBeGreaterThanOrEqual(1);
    expect(codes(picture('c', record(hash('c'), { task: 'speech' })))).toBe(1);
  });
});

describe('pure functions (complete)', () => {
  it('estimateCents: ceil per candidate, exact integers; unknown price → null', () => {
    expect(estimateCents({ usd: 0.0504 }, 1, 2)).toBe(12); // plan check 2: 2 × ceil(5.04)
    expect(estimateCents({ usd: 0.113 }, 1, 1)).toBe(12);
    expect(estimateCents({ usd: 0.05 }, 1, 4)).toBe(20);
    expect(estimateCents({ usd: null }, 1, 2)).toBeNull();
    expect(estimateCents(null, 1, 2)).toBeNull();
  });
  it('sentLine is built from the attachments (C5), not the intent', () => {
    const g = { he: 'Google', en: 'Google' };
    expect(sentLine(g, [])).toEqual({ he: 'נשלח ל־Google: הטקסט בלבד', en: 'Sent to Google: the words only' });
    expect(sentLine(g, [{ assetId: 'ast_1', what: 'picture' }], { ast_1: 'חוף' })).toEqual({ he: 'נשלח ל־Google: הטקסט ותמונה אחת מהפרויקט ("חוף")', en: 'Sent to Google: the words and one picture from the project ("חוף")' });
    expect(sentLine(g, [{ assetId: 'a', what: 'picture' }, { assetId: 'b', what: 'picture' }]).en).toBe('Sent to Google: the words and 2 pictures from the project ("a", "b")');
  });
  it('priceStale after 30 days; the ledger id never equals the job id', () => {
    expect(priceStale('2026-11-26', new Date('2026-12-02'))).toBe(false);
    expect(priceStale('2026-10-01', new Date('2026-12-02'))).toBe(true);
    expect(generationLedgerId('job_x', 1)).toBe('job_x:gen1');
    expect(GEN_LIMITS.defaultPerRequestCents).toBe(100);
    expect(GEN_LIMITS.defaultMonthlyCents).toBe(500);
  });
  it('the request body: v1 tasks only; image-edit names its picture', () => {
    expect(GenerateRequestBodySchema.safeParse({ service: 'gemini', task: 'image', prompt: 'x' }).success).toBe(true);
    expect(GenerateRequestBodySchema.safeParse({ service: 'gemini', task: 'video', prompt: 'x' }).success).toBe(false);
    expect(GenerateRequestBodySchema.safeParse({ service: 'gemini', task: 'image-edit', prompt: 'x' }).success).toBe(false);
    expect(GenerateRequestBodySchema.safeParse({ service: 'gemini', task: 'image-edit', prompt: 'x', inputAssetId: 'ast_1' }).success).toBe(true);
  });
});

describe('apply_generation (internal; complete body over applyMediaResult)', () => {
  it('is registered internal and not learnable', () => {
    expect(getOp(GENERATE_OP)?.internal).toBe(true);
    expect(LEARN[GENERATE_OP]).toEqual({ learn: 'no', why: 'internal' });
  });
  it('place: a new picture track and a clip; the record is kept; one undo removes all of it; generatedOrigins names it', () => {
    const d0 = createProject({ id: 'p', name: 'p', frameRate: R });
    const r = tx(d0, [call({ asset: picture('c'), place: { start: f(15), duration: f(90) } })]);
    const o = out(r);
    expect(findClip(r.doc, o.clipId)!.track.kind).toBe('video');
    expect(r.doc.assets[o.assetId]!.provenance.generation!.prompt).toBe('צלחת שקשוקה על שולחן עץ');
    expect(validateProject(r.doc)).toEqual([]);
    expect(creativeProjection(undoOf(d0, r.doc))).toBe(creativeProjection(d0));
    expect(generatedOrigins(r.doc)).toEqual([{ service: 'gemini', model: 'gemini-3.1-flash-image', assetIds: [o.assetId] }]);
  });
  it('library only; replace a picture clip; refusals', () => {
    let r = tx(createProject({ id: 'p', name: 'p', frameRate: R }), [{ op: 'import_asset', args: { asset: still } }, { op: 'import_asset', args: { asset: tone } }]);
    const [stillId, toneId] = [out(r).assetId as string, out(r, 1).assetId as string];
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: stillId, start: f(0), duration: f(60) } }, { op: 'add_clip', args: { assetId: toneId, start: f(0), duration: f(60) } }]);
    const [picClip, soundClip] = [out(r).clipId as string, out(r, 1).clipId as string];
    const lib = tx(r.doc, [call({ asset: picture('c') })]);
    expect(out(lib).clipId).toBeUndefined();
    const rep = tx(r.doc, [call({ asset: picture('c'), replaceClipId: picClip })]);
    expect(out(rep).replacedClipIds).toEqual([picClip]);
    expect(refusal(r.doc, [call({ asset: picture('c'), replaceClipId: soundClip })]).details.why).toBe('gen_then_kind');
    expect(refusal(r.doc, [call({ asset: picture('c'), place: { start: f(0) }, replaceClipId: picClip })]).details.why).toBe('gen_one_then');
    expect(refusal(r.doc, [call({ asset: picture('c', null) })]).details.why).toBe('gen_no_record');
  });
});
