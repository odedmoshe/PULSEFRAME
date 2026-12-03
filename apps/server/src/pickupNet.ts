/**
 * The pure parts of the phone pickup door (ADR-0035; pickupContracts.ts §5, §6, §11): range parsing, the covered-interval set,
 * the file name and its Content-Disposition, and which job file may go. Nothing here does I/O except pickupFileOf (one
 * fs.statSync of the path exportFile.ts exportFilePath gives) and nothing here ever sees a secret. No path here is ever built
 * from a request (a unit test greps pickup*.ts for it).
 */
import { WINDOWS_RESERVED_NAME } from '@pulseframe/core';
import fs from 'node:fs';
import { PICKUP_NAME_MAX_CHARS, PICKUP_SENDABLE_MIME, type PickupNotSendableReason, type PickupSendableMime } from '@pulseframe/core';
import { exportFilePath } from './exportFile.ts';
import type { JobRow, Store } from './store.ts';

/** pickupContracts.ts §5: null = ignore the header (send the whole file); 'unsatisfiable' = 416; else the inclusive byte range. */
export type PickupRange = null | 'unsatisfiable' | { start: number; end: number };
const RANGE = /^bytes=(\d{1,15})?-(\d{1,15})?$/;
export function parseRange(header: string | undefined, size: number, maxHeaderBytes: number): PickupRange {
  if (typeof header !== 'string' || header.length > maxHeaderBytes) return null;
  const m = RANGE.exec(header);
  if (!m) return null;
  const a = m[1] === undefined ? null : Number(m[1]);
  const b = m[2] === undefined ? null : Number(m[2]);
  if (a === null && b === null) return null; // `bytes=-`
  if (a === null) {
    // suffix: the last b bytes
    if (b === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - b!), end: size - 1 };
  }
  if (b !== null && a > b) return null; // invalid: ignored (RFC 9110)
  if (a >= size) return 'unsatisfiable';
  return { start: a, end: b === null ? size - 1 : Math.min(b, size - 1) };
}

/** encodeURIComponent with ' ( ) * ! encoded too (RFC 8187 attr-char; C4). */
export function rfc8187(s: string): string {
  return encodeURIComponent(s).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// C0, DEL, C1, the Arabic letter mark, LRM/RLM, the embeddings and overrides, the isolates, and the characters a file system refuses
const REMOVED = /[\u0000-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩/\\:*?"<>|]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const trimTail = (s: string) => s.replace(/[. ]+$/u, '');
/** pickupContracts.ts §11: the cleaned, cut name WITHOUT the extension ('pulseframe' when nothing is left). */
export function pickupFileName(name: string, detail: string | null): string {
  const raw = detail ? `${name} - ${detail}` : name;
  const clean = trimTail(raw.replace(REMOVED, '').replace(LONE_SURROGATE, '�').replace(/\s+/g, ' ').trim());
  let cut = '';
  for (const cp of clean) {
    if (cut.length + cp.length > PICKUP_NAME_MAX_CHARS) break;
    cut += cp;
  }
  cut = trimTail(cut);
  if (cut === '') return 'pulseframe';
  // a Windows device name (CON, NUL, COM1 … also as CON.mp4) cannot be saved there: the one rule's list (core safeFileName.ts)
  return WINDOWS_RESERVED_NAME.test((cut.split('.')[0] ?? '').trimEnd()) ? `_${cut}` : cut;
}
/** `attachment; filename="pulseframe-<date>.<ext>"; filename*=UTF-8''<rfc8187(`${name}.${ext}`)>` (date YYYY-MM-DD). */
export function contentDisposition(name: string, ext: string, date: string): string {
  return `attachment; filename="pulseframe-${date}.${ext}"; filename*=UTF-8''${rfc8187(`${name}.${ext}`)}`;
}
/** YYYY-MM-DD of an ISO instant in an IANA zone. */
export function dateIn(iso: string, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${v('year')}-${v('month')}-${v('day')}`;
}

/** The covered byte set of one device (§6): disjoint half-open intervals, merged, at most `maxIntervals`. */
export interface Coverage { add(start: number, endExclusive: number): void; complete(size: number): boolean; readonly intervals: readonly (readonly [number, number])[] }
export function createCoverage(maxIntervals = 64): Coverage {
  let list: [number, number][] = [];
  return {
    get intervals() { return list; },
    add(start, end) {
      if (!(end > start)) return;
      const next: [number, number][] = [];
      let s = start, e = end, placed = false;
      for (const [a, b] of list) {
        if (b < s) next.push([a, b]);
        else if (a > e) { if (!placed) { next.push([s, e]); placed = true; } next.push([a, b]); }
        else { s = Math.min(s, a); e = Math.max(e, b); }
      }
      if (!placed) next.push([s, e]);
      next.sort((x, y) => x[0] - y[0]);
      if (next.length > maxIntervals) return; // past the cap a range is served but not counted (can only under-report)
      list = next;
    },
    complete(size) { return size > 0 && list.length === 1 && list[0]![0] === 0 && list[0]![1] >= size; },
  };
}

/** What a link sends: the facts the claim answer and the file answer need. `path` comes from exportFile.ts exportFilePath only. */
export interface PickupFile {
  jobId: string; projectId: string; path: string; mimeType: PickupSendableMime; ext: string; bytes: number;
  /** job.input.snapshot.name and the variant's or sequence's name (or null). */
  name: string; detail: string | null;
  seconds: number | null; width: number | null; height: number | null;
  /** job.updatedAt (the finish), for the ASCII filename's date in cfg.homeZone. */
  finishedAt: string;
  /** The file's mtime in ms (Last-Modified). */
  mtimeMs: number;
}
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
/** pickupContracts.ts §10 "Sendable": the file of a job, or why it cannot go. Re-run on every claim and byte request. */
export function pickupFileOf(store: Pick<Store, 'outDir'>, job: JobRow): PickupFile | { reason: PickupNotSendableReason } {
  if (job.type !== 'export') return { reason: 'not_an_export' };
  if (job.status !== 'succeeded') return { reason: 'not_finished' };
  const file = exportFilePath(store, job);
  if (file === null) return { reason: 'browser_route' };
  const out = job.output as { mimeType?: unknown; bytes?: unknown; manifest?: { output?: { width?: unknown; height?: unknown; frames?: unknown; frameRate?: { num?: unknown; den?: unknown } } } };
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return { reason: 'file_missing' }; }
  if (!st.isFile() || st.size !== out.bytes) return { reason: 'file_missing' };
  const mimeType = out.mimeType;
  if (typeof mimeType !== 'string' || !(PICKUP_SENDABLE_MIME as readonly string[]).includes(mimeType)) return { reason: 'type_not_sendable' };
  const dot = file.lastIndexOf('.');
  const ext = dot > file.length - 6 && dot >= 0 ? file.slice(dot + 1).toLowerCase() : '';
  if (!/^[a-z0-9]{2,4}$/.test(ext)) return { reason: 'type_not_sendable' };
  const snapshot = (job.input?.snapshot ?? {}) as { name?: unknown; variants?: Record<string, { name?: unknown }> };
  const variantId = job.input?.manifest?.options?.variantId;
  const vName = typeof variantId === 'string' ? snapshot.variants?.[variantId]?.name : undefined;
  const o = out.manifest?.output;
  const frames = int(o?.frames), num = int(o?.frameRate?.num), den = int(o?.frameRate?.den);
  const picture = mimeType.startsWith('image/') && mimeType !== 'image/gif';
  return {
    jobId: job.id, projectId: job.projectId, path: file, mimeType: mimeType as PickupSendableMime, ext, bytes: st.size,
    name: typeof snapshot.name === 'string' ? snapshot.name : '', detail: typeof vName === 'string' && vName !== '' ? vName : null,
    seconds: !picture && frames !== null && num !== null && den !== null ? Math.floor((frames * den) / num) : null,
    width: int(o?.width), height: int(o?.height), finishedAt: job.updatedAt, mtimeMs: st.mtimeMs,
  };
}
