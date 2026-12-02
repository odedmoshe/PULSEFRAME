/**
 * Fuzz of «מנועים»'s internal op apply_engine_result through the real store (wave 8 engines; ops-fuzz.gen.ts genEngine), mixed with
 * the shared random public operations, committed as the engine routes commit it (allowInternal). The setup holds a camera clip with
 * linked sound and a clip of the same file in a second sequence (verify "Most likely to go wrong" 3). Oracles: an accepted call
 * leaves a valid document that passes the schema and can be evaluated, adds one asset per output unless its bytes are already there
 * (dedup by hash), adds at most one track of each kind (a second, audio, only for a placed video's linked sound), every replaced clip keeps its id, place and length and shows the new primary file, and the
 * clips listed as unlinked keep the old file; a refusal is a typed ApiError and changes nothing; at the end, undo everything step by
 * step, redo everything and replay the log from revision 0, each reproducing the recorded documents exactly.
 * Deterministic: seeds 1..PF_ENGINES_FUZZ_SEEDS (default 6), 24 steps each.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { creativeProjection, ENGINE_BUILT, getOp, ProjectSchema, validateProject, type ApplyEngineResultOutput, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { evaluate } from '@pulseframe/engine';
import { ApiError, Store } from '../../../apps/server/src/store.ts';
import { createFuzz } from './ops-fuzz.gen.ts';

const SEEDS = Math.max(1, Number(process.env.PF_ENGINES_FUZZ_SEEDS ?? 6));
const STEPS = 24;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const tally = { accepted: 0, refused: 0, placed: 0, replaced: 0, unlinked: 0, dedup: 0, whys: {} as Record<string, number> };
const clipsOf = (d: ProjectDocument) => new Map(Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips.map((c) => [c.id, c] as const))));
const newTrackKinds = (a: ProjectDocument, b: ProjectDocument) => { const had = new Set(Object.values(a.sequences).flatMap((s) => s.tracks.map((t) => t.id))); return Object.values(b.sequences).flatMap((s) => s.tracks.filter((t) => !had.has(t.id)).map((t) => t.kind)); };
const hashesOf = (d: ProjectDocument) => new Set(Object.values(d.assets).map((a) => a.contentHash));

function run(seed: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-enginefuzz-')); dirs.push(dir);
  const s = new Store(dir);
  try {
    const fz = createFuzz(seed + 7300);
    const pid = s.createProject({ name: 'fuzz', width: 640, height: 360, frameRate: fz.rate }).doc.id;
    s.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: fz.importOps });
    s.commit({ projectId: pid, actor: 'system', ops: fz.setup(s.getProject(pid).doc) });
    // a camera clip with linked sound, and the same file in a second sequence
    const cam = Object.keys(s.getProject(pid).doc.assets)[0]!;
    const sq = s.commit({ projectId: pid, actor: 'system', ops: [{ op: 'add_clip', args: { assetId: cam, start: fz.f(0), duration: fz.f(45), withLinkedAudio: true } }, { op: 'add_sequence', args: { name: 'second' } }] });
    const second = (sq.results?.[1]?.output as { sequenceId: string }).sequenceId;
    s.commit({ projectId: pid, actor: 'system', ops: [{ op: 'add_clip', args: { sequenceId: second, assetId: cam, start: fz.f(0), duration: fz.f(30) } }] });
    const proj = () => creativeProjection(s.getProject(pid).doc);
    const states = [proj()];
    for (let step = 0; step < STEPS; step++) {
      const doc = s.getProject(pid).doc;
      const isEngine = step % 2 === 0;
      const call: OpCall = isEngine ? fz.genEngine(doc) : fz.gen(doc);
      const where = `seed ${seed} step ${step}: ${JSON.stringify(call).slice(0, 300)}`;
      try {
        const r = s.commit({ projectId: pid, actor: 'agent:fuzz', ops: [call], ...(isEngine ? { allowInternal: true } : {}) });
        if (!r.committed) continue;
        const next = s.getProject(pid).doc;
        if (isEngine) {
          tally.accepted++;
          const out = r.results?.[0]?.output as unknown as ApplyEngineResultOutput;
          const assets = (call.args as { assets: { contentHash: string }[] }).assets;
          const had = hashesOf(doc);
          const fresh = new Set(assets.map((a) => a.contentHash).filter((h) => !had.has(h)));
          expect(Object.keys(next.assets).length - Object.keys(doc.assets).length, where).toBe(fresh.size);
          if (out.deduplicated) tally.dedup++;
          expect(Object.keys(out.assetIds).length, where).toBe(assets.length);
          for (const id of Object.values(out.assetIds)) expect(next.assets[id]?.provenance.engine, where).toBeTruthy();
          // core mediaApply.ts (place): the picture on a NEW video track (or the sound on a NEW audio track), and a video WITH sound
          // keeps its linked sound (add_clip withLinkedAudio), which takes the first free audio track or a NEW one: at most one new
          // track of each kind, and a second new track only for the linked sound of a placed clip
          const added = newTrackKinds(doc, next);
          expect(added.length, where).toBeLessThanOrEqual(out.linkedClipId ? 2 : 1);
          expect(new Set(added).size, where).toBe(added.length);
          if (added.length === 2) expect([...added].sort(), where).toEqual(['audio', 'video']);
          if (out.clipId) tally.placed++;
          const before = clipsOf(doc), after = clipsOf(next);
          for (const id of out.replacedClipIds ?? []) {
            tally.replaced++;
            const a = before.get(id)!, b = after.get(id)!;
            expect({ start: b.start, duration: b.duration, assetId: (b as { assetId?: string }).assetId }, where).toEqual({ start: a.start, duration: a.duration, assetId: out.primaryAssetId });
          }
          for (const id of out.unlinkedClipIds ?? []) {
            tally.unlinked++;
            expect((after.get(id) as { assetId?: string }).assetId, where).toBe((before.get(id) as { assetId?: string }).assetId);
          }
        }
        states.push(proj());
        const issues = validateProject(next);
        if (issues.length) throw new Error(`${where}\n  accepted, but the document is invalid: ${JSON.stringify(issues.slice(0, 3))}`);
        const parsed = ProjectSchema.safeParse(next);
        if (!parsed.success) throw new Error(`${where}\n  accepted, but the document fails the schema: ${JSON.stringify(parsed.error.issues.slice(0, 2))}`);
        for (const k of [0, 30, 120]) evaluate(next, T.frameTime(k, fz.rate));
      } catch (e) {
        if (!(e instanceof ApiError)) throw e instanceof Error && e.message.startsWith('seed ') ? e : new Error(`${where}\n  not a typed refusal: ${String((e as Error)?.stack ?? e).slice(0, 500)}`);
        if (isEngine) {
          tally.refused++;
          const why = String((e.details as { why?: string })?.why ?? e.code);
          tally.whys[why] = (tally.whys[why] ?? 0) + 1;
          expect(why, where).not.toBe('engine_not_built');
        }
        if (proj() !== states.at(-1)) throw new Error(`${where}\n  a refused commit changed the project`);
      }
    }
    for (let i = states.length - 2; i >= 0; i--) {
      s.undo(pid, 'agent:fuzz', 'undo');
      if (proj() !== states[i]) throw new Error(`seed ${seed}: undo ${i + 1} does not restore the document recorded before it`);
    }
    for (let i = 1; i < states.length; i++) {
      s.undo(pid, 'agent:fuzz', 'redo');
      if (proj() !== states[i]) throw new Error(`seed ${seed}: redo ${i} does not restore the document recorded after it`);
    }
    if (JSON.stringify(s.replay(pid).doc) !== JSON.stringify(s.getProject(pid).doc)) throw new Error(`seed ${seed}: replaying the log does not reproduce the stored document`);
  } finally { s.close(); }
}

describe('fuzz: apply_engine_result through the store (undo all, redo all, replay)', () => {
  it('the op is built (ENGINE_BUILT.op)', () => expect(ENGINE_BUILT.op).toBe(true));
  it('every generated call fits apply_engine_result\'s argument schema (refusals then come from the body)', () => {
    const fz = createFuzz(73);
    const doc = { sequences: {}, assets: {} } as unknown as ProjectDocument;
    for (let i = 0; i < 200; i++) { const c = fz.genEngine(doc); expect(getOp('apply_engine_result')!.args.safeParse(c.args).success, JSON.stringify(c).slice(0, 300)).toBe(true); }
  });
  for (let seed = 1; seed <= SEEDS; seed++) it(`seed ${seed}`, () => run(seed), 90_000);
  it('calls were accepted (placed, replaced, unlinked) and refused', () => {
    console.log(`engines fuzz: ${JSON.stringify(tally)}`);
    if (SEEDS < 6) return;
    expect(tally.accepted).toBeGreaterThan(0);
    expect(tally.refused).toBeGreaterThan(0);
    expect(tally.placed).toBeGreaterThan(0);
    expect(tally.replaced).toBeGreaterThan(0);
  });
});
