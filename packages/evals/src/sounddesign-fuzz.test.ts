/**
 * Fuzz of the internal op apply_sound_suggestions through the real store (wave 8 sounddesign; ops-fuzz.gen.ts genSoundDesign), mixed
 * with the shared random public operations, committed as the apply route commits it (allowInternal, the caller's actor). Until W1
 * builds the body (SOUND_DESIGN_OPS_BUILT) every call must refuse with the typed not-built refusal and change nothing. Once built the
 * oracles are final: an accepted call leaves a valid document with ONE sounddesign run for the sequence whose cues hold every placed
 * key, each placed clip on the run's track; a refusal is one of SOUND_DESIGN_REFUSALS' reasons (or add_clip's own codes) and changes
 * nothing; undoing the commit by its transaction id restores the document exactly, redo gives it back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { creativeProjection, SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_REFUSALS, soundDesignRunOf, soundDesignRuns, validateProject, type OpCall } from '@pulseframe/core';
import { ApiError, Store } from '../../../apps/server/src/store.ts';
import { createFuzz } from './ops-fuzz.gen.ts';

const SEEDS = Math.max(1, Number(process.env.PF_SOUNDDESIGN_FUZZ_SEEDS ?? 6));
const REASONS = new Set<string>(Object.values(SOUND_DESIGN_REFUSALS).map((r) => r.reason));
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('apply_sound_suggestions fuzz', () => {
  it('accepted calls leave a valid document with one run per sequence and undo exactly; refusals are typed and change nothing', () => {
    let accepted = 0, refused = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sdfuzz-')); dirs.push(dir);
      const s = new Store(dir);
      try {
        const fz = createFuzz(seed + 9300);
        const pid = s.createProject({ name: 'fuzz', width: 640, height: 360, frameRate: fz.rate }).doc.id;
        s.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: fz.importOps });
        s.commit({ projectId: pid, actor: 'system', ops: fz.setup(s.getProject(pid).doc) });
        for (let step = 0; step < 24; step++) {
          const doc = s.getProject(pid).doc;
          const ours = step % 2 === 0;
          const call: OpCall = ours ? fz.genSoundDesign(doc) : fz.gen(doc);
          const before = creativeProjection(doc);
          let tx: { transactionId: string | null } | null = null;
          try { tx = s.commit({ projectId: pid, actor: ours ? 'user:local' : 'agent:fuzz', allowInternal: ours, ops: [call] }); } catch (e) {
            if (!(e instanceof ApiError)) throw e;
            if (ours) {
              refused++;
              if (!SOUND_DESIGN_OPS_BUILT) expect(e.details?.reason, e.message).toBe('sounddesign_not_built');
              else expect(REASONS.has(String(e.details?.reason)) || ['invalid_args', 'overlap', 'track_locked', 'out_of_bounds', 'not_found'].includes(e.code), `${e.code}: ${e.message}`).toBe(true);
            }
            expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
            continue;
          }
          if (!ours) continue;
          expect(SOUND_DESIGN_OPS_BUILT, 'accepted while the body is not built').toBe(true);
          accepted++;
          const after = s.getProject(pid).doc;
          expect(validateProject(after)).toEqual([]);
          expect(soundDesignRuns(after).filter((r) => r.params.sequenceId === after.mainSequenceId)).toHaveLength(1);
          const run = soundDesignRunOf(after)!;
          const track = after.sequences[after.mainSequenceId]!.tracks.find((t) => t.id === run.params.trackId)!;
          for (const p of (call.args as { placements: { key: string }[] }).placements) {
            const rec = run.params.cues[p.key]!;
            expect(rec, p.key).toBeDefined();
            expect(track.clips.some((c) => c.id === rec.clipId), p.key).toBe(true);
          }
          const u = s.undo(pid, 'user:local', 'undo', tx!.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(before);
          s.undo(pid, 'user:local', 'redo', u.transactionId!, undefined, true);
          expect(creativeProjection(s.getProject(pid).doc)).toEqual(creativeProjection(after));
        }
      } finally { s.close(); }
    }
    if (SOUND_DESIGN_OPS_BUILT) expect(accepted).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  }, 60_000);
});
