/**
 * Keeps the Hebrew of «מיומנויות» (packages/i18n/src/skills.ts) in step with the fixed English of core skillContract.ts: every REST
 * refusal is worded in Hebrew by its own pattern with a next step (a plural imperative), every pattern is used, every warning has its
 * he/en string, the same keys and placeholders in both languages, no gendered address, nothing called right or matched. W3 owns this
 * file after the pre-pass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SKILL_API, SKILL_CLIP_KINDS, SKILL_WARNINGS } from '@pulseframe/core';
import { HE_SKILLS, SKILLS_EN, SKILLS_HE, SKILLS_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const IMPERATIVE = /(בחרו|שמרו|מחקו|ייבאו|ייצאו|עדכנו|החילו|עברו|עשו|בדקו|ערכו|הפעילו)/;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('skills wording', () => {
  it('every REST refusal is worded in Hebrew with a next step by its own pattern, and every pattern is used', () => {
    const used = new Set<RegExp>();
    for (const [k, r] of Object.entries(SKILL_API)) {
      const he = translateRefusal('he', r.message);
      expect(he && /[א-ת]/.test(he), k).toBe(true);
      expect(IMPERATIVE.test(he!), `${k}: says what to do next`).toBe(true);
      const own = HE_SKILLS.find(([re]) => re.test(r.message));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(r.message)!));
    }
    expect(SKILLS_REFUSAL_PATTERNS.filter((re) => !used.has(re)).map(String)).toEqual([]);
  });
  it('every warning and selector kind has he and en with the same placeholders; the same keys in both languages', () => {
    expect(Object.keys(SKILLS_EN).sort()).toEqual(Object.keys(SKILLS_HE).sort());
    const keys = [...Object.keys(SKILL_WARNINGS).map((c) => `skills.warn.${c}`), ...SKILL_CLIP_KINDS.map((k) => `skills.selector.${k}`), 'skills.selector.chosen'] as (keyof typeof SKILLS_HE)[];
    for (const k of keys) expect(SKILLS_HE[k], k).toBeTruthy();
    for (const k of Object.keys(SKILLS_HE) as (keyof typeof SKILLS_HE)[]) expect(holes(SKILLS_HE[k]), k).toEqual(holes(SKILLS_EN[k]));
  });
  it('plural, not gendered; nothing called right, matched or approved; a deletion says it cannot be undone', () => {
    const he = Object.values(SKILLS_HE).join('\n');
    // a singular or gendered imperative is a whole word: «שמור » inside the infinitive «לשמור » (skills.unavailableNext: «אפשר למחוק
    // אותה כאן ולשמור אותה שוב», where «אותה» is the skill, a feminine noun) or «נבחר» (chosen) addresses nobody
    const GENDERED = /את\/ה|(?<![א-ת])(בחר|שמור|לחץ|בחרי|שמרי|לחצי)(?![א-ת])|מאושר|נכון|תואם/;
    for (const bad of ['בחר קליפ', 'שמור את המיומנות', 'לחצי כאן', 'את/ה יכול']) expect(bad).toMatch(GENDERED);
    for (const fine of ['ולשמור אותה שוב', 'הקליפ נבחר', 'לבחור קליפים']) expect(fine).not.toMatch(GENDERED);
    expect(he).not.toMatch(GENDERED);
    expect(Object.values(SKILLS_EN).join('\n')).not.toMatch(/\bcorrect\b|\bmatched look\b|\bapproved\b/i);
    expect(SKILLS_HE['skills.deleted']).toContain('אי אפשר לבטל');
    expect(SKILLS_HE['skills.notChecked']).toContain('לא נבדק');
  });
  it('every skills.* key the interface names exists in both languages', () => {
    const dir = path.resolve(import.meta.dirname, '../../../apps/web/src/editor/teach');
    const used = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !/test|testids/.test(n))) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/'(skills\.[a-zA-Z_.]+[a-zA-Z_])'/g)) used.add(m[1]!);
    for (const k of used) { expect(Object.keys(SKILLS_HE), k).toContain(k); expect(Object.keys(SKILLS_EN), k).toContain(k); }
  });
  it('every key the interface reads through sk(lang, \'key\') exists in both languages, and the dialog reads the words the brief names', () => {
    const dir = path.resolve(import.meta.dirname, '../../../apps/web/src/editor/teach');
    const used = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !/test|testids/.test(n))) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of src.matchAll(/\bsk\(\s*\w+\s*,\s*'([a-zA-Z_.]+)'/g)) used.add(`skills.${m[1]}`);
      for (const m of src.matchAll(/\bsk\(\s*\w+\s*,\s*`([a-zA-Z_.]+)\$\{/g)) used.add(`skills.${m[1]}*`);
    }
    for (const k of ['skills.saveAs', 'skills.nameField', 'skills.save', 'skills.saved', 'skills.run', 'skills.applyTo', 'skills.apply', 'skills.delete', 'skills.empty', 'skills.notChecked', 'skills.nothingMatched']) expect([...used], k).toContain(k);
    for (const k of used) if (!k.endsWith('*')) { expect(Object.keys(SKILLS_HE), k).toContain(k); expect(Object.keys(SKILLS_EN), k).toContain(k); }
    // the dynamic names: selector.<kind> and warn.<code> have every member
    for (const kind of SKILL_CLIP_KINDS) expect(SKILLS_HE[`skills.selector.${kind}` as keyof typeof SKILLS_HE]).toBeTruthy();
    for (const code of Object.keys(SKILL_WARNINGS)) expect(SKILLS_HE[`skills.warn.${code}` as keyof typeof SKILLS_HE]).toBeTruthy();
  });
  it('every Hebrew string has Hebrew script and the singular forms exist beside the plural ones', () => {
    for (const [k, v] of Object.entries(SKILLS_HE)) expect(/[א-ת]/.test(v), k).toBe(true);
    for (const k of ['skills.apply', 'skills.done']) expect(SKILLS_HE[`${k}One` as keyof typeof SKILLS_HE], k).toBeTruthy();
  });
});
