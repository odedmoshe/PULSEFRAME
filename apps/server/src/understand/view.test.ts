/**
 * The read side of «מה יש בקליפ» (W1): understand/view.ts over the footage_notes table and the notes section of search/answer.ts.
 * Notes are shown only when the stored digest is the pointer's; the refusals come from UNDERSTAND_API; the notes section reaches the
 * owner and an agent alike (decision 6, C8) in guarded and open mode. SYNTHETIC: an in-memory database and notes labelled TEST DOUBLE.
 */
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, cutsDigest, FootageNotesDataSchema, sourceTimeOfFrame, understandSpans, type FootageNotesData, type ProjectDocument } from '@pulseframe/core';
import type { Principal } from '../governance.ts';
import { CORE, footageAnswer, type PictureContext } from '../search/answer.ts';
import { ApiError } from '../store.ts';
import { putNotes } from './notesDb.ts';
import { createUnderstandView, notesMapFor } from './view.ts';

const R = { num: 30, den: 1 };
const prov = { origin: 'upload' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const PRODUCER = { id: '0123456789abcdef', describer: 'TEST-DOUBLE-describer' as const, providerId: 'test-double', model: 'TEST-DOUBLE-describer/1', modelFile: null, prompt: 'pf-describe/1' as const, longSide: 768, density: 10, framesPerSpan: 1, minSpanSeconds: 2 };
let seed = 0;
const tx = (doc: ProjectDocument, ops: unknown[]) => applyTransaction(doc, ops as never, { idSeed: `uv${seed++}_`, actor: 'server:understand', allowInternal: true });
const vid = (name: string, c: string) => ({ kind: 'video' as const, name, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.frameTime(750, R), video: { width: 64, height: 36, frameRate: R, codec: 'h264', rotation: 0, frameCount: 750, startTime: T.rt(1, 2) }, provenance: prov });

function setup() {
  const db = new Database(':memory:');
  const r = tx(createProject({ id: 'p', name: 'p', frameRate: R }), [
    { op: 'import_asset', args: { asset: vid('U2.mp4', '1') } }, { op: 'import_asset', args: { asset: vid('other.mp4', '2') } },
    { op: 'import_asset', args: { asset: { kind: 'audio', name: 'a.wav', contentHash: `sha256:${'4'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(5, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov } } },
  ]);
  const [u, o, au] = r.results.map((x) => x.output!.assetId as string) as [string, string, string];
  const asset = r.doc.assets[u]!;
  let doc = tx(r.doc, [{ op: 'attach_analysis', args: { assetId: u, kind: 'scenes', method: 'm', params: {}, createdAt: 'x', times: [sourceTimeOfFrame(asset, 150), sourceTimeOfFrame(asset, 270)] } }]).doc;
  const { spans } = understandSpans([150, 270], 750, R, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 1 });
  const data: FootageNotesData = FootageNotesDataSchema.parse({ format: 1, contentHash: asset.contentHash, producer: PRODUCER, rate: R, frameCount: 750, cuts: cutsDigest([150, 270]),
    spans: spans.map((s, i) => ({ ...s, state: 'described', caption: { he: i === 0 ? 'כפיל בדיקה: תמונה כחולה' : 'כפיל בדיקה: תמונה ירוקה', en: 'TEST DOUBLE' }, text: [`F1-${s.keys[0]}`] })) });
  const { digest } = putNotes(db, data);
  doc = tx(doc, [{ op: 'attach_footage_notes', args: { method: 'TEST-DOUBLE', createdAt: '2026-11-26T12:00:00Z', items: [{ assetId: u, producer: PRODUCER.id, model: PRODUCER.model, data: digest, spans: 4, described: 4, failed: 0 }] } }]).doc;
  return { db, doc, u, o, au, data, digest };
}
const code = (fn: () => unknown) => { try { fn(); return 'answered'; } catch (e) { return e instanceof ApiError ? `${e.status} ${e.code}` : String(e); } };

describe('understand view (W1)', () => {
  it('shots and notes of a file with notes; refusals 404 / 409 / 400 from UNDERSTAND_API', () => {
    const { db, doc, u, au } = setup();
    const view = createUnderstandView(db);
    const shots = view.shots(doc, u, {});
    expect([shots.measured, shots.total, shots.shots.map((s) => s.caption)]).toEqual([true, 3, ['כפיל בדיקה: תמונה כחולה', 'כפיל בדיקה: תמונה ירוקה', 'כפיל בדיקה: תמונה ירוקה']]);
    const notes = view.notes(doc, u, { limit: 2, rational: true }, 'he');
    expect(notes.rows.map((r) => [r.startFrame, r.endFrame, r.captionLang])).toEqual([[0, 150, 'he'], [150, 270, 'he']]);
    expect(T.eq(notes.rows[0]!.start!, T.rt(1, 2))).toBe(true);
    expect(code(() => view.notes(doc, 'ast_none', {}, 'he'))).toBe('404 asset_not_found');
    expect(code(() => view.shots(doc, au, {}))).toBe('409 no_picture');
    expect(code(() => view.notes(doc, u, { cursor: '1.0000000000000000' }, 'he'))).toBe('400 invalid_cursor');
    expect(view.notes(doc, u, { cursor: notes.next! }, 'he').rows.map((r) => r.i)).toEqual([2, 3]);
  });
  it('notes are shown only when the stored digest is the pointer\'s; notesMapFor holds every picture file with matching notes', () => {
    const { db, doc, u, o, data } = setup();
    expect([...notesMapFor(db, doc).keys()]).toEqual([u]);
    const view = createUnderstandView(db);
    // the table now holds other notes for the same file and producer: the pointer's digest no longer matches
    putNotes(db, { ...data, spans: data.spans.map((s) => ({ ...s, caption: { en: 'TEST DOUBLE: replaced' } })) });
    expect(notesMapFor(db, doc).size).toBe(0);
    expect(view.notes(doc, u, {}, 'he')).toMatchObject({ rows: [], by: null, state: 'shots_only' });
    expect(view.shots(doc, o, {})).toMatchObject({ measured: false, hint: 'understand_footage' });
  });
  it('the search section reaches the owner and an agent alike, in guarded and open mode, with notesState (C8)', async () => {
    const { db, doc, u } = setup();
    const ctx: PictureContext = { core: CORE, setup: async () => ({ code: 'engine_not_configured', detail: 'test' }), embedder: () => null, index: () => null, scanOpen: () => false, notes: (d) => notesMapFor(db, d) };
    const who: Principal[] = [
      { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] },
      { actor: 'agent', kind: 'agent', scopes: ['observe', 'edit'] },
      { actor: 'agent', kind: 'agent', scopes: ['observe'], open: true },
    ];
    for (const p of who) {
      const a = await footageAnswer(ctx, p, 'p', doc, { query: 'כחולה', picture: false }, new AbortController().signal);
      expect({ actor: p.actor, open: !!p.open, notes: a.notes, notesState: a.notesState }).toEqual({ actor: p.actor, open: !!p.open, notesState: 'partly',
        notes: [{ assetId: u, start: T.normalize(T.rt(1, 2)), end: T.normalize(T.rt(330, 60)), sources: ['seen'], snippet: 'כפיל בדיקה: תמונה כחולה', by: PRODUCER.model }] });
    }
    // a build without the notes search: the section is left out, never a 500
    const off: PictureContext = { ...ctx, notes: () => { throw new ApiError(501, 'understand_not_built', 'x'); } };
    const a = await footageAnswer(off, who[1]!, 'p', doc, { query: 'כחולה' }, new AbortController().signal);
    expect('notes' in a || 'notesState' in a).toBe(false);
  });
});
