/**
 * What the AI tools panel shows of a capability is user-facing text (journey audit 2026-12-02, round 2): in Hebrew mode the model
 * card listed English-only limitations, some of them notes for developers («A native compositor blur effect (Phase 7) will
 * supersede this…», «nodes_upscale_model.py, safe_load=True», «SPEC §16»). Every built-in descriptor has its limitations in both
 * languages (limitationsHe, the same count), and none of its user-facing text carries an internal marker.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_CAPABILITIES } from './builtin.ts';
import { LOCAL_TOOLS } from './local-registry.ts';
import { AGENT_MODEL_TABLE } from './agentModels.ts';

/** Phase and wave numbers, section signs (SPEC §, R§), source files and code identifiers: words for developers, not for a creator. */
export const INTERNAL_MARKERS = [/\bPhase \d/i, /\bwave \d/i, /§/, /\b[\w-]+\.(py|ts|tsx|md|js)\b/, /\bsafe_load\b/, /\bADR-\d/, /\bnodes_\w+/, /\bcomfy\.\w+\.\w+/];
const ALL = [...BUILTIN_CAPABILITIES, ...LOCAL_TOOLS];

describe('capability descriptors: user-facing text', () => {
  for (const d of ALL) {
    it(`${d.id}: limitations in Hebrew and English, one for one`, () => {
      expect(d.limitationsHe, d.id).toBeDefined();
      expect(d.limitationsHe!.length).toBe(d.limitations.length);
      for (const he of d.limitationsHe!) expect(he, he).toMatch(/[֐-׿]/);
    });
    it(`${d.id}: no internal marker in the title, description or limitations`, () => {
      const texts = [d.title.he, d.title.en, d.description.he, d.description.en, ...d.limitations, ...(d.limitationsHe ?? [])];
      const hits = texts.flatMap((t) => INTERNAL_MARKERS.filter((re) => re.test(t)).map((re) => `${re}: ${t}`));
      expect(hits).toEqual([]);
    });
  }
});

describe('the assistant\'s built-in price notes', () => {
  it('each note is worded for a person in both languages, with no research-file references', () => {
    for (const r of AGENT_MODEL_TABLE.filter((x) => x.note)) {
      expect(r.noteHe, r.id).toMatch(/[\u0590-\u05FF]/);
      for (const t of [r.note!, r.noteHe!]) expect(INTERNAL_MARKERS.filter((re) => re.test(t)).map(String), `${r.id}: ${t}`).toEqual([]);
      expect(r.note).not.toMatch(/the docs'|ID line|was not printed/);
    }
  });
});
