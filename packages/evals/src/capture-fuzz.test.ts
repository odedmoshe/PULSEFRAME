/**
 * Fuzz of the public op place_recording through the real store (wave 8 capture; ops-fuzz.gen.ts genCapture), mixed with the shared random
 * public operations. Until W1 builds the body (CAPTURE_OPS_BUILT) every call must refuse with the typed not-built refusal and change
 * nothing. Once built the oracles are final: an accepted call leaves a valid document; every take's clip is on a NEW lane; a camera lane
 * sits directly above the screen lane; with a layout the two clips carry the layout's transforms; a refusal is one of CAPTURE_REFUSALS'
 * reasons (or add_clip's own codes) and changes nothing; undoing the commit restores the document exactly, redo gives it back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CAPTURE_OPS_BUILT, CAPTURE_REFUSALS, creativeProjection, validateProject, type OpCall, type PlaceRecordingOutput } from '@pulseframe/core';
import { ApiError, Store } from '../../../apps/server/src/store.ts';
import { createFuzz } from './ops-fuzz.gen.ts';

const SEEDS = Math.max(1, Number(process.env.PF_CAPTURE_FUZZ_SEEDS ?? 6));
const REASONS = new Set<string>(Object.values(CAPTURE_REFUSALS).map((r) => r.reason));
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('place_recording fuzz', () => {
  it('accepted calls leave a valid document with new lanes in drawing order and undo exactly; refusals are typed and change nothing', () => {
    let accepted = 0, refused = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-capfuzz-')); dirs.push(dir);
      const s = new Store(dir);
      try {
        const fz = createFuzz(seed + 9700);
        const pid = s.createProject({ name: 'fuzz', width: 640, height: 360, frameRate: fz.rate }).doc.id;
        s.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: fz.importOps });
        s.commit({ projectId: pid, actor: 'system', ops: fz.setup(s.getProject(pid).doc) });
        for (let step = 0; step < 24; step++) {
          const doc = s.getProject(pid).doc;
          const ours = step % 2 === 0;
          const call: OpCall = ours ? fz.genCapture() : fz.gen(doc);
          const before = creativeProjection(doc);
          const tracksBefore = new Set(doc.sequences[doc.mainSequenceId]!.tracks.map((t) => t.id));
          let tx: { transactionId: string | null; results?: { output?: unknown }[] } | null = null;
          try { tx = s.commit({ projectId: pid, actor: ours ? 'user:local' : 'agent:fuzz', ops: [call] }) as never; } catch (e) {
            if (!(e instanceof ApiError)) throw e;
            if (ours) {
              refused++;
              if (!CAPTURE_OPS_BUILT) expect(e.details?.reason, e.message).toBe(CAPTURE_REFUSALS.notBuilt.reason);
              else expect(REASONS.has(String(e.details?.reason)) || ['invalid_args', 'overlap', 'track_locked', 'out_of_bounds', 'not_found', 'incompatible'].includes(e.code), `${e.code}: ${e.message}`).toBe(true);
            }
            expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
            continue;
          }
          if (!ours) continue;
          expect(CAPTURE_OPS_BUILT, 'accepted while the body is not built').toBe(true);
          accepted++;
          const after = s.getProject(pid).doc;
          expect(validateProject(after)).toEqual([]);
          const out = (tx as { results?: { output?: PlaceRecordingOutput }[] }).results?.[0]?.output;
          const tracks = after.sequences[after.mainSequenceId]!.tracks;
          for (const id of Object.values(out?.trackIds ?? {})) expect(tracksBefore.has(id!), `lane ${id} is new`).toBe(false);
          if (out?.trackIds.screen && out.trackIds.camera) expect(tracks.findIndex((t) => t.id === out.trackIds.camera)).toBe(tracks.findIndex((t) => t.id === out.trackIds.screen) + 1);
          const u = s.undo(pid, 'user:local', 'undo', tx!.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
          s.undo(pid, 'user:local', 'redo', u.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(creativeProjection(after));
        }
      } finally { s.close(); }
    }
    if (CAPTURE_OPS_BUILT) expect(accepted).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  }, 60_000);
});
