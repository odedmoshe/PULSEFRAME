/**
 * The read side of «מה יש בקליפ» (wave 8 `understand`; contract.ts UnderstandView). Signatures from the lead's pre-pass; BUILDER W1 wrote
 * the bodies over core understand.ts (shotsPage, notesPage, notesFor) and notesDb.ts:
 * - which notes apply to an asset: core notesFor (own pointer or the nearest time-preserving source's), read by (content hash of the
 *   pointer's asset, pointer.producer) and shown ONLY when the stored digest equals pointer.data (another digest = no notes, never shown);
 * - 404 asset_not_found / 409 no_picture / 400 invalid_cursor from UNDERSTAND_API (core UnderstandRefusal → understandError);
 * - notes are given to every credential (decision 6): nothing here looks at who asks.
 * A parsed notes text is kept in memory by its digest (a few dozen files), so a search does not parse every file again.
 */
import type Database from 'better-sqlite3';
import { isPictureAsset, notesFor, notesPage, shotsPage, UnderstandNotBuilt, UnderstandRefusal, type FootageNotesData, type ProjectDocument } from '@pulseframe/core';
import { understandError, type UnderstandView } from './contract.ts';
import { getNotes, notesRows } from './notesDb.ts';

const CACHE_FILES = 64;
const caches = new WeakMap<Database.Database, Map<string, FootageNotesData>>();
/** The notes a pointer names, or null: read by (hash, producer), kept only when the stored digest is the pointer's. */
function readNotes(db: Database.Database, contentHash: string, producer: string, digest: string): FootageNotesData | null {
  let cache = caches.get(db);
  if (!cache) { cache = new Map(); caches.set(db, cache); }
  const row = notesRows(db, contentHash).find((r) => r.producer === producer);
  if (!row || row.digest !== digest) return null;
  const hit = cache.get(digest);
  if (hit) { cache.delete(digest); cache.set(digest, hit); return hit; }
  const r = getNotes(db, contentHash, producer);
  if (!r || r.digest !== digest) return null;
  cache.set(digest, r.data);
  while (cache.size > CACHE_FILES) cache.delete(cache.keys().next().value!);
  return r.data;
}
/** The notes that apply to an asset of the document (own or a time-preserving source's), or null. */
export function notesOfAsset(db: Database.Database, doc: ProjectDocument, assetId: string): FootageNotesData | null {
  const n = notesFor(doc, assetId);
  if (!n) return null;
  const owner = doc.assets[n.assetId]!;
  return readNotes(db, owner.contentHash, n.pointer.producer, n.pointer.data);
}
function answered<R>(fn: () => R): R {
  try { return fn(); } catch (e) {
    if (e instanceof UnderstandRefusal) throw understandError(e.key);
    if (e instanceof UnderstandNotBuilt) throw understandError('notBuilt');
    throw e;
  }
}
function pictureCheck(doc: ProjectDocument, assetId: string): void {
  const asset = Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId] : undefined;
  if (!asset) throw understandError('assetNotFound');
  if (!isPictureAsset(asset)) throw understandError('noPicture');
}

/** The view over this database. */
export function createUnderstandView(db: Database.Database): UnderstandView {
  return {
    shots: (doc, assetId, q) => answered(() => { pictureCheck(doc, assetId); return shotsPage(doc, assetId, notesOfAsset(db, doc, assetId), q); }),
    notes: (doc, assetId, q, defaultLang) => answered(() => { pictureCheck(doc, assetId); return notesPage(doc, assetId, notesOfAsset(db, doc, assetId), { ...q, defaultLang }); }),
  };
}
/**
 * The notes of the document's picture assets, by asset id (the search section «לפי מה שתואר», search/answer.ts; search/runtime.ts
 * passes it in PictureContext.notes). Only notes a pointer names and whose digest matches; a copy that keeps its source's timing gets
 * the source's notes (core searchNotes moves their times onto the copy's clock).
 */
export function notesMapFor(db: Database.Database, doc: ProjectDocument): ReadonlyMap<string, FootageNotesData> {
  const out = new Map<string, FootageNotesData>();
  for (const id of Object.keys(doc.assets).sort()) {
    if (!isPictureAsset(doc.assets[id]!)) continue;
    const data = notesOfAsset(db, doc, id);
    if (data) out.set(id, data);
  }
  return out;
}
