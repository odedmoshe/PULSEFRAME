/**
 * Fuzz of the internal op apply_timeline_import through the real store (wave 8 interchange; ops-fuzz.gen.ts genTimelineImport), mixed
 * with the shared random public operations, committed as the import route commits it (allowInternal, the caller's actor). Until W1
 * builds the body (TIMELINE_IMPORT_OP_BUILT) every call must refuse with the typed not-built refusal and change nothing. Once built the
 * oracles are final: an accepted call leaves a VALID document (a failing clip, transition, crossfade, link or marker is skipped, never
 * written half — C10) with exactly one new sequence whose clip count equals the keys placed (clipIds) and none of output.skipped; a
 * refusal is ix_empty or MAX_SEQUENCES and changes nothing; undoing by its transaction id restores the document exactly, redo gives it back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { creativeProjection, TIMELINE_IMPORT_OP_BUILT, TIMELINE_IMPORT_REFUSALS, validateProject, type ApplyTimelineImportOutput, type OpCall } from '@pulseframe/core';
import { ApiError, Store } from '../../../apps/server/src/store.ts';
import { createFuzz } from './ops-fuzz.gen.ts';

const SEEDS = Math.max(1, Number(process.env.PF_INTERCHANGE_FUZZ_SEEDS ?? 6));
const REASONS = new Set<string>(Object.values(TIMELINE_IMPORT_REFUSALS).map((r) => r.reason));
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('apply_timeline_import fuzz', () => {
  it('accepted calls leave a valid document with one new sequence and undo exactly; refusals are typed and change nothing', () => {
    let accepted = 0, refused = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-ixfuzz-')); dirs.push(dir);
      const s = new Store(dir);
      try {
        const fz = createFuzz(seed + 9400);
        const pid = s.createProject({ name: 'fuzz', width: 640, height: 360, frameRate: fz.rate }).doc.id;
        s.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: fz.importOps });
        s.commit({ projectId: pid, actor: 'system', ops: fz.setup(s.getProject(pid).doc) });
        for (let step = 0; step < 20; step++) {
          const doc = s.getProject(pid).doc;
          const ours = step % 2 === 0;
          const call: OpCall = ours ? fz.genTimelineImport(doc) : fz.gen(doc);
          const before = creativeProjection(doc);
          type Tx = { transactionId: string | null; results?: { output?: unknown }[] };
          let tx: Tx | null = null;
          try { tx = s.commit({ projectId: pid, actor: ours ? 'user:local' : 'agent:fuzz', allowInternal: ours, ops: [call] }) as unknown as Tx; } catch (e) {
            if (!(e instanceof ApiError)) throw e;
            if (ours) {
              refused++;
              if (!TIMELINE_IMPORT_OP_BUILT) expect(e.details?.reason, e.message).toBe('interchange_not_built');
              else expect(REASONS.has(String(e.details?.reason)) || e.code === 'invalid_args', `${e.code}: ${e.message}`).toBe(true);
            }
            expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
            continue;
          }
          if (!ours) continue;
          expect(TIMELINE_IMPORT_OP_BUILT, 'accepted while the body is not built').toBe(true);
          accepted++;
          const after = s.getProject(pid).doc;
          expect(validateProject(after)).toEqual([]);
          const out = tx!.results?.[0]?.output as ApplyTimelineImportOutput;
          expect(Object.keys(after.sequences).filter((id) => !(id in doc.sequences))).toEqual([out.sequenceId]);
          const clips = after.sequences[out.sequenceId]!.tracks.flatMap((t) => t.clips);
          expect(clips.length).toBe(Object.keys(out.clipIds).length);
          for (const k of out.skipped) expect(out.clipIds[k.key], k.key).toBeUndefined();
          const u = s.undo(pid, 'user:local', 'undo', tx!.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
          s.undo(pid, 'user:local', 'redo', u.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(creativeProjection(after));
        }
        // one empty import per seed, drawn from no random number (integration 2026-12-02: the behind rows of the shared generator moved
        // its stream, and the ~1 % of empty imports `genTimelineImport` draws no longer fell in the 60 calls): typed ix_empty, nothing changed
        if (TIMELINE_IMPORT_OP_BUILT) {
          const before = creativeProjection(s.getProject(pid).doc);
          let reason: unknown = null;
          try { s.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'apply_timeline_import', args: { name: 'empty', fileName: 'fuzz.otio', tracks: [], markers: [], steps: ['fuzz empty import'] } }] }); } catch (e) { if (!(e instanceof ApiError)) throw e; reason = e.details?.reason; refused++; }
          expect(reason).toBe(TIMELINE_IMPORT_REFUSALS.empty.reason);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
        }
      } finally { s.close(); }
    }
    if (TIMELINE_IMPORT_OP_BUILT) expect(accepted).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  }, 60_000);
});
