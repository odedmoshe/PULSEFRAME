/**
 * The teach row of the operations fuzz (wave 8; ops-fuzz.gen.ts genLesson): every call it makes fits apply_lesson's argument schema,
 * and validation (lessonValidate.ts) either accepts it or refuses it with an OpError — never another error — so a refusal the fuzz
 * sees later comes from the rules, not from a malformed call. The crafted bad variants (wrong part, literal clip, unknown $-key,
 * a person op) are always refused. Through the op, every call is refused (not built) or accepted, and a refusal changes nothing.
 * W1 (the built body): every accepted call is planned first (plan = commit, field for field), leaves a valid document, and is undone
 * exactly by its own entity changes before the run goes on from it; and lessons DERIVED from fuzzed logs of every operation (other
 * actors, undos and redos among them) always pass validation, and applying them is accepted or refused with an OpError, never more.
 */
import { describe, expect, it } from 'vitest';
import { applyTransaction, canonical, createProject, creativeProjection, deriveLesson, diffEntities, getOp, LESSON_OPS_BUILT, lessonArgsOf, OpError, planApplyLesson, restoreEntities, validateLessonArgs, validateProject, type LessonTxRow, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { createFuzz } from './ops-fuzz.gen.ts';

describe('teach fuzz row', () => {
  it('fits the schema; validation accepts or refuses with an OpError; the op never changes a document when it refuses', () => {
    let accepted = 0, refused = 0;
    for (const seed of [1, 2, 3, 4]) {
      const fz = createFuzz(seed);
      let doc: ProjectDocument = applyTransaction(createProject({ id: 'prj_tf', name: 'tf', width: 640, height: 360, frameRate: fz.rate }), fz.importOps, { idSeed: `tf${seed}_`, actor: 'fuzz', allowInternal: true }).doc;
      doc = applyTransaction(doc, fz.setup(doc), { idSeed: `tf${seed}s_`, actor: 'fuzz' }).doc;
      // some ordinary edits first, so there are clips of every kind to learn from and apply to
      for (let i = 0; i < 60; i++) { try { doc = applyTransaction(doc, [fz.gen(doc)], { idSeed: `tf${seed}g${i}_`, actor: 'fuzz' }).doc; } catch (e) { if (!(e instanceof OpError)) throw e; } }
      const before = canonical(doc);
      for (let i = 0; i < 150; i++) {
        const call = fz.genLesson(doc);
        const where = JSON.stringify(call).slice(0, 300);
        expect(getOp(call.op)!.args.safeParse(call.args).success, where).toBe(true);
        try { validateLessonArgs(call.args); accepted++; } catch (e) { expect(e, where).toBeInstanceOf(OpError); refused++; }
        try { applyTransaction(doc, [call], { idSeed: `tf${seed}_${i}_`, actor: 'fuzz' }); } catch (e) { expect(e, where).toBeInstanceOf(OpError); }
        expect(canonical(doc), where).toBe(before);
      }
    }
    expect(accepted).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(10);
  });
  it.runIf(LESSON_OPS_BUILT)('the built body: plan = commit, a valid document, exact undo after every accepted step', () => {
    let accepted = 0, refused = 0, rounded = 0, skipped = 0;
    for (const seed of [5, 6, 7, 8, 9, 10]) {
      const fz = createFuzz(seed);
      let doc: ProjectDocument = applyTransaction(createProject({ id: 'prj_tb', name: 'tb', width: 640, height: 360, frameRate: fz.rate }), fz.importOps, { idSeed: `tb${seed}_`, actor: 'fuzz', allowInternal: true }).doc;
      doc = applyTransaction(doc, fz.setup(doc), { idSeed: `tb${seed}s_`, actor: 'fuzz' }).doc;
      for (let i = 0; i < 40; i++) { try { doc = applyTransaction(doc, [fz.gen(doc)], { idSeed: `tb${seed}g${i}_`, actor: 'fuzz' }).doc; } catch (e) { if (!(e instanceof OpError)) throw e; } }
      for (let i = 0; i < 150; i++) {
        const call = fz.genLesson(doc);
        const where = `seed ${seed} step ${i}: ${JSON.stringify(call).slice(0, 300)}`;
        let plan: unknown = null;
        try { plan = planApplyLesson(doc, call.args as never); } catch (e) { expect(e, where).toBeInstanceOf(OpError); }
        let next: ProjectDocument, output: unknown;
        try { const r = applyTransaction(doc, [call], { idSeed: `tb${seed}_${i}_`, actor: 'fuzz' }); next = r.doc; output = r.results[0]!.output; } catch (e) {
          expect(e, where).toBeInstanceOf(OpError);
          refused++;
          continue;
        }
        accepted++;
        expect(output, `${where}: plan = commit`).toEqual(plan);
        const o = output as { rounded: unknown[]; skipped: unknown[] };
        rounded += o.rounded.length; skipped += o.skipped.length;
        expect(validateProject(next), where).toEqual([]);
        const back = structuredClone(next);
        restoreEntities(back, diffEntities(doc, next).map((c) => ({ id: c.id, state: c.before })));
        expect(creativeProjection(back), `${where}: undo`).toBe(creativeProjection(doc));
        doc = next;
      }
    }
    expect(accepted).toBeGreaterThan(80);
    expect(refused).toBeGreaterThan(50);
    expect(skipped).toBeGreaterThan(50);
    expect(rounded).toBe(0); // the menu's times are whole frames of the project's own rate (rounding: lessonContracts.test.ts check 7)
  });
  it.runIf(LESSON_OPS_BUILT)('lessons derived from fuzzed logs (every operation, other actors, undos and redos) pass validation; applying them is accepted or an OpError', () => {
    let parts = 0, applied = 0;
    // eight seeds, floors doubled with them (the same per-seed floor as the four seeds had): four seeds made about 5 parts each, so a
    // floor of 20 flipped whenever a new generator row shifted the draws (remove_duplicate_caption_tracks, 381ea99: 26 → 19)
    for (const seed of [11, 12, 13, 14, 15, 16, 17, 18]) {
      const fz = createFuzz(seed);
      const rows: LessonTxRow[] = [];
      let rev = 0;
      let doc: ProjectDocument = createProject({ id: 'prj_td', name: 'td', width: 640, height: 360, frameRate: fz.rate });
      const commit = (ops: OpCall[], o: { actor?: string; kind?: string; undoes?: string; internal?: boolean } = {}) => {
        const r = applyTransaction(doc, ops, { idSeed: `td${seed}_${rev}_`, actor: o.actor ?? 'user:local', allowInternal: o.internal ?? false });
        rev++;
        rows.unshift({ id: `tx_${rev}`, revision: rev, actor: o.actor ?? 'user:local', kind: o.kind ?? 'edit', label: null, requestId: null, undoes: o.undoes ?? null, undoneBy: null,
          ops: ops.map((x) => ({ op: x.op, args: structuredClone(x.args) as Record<string, unknown> })), results: r.results.map((x) => ({ op: x.op, ...(x.output ? { output: x.output } : {}) })), changes: diffEntities(doc, r.doc) });
        if (o.undoes) rows.find((x) => x.id === o.undoes)!.undoneBy = `tx_${rev}`;
        doc = r.doc;
      };
      commit(fz.importOps, { internal: true });
      commit(fz.setup(doc));
      for (let i = 0; i < 160; i++) {
        const r = i % 13;
        try {
          if (r === 5 && rows[0]?.kind === 'edit') { const t = rows[0]; commit([{ op: 'restore_entities', args: { targets: t.changes.map((c) => ({ id: c.id, state: c.before })) } }], { kind: 'undo', undoes: t.id, internal: true }); }
          else if (r === 6 && rows[0]?.kind === 'undo') { const t = rows[0]; commit([{ op: 'restore_entities', args: { targets: t.changes.map((c) => ({ id: c.id, state: c.before })) } }], { kind: 'redo', undoes: t.id, internal: true }); }
          else commit([fz.gen(doc)], r === 9 ? { actor: 'agent:fuzz' } : {});
        } catch (e) { if (!(e instanceof OpError)) throw e; }
      }
      const clips = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips.map((c) => c.id)));
      for (const id of clips) {
        const lesson = deriveLesson(doc, rows, id);
        const where = `seed ${seed} clip ${id}: ${JSON.stringify(lesson.parts).slice(0, 400)}`;
        expect(lesson.parts.length, where).toBeLessThanOrEqual(16);
        if (!lesson.parts.length) continue;
        parts += lesson.parts.length;
        const targets = clips.filter((c) => c !== id).slice(0, 3);
        if (!targets.length) continue;
        const args = lessonArgsOf(lesson, lesson.parts.map((p) => p.key), targets);
        expect(() => validateLessonArgs(args), where).not.toThrow();
        const before = canonical(doc);
        try { applyTransaction(doc, [{ op: 'apply_lesson', args }], { idSeed: `tda${seed}_`, actor: 'user:local' }); applied++; } catch (e) { expect(e, where).toBeInstanceOf(OpError); }
        expect(canonical(doc), where).toBe(before);
      }
    }
    expect(parts).toBeGreaterThan(40);
    expect(applied).toBeGreaterThan(10);
  });
});
