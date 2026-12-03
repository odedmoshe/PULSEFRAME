/**
 * Keeps the Hebrew of «ייצוא/ייבוא ציר זמן» (packages/i18n/src/interchange.ts HE_INTERCHANGE) in step with the fixed English of core
 * TIMELINE_IMPORT_REFUSALS (the op) and INTERCHANGE_API (the routes): every sentence is worded in Hebrew with a next step by its own
 * pattern, and every pattern is used. Also: he and en have the same keys, every note code has its line, and every format card says
 * «לא נבדק עדיין» (verify C13).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, INTERCHANGE_API, INTERCHANGE_FORMATS, IX_NOTE_CODES, MAX_SEQUENCES, OpError, TIMELINE_IMPORT_OP, TIMELINE_IMPORT_REFUSALS, timelineImportRefusal,
  type ApplyTimelineImportArgs,
} from '@pulseframe/core';
import { dictionaries, HE_INTERCHANGE, INTERCHANGE_EN, INTERCHANGE_HE, INTERCHANGE_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [TIMELINE_IMPORT_REFUSALS.notBuilt.message(), TIMELINE_IMPORT_REFUSALS.empty.message()];
const apiSentences = [
  INTERCHANGE_API.notBuilt.message(), INTERCHANGE_API.tooLarge.message(8388608), INTERCHANGE_API.tooManyClips.message(2400), INTERCHANGE_API.unreadable.message('nesting deeper than 64'),
  INTERCHANGE_API.rateUnsupported.message('12.5'), INTERCHANGE_API.timeTooLarge.message(), INTERCHANGE_API.proposeOnly.message(), INTERCHANGE_API.staleRevision.message(3, 5),
  INTERCHANGE_API.unknownRef.message('m7'), INTERCHANGE_API.badBinding.message('IMG_2041.MOV'),
];

describe('interchange refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = INTERCHANGE_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_INTERCHANGE[i]![1](HE_INTERCHANGE[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(INTERCHANGE_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(TIMELINE_IMPORT_REFUSALS).length + Object.keys(INTERCHANGE_API).length);
  });
  it('every route refusal has a hint (the next step)', () => {
    for (const r of [...Object.values(INTERCHANGE_API), ...Object.values(TIMELINE_IMPORT_REFUSALS)]) expect(r.hint.length).toBeGreaterThan(10);
  });
  it('each op refusal provoked through apply_timeline_import is worded by its pattern (ix_empty; the sequence cap passing through)', () => {
    const R = { num: 30, den: 1 };
    const doc = createProject({ id: 'prj_ixwording', name: 'w', frameRate: R });
    const refusalOf = (d: typeof doc, a: ApplyTimelineImportArgs): OpError => {
      try { applyTransaction(d, [{ op: TIMELINE_IMPORT_OP, args: a }], { idSeed: 'w_', actor: 'test', allowInternal: true }); }
      catch (e) { if (e instanceof OpError) return e; throw e; }
      throw new Error('the import was not refused');
    };
    // nothing placeable: one clip whose file is not in the project, one marker off the frame grid → both skipped → ix_empty
    const empty = refusalOf(doc, {
      name: 'nothing', fileName: 'x.otio', steps: [],
      tracks: [{ kind: 'video', name: 'V1', clips: [{ key: 't0c0', assetId: 'ast_none', start: T.ZERO, duration: T.frameTime(10, R), sourceIn: T.ZERO, gain: 1 }] }],
      markers: [{ time: T.rt(1, 1000), label: 'off', color: 'blue' }],
    });
    expect(empty.details?.reason).toBe(TIMELINE_IMPORT_REFUSALS.empty.reason);
    expect(empty.message).toBe(TIMELINE_IMPORT_REFUSALS.empty.message());
    const i = INTERCHANGE_REFUSAL_PATTERNS.findIndex((re) => re.test(empty.message));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(translateRefusal('he', empty.message)).toBe(HE_INTERCHANGE[i]![1](HE_INTERCHANGE[i]![0].exec(empty.message)!));
    // the sequence cap of add_sequence passes through with its own (already worded) refusal, not an interchange one
    const full = applyTransaction(doc, Array.from({ length: MAX_SEQUENCES - 1 }, (_, k) => ({ op: 'add_sequence', args: { name: `S${k}`, tracks: 'empty' } })), { idSeed: 'f_', actor: 'test' }).doc;
    const cap = refusalOf(full, { name: 'one more', fileName: 'x.otio', steps: [], tracks: [], markers: [{ time: T.ZERO, label: 'm', color: 'red' }] });
    expect(INTERCHANGE_REFUSAL_PATTERNS.some((re) => re.test(cap.message))).toBe(false);
    expect(HEBREW.test(translateRefusal('he', cap.message) ?? ''), cap.message).toBe(true);
    // notBuilt cannot be provoked in a build where the body is built; its sentence is the one the pattern covers
    expect(timelineImportRefusal('notBuilt', {}).message).toBe(TIMELINE_IMPORT_REFUSALS.notBuilt.message());
  });
});

describe('interchange strings', () => {
  it('he and en have the same keys, all in the dictionaries; every note code has a line; every format card says not tried', () => {
    expect(Object.keys(INTERCHANGE_EN).sort()).toEqual(Object.keys(INTERCHANGE_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(INTERCHANGE_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    const notes = Object.keys(INTERCHANGE_HE).filter((k) => k.startsWith('interchange.note.')).map((k) => k.slice('interchange.note.'.length));
    expect(notes.sort()).toEqual([...IX_NOTE_CODES].sort());
    for (const f of INTERCHANGE_FORMATS) {
      expect(INTERCHANGE_HE[`interchange.card.${f}`]).toContain('לא נבדק עדיין');
      expect(INTERCHANGE_EN[`interchange.card.${f}`]).toContain('not tried yet');
    }
  });
});
