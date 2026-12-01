/**
 * The pure parts of the phone pickup door (ADR-0035; pickupContracts.ts §5, §6, §11): range parsing, the covered-interval set,
 * the file name and its Content-Disposition, and which job file may go. BUILDER W1 owns this file after the pre-pass and replaces
 * every stub below with the rule its comment and pickupContracts.ts state (the cases there are W1's unit tests' rows).
 * Nothing here does I/O except pickupFileOf (one fs.statSync of the path exportFile.ts exportFilePath gives) and nothing here
 * ever sees a secret. No path here is ever built from a request (a unit test greps pickup*.ts for it).
 */
import type { PickupNotSendableReason, PickupSendableMime } from '@pulseframe/core';
import type { JobRow, Store } from './store.ts';

/** A stub of this pre-pass that W1 has not replaced yet. */
export class PickupNotBuiltError extends Error {
  readonly code = 'pickup_not_built';
  constructor(what: string) { super(`${what} is not built yet (wave 8 pickup pre-pass)`); this.name = 'PickupNotBuiltError'; }
}
const notBuilt = (what: string): never => { throw new PickupNotBuiltError(what); };

/** pickupContracts.ts §5: null = ignore the header (send the whole file); 'unsatisfiable' = 416; else the inclusive byte range. */
export type PickupRange = null | 'unsatisfiable' | { start: number; end: number };
export function parseRange(header: string | undefined, size: number, maxHeaderBytes: number): PickupRange { void header; void size; void maxHeaderBytes; return notBuilt('parseRange'); }
/** encodeURIComponent with ' ( ) * ! encoded too (RFC 8187 attr-char; C4). */
export function rfc8187(s: string): string { void s; return notBuilt('rfc8187'); }
/** pickupContracts.ts §11: the cleaned, cut name WITHOUT the extension ('pulseframe' when nothing is left). */
export function pickupFileName(name: string, detail: string | null): string { void name; void detail; return notBuilt('pickupFileName'); }
/** `attachment; filename="pulseframe-<date>.<ext>"; filename*=UTF-8''<rfc8187(`${name}.${ext}`)>` (date YYYY-MM-DD). */
export function contentDisposition(name: string, ext: string, date: string): string { void name; void ext; void date; return notBuilt('contentDisposition'); }
/** The covered byte set of one device (§6): disjoint half-open intervals, merged, at most `maxIntervals`. */
export interface Coverage { add(start: number, endExclusive: number): void; complete(size: number): boolean; readonly intervals: readonly (readonly [number, number])[] }
export function createCoverage(maxIntervals = 64): Coverage { void maxIntervals; return notBuilt('createCoverage'); }

/** What a link sends: the facts the claim answer and the file answer need. `path` comes from exportFile.ts exportFilePath only. */
export interface PickupFile {
  jobId: string; projectId: string; path: string; mimeType: PickupSendableMime; ext: string; bytes: number;
  /** job.input.snapshot.name and the variant's or sequence's name (or null). */
  name: string; detail: string | null;
  seconds: number | null; width: number | null; height: number | null;
  /** job.updatedAt (the finish), for the ASCII filename's date in cfg.homeZone. */
  finishedAt: string;
}
/** pickupContracts.ts §10 "Sendable": the file of a job, or why it cannot go. Re-run on every claim and byte request. */
export function pickupFileOf(store: Pick<Store, 'outDir'>, job: JobRow): PickupFile | { reason: PickupNotSendableReason } { void store; void job; return notBuilt('pickupFileOf'); }
