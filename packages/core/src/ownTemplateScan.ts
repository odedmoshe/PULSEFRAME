/**
 * The privacy scan of an own definition (wave 8 owntemplate; plan 3.7 with verifier C2f): a second, independent net after the
 * whitelist. Allow-list over every string leaf but `name` (and the kept words): the id, item keys (OWN_KEY.pattern), registry ids,
 * enum members of effect params, #RRGGBB colours, the fixed words of ownTemplate.strings.ts. Deny cross-check (with `doc`) only on
 * the free-text leaves (`name`, and the kept words): asset ids, names and stems (>= 3 characters), the project name, people names,
 * title / caption / transcript words (>= 3 letters), the ISO and d.m.y date shapes (the Hebrew-date pattern is CUT). On `name` a
 * finding is a warning; on kept words it is a list in the dialog; elsewhere any finding refuses the save (fail closed, path only).
 * The deny check never runs on registry ids: an asset named color.mp4 does not refuse a template that carries a color.* effect.
 */
import type { ProjectDocument } from './schema.ts';
import { TEXT_ANIM_IN, TEXT_ANIM_LOOP, TEXT_ANIM_OUT } from './schema.ts';
import { OWN_TEMPLATE_ID, TEMPLATE_GENRES, type TemplateDef } from './templateContract.ts';
import type { OwnScanFinding } from './ownTemplateContract.ts';
import { OWN_KEY, OWN_TEMPLATE_WORDS } from './ownTemplate.strings.ts';
import { findEffect, TRANSITION_IDS } from './effects.ts';
import { findTextPreset } from './textPresets.ts';
import { findFont } from './fonts.ts';
import { findMusicStyle } from './musicStyles.ts';
import { FIELD_NAMES, isPersonToken, parseFields } from './fields.ts';
import { peopleOf } from './people.ts';

export interface OwnScanResult { ok: boolean; findings: OwnScanFinding[]; /** Words of the film found in the name (warnings, owner only). */ nameWarnings: string[]; /** Words of the film found in kept words (the dialog's list). */ keptWordMatches: string[] }

const HEX6 = /^#[0-9A-Fa-f]{6}$/;
const COLOUR = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/;
const oneOf = (list: readonly string[]) => (v: string) => list.includes(v);
type Seg = string | number;
type Rule = (v: string, path: readonly Seg[], def: TemplateDef) => boolean;
const key: Rule = (v) => OWN_KEY.pattern.test(v);
/** n of the item at path[1] (1-based). */
const nth = (path: readonly Seg[]) => Number(path[1]) + 1;
/** Words that are only live tokens of FIELD_NAMES, separated by spaces (a title's words when they are not kept, C2a). */
const onlyLiveTokens = (v: string) => {
  const parts = parseFields(v);
  return parts.some((p) => 'token' in p) && parts.every((p) => ('literal' in p ? /^\s*$/.test(p.literal) : 'token' in p && !isPersonToken(p.token) && (FIELD_NAMES as readonly string[]).includes(p.token.name)));
};
const effectParam: Rule = (v, path, def) => {
  // path: slots|adjust, i, effects, j, params, name
  const item = (path[0] === 'slots' ? def.slots[Number(path[1])] : def.adjust[Number(path[1])]) as { effects?: { type: string }[] } | undefined;
  const fx = findEffect(item?.effects?.[Number(path[3])]?.type ?? '');
  const shape = fx?.params.shape as Record<string, unknown> | undefined;
  let s = shape && Object.hasOwn(shape, String(path[5])) ? (shape[String(path[5])] as { def: { type: string; innerType?: unknown }; options?: readonly string[] }) : null;
  while (s && ['default', 'optional', 'nullable', 'prefault'].includes(s.def.type) && s.def.innerType) s = s.def.innerType as typeof s;
  if (!s) return false;
  return s.def.type === 'enum' ? (s.options ?? []).includes(v) : s.def.type === 'string' && HEX6.test(v);
};
const hint: Rule = (v, path, def) => {
  const o = { shots: def.slots.length, titles: def.texts.length, looks: def.adjust.length, beats: def.own?.axis === 'beats' };
  return v === (path[1] === 'he' ? OWN_TEMPLATE_WORDS.hint.he(o) : OWN_TEMPLATE_WORDS.hint.en(o));
};
const role = (words: { he: (n: number) => string; en: (n: number) => string }): Rule => (v, path) => v === (path[3] === 'he' ? words.he(nth(path)) : words.en(nth(path)));
/** The allow-list, by the shape of the path (numbers as #). A string leaf at any other path is not allowed. */
const RULES: Record<string, Rule> = {
  id: (v) => OWN_TEMPLATE_ID.test(v),
  'hint.he': hint, 'hint.en': hint,
  genre: oneOf(TEMPLATE_GENRES), designedFor: oneOf(['tall', 'square', 'wide']),
  'music.need': oneOf(['beats', 'optional', 'none']), 'music.startAt': oneOf(['first-downbeat', 'zero']), 'music.builtin': (v) => !!findMusicStyle(v),
  'slotUse.mode': oneOf(['all', 'media']),
  'own.madeFrom': oneOf(['own-film']), 'own.axis': oneOf(['beats', 'frames']),
  'slots.#.key': key, 'slots.#.role.he': role(OWN_TEMPLATE_WORDS.shotRole), 'slots.#.role.en': role(OWN_TEMPLATE_WORDS.shotRole),
  'slots.#.accept': oneOf(['video', 'image', 'any']),
  'slots.#.transitionIn.type': oneOf(TRANSITION_IDS), 'slots.#.transitionIn.dir': oneOf(['reading', 'fixed']), 'slots.#.transitionIn.sync': oneOf(['beat']), 'slots.#.transitionIn.color': (v) => HEX6.test(v),
  'slots.#.effects.#.type': (v) => !!findEffect(v), 'slots.#.effects.#.params.*': effectParam,
  'texts.#.key': key, 'texts.#.role.he': role(OWN_TEMPLATE_WORDS.titleRole), 'texts.#.role.en': role(OWN_TEMPLATE_WORDS.titleRole),
  'texts.#.presetId': (v) => !!findTextPreset(v), 'texts.#.at.slot': key, 'texts.#.on.slot': key, 'texts.#.perSlot': oneOf(['none', 'count-down', 'count-up']),
  'texts.#.style.fontFamily': (v) => !!findFont(v), 'texts.#.style.align': oneOf(['start', 'center', 'end']), 'texts.#.style.direction': oneOf(['auto', 'rtl', 'ltr']),
  'texts.#.style.color': (v) => COLOUR.test(v), 'texts.#.style.background': (v) => COLOUR.test(v), 'texts.#.style.stroke': (v) => COLOUR.test(v),
  'texts.#.style.gradient.colors.#': (v) => COLOUR.test(v), 'texts.#.style.stroke2.color': (v) => COLOUR.test(v), 'texts.#.style.glow.color': (v) => COLOUR.test(v),
  'texts.#.style.extrude.color': (v) => COLOUR.test(v), 'texts.#.style.longShadow.color': (v) => COLOUR.test(v),
  'texts.#.anim.by': oneOf(['letter', 'word', 'line']), 'texts.#.anim.in': oneOf(TEXT_ANIM_IN), 'texts.#.anim.out': oneOf(TEXT_ANIM_OUT), 'texts.#.anim.loop': oneOf(TEXT_ANIM_LOOP),
  'adjust.#.key': key, 'adjust.#.span': oneOf(['all']), 'adjust.#.span.slots.#': key, 'adjust.#.on.slot': key,
  'adjust.#.effects.#.type': (v) => !!findEffect(v), 'adjust.#.effects.#.params.*': effectParam,
};
const shapeOf = (path: readonly Seg[]) => {
  const s = path.map((x) => (typeof x === 'number' ? '#' : x));
  if (s.length === 6 && s[2] === 'effects' && s[4] === 'params') s[5] = '*';
  return s.join('.');
};
const pathText = (path: readonly Seg[]) => path.map((x, i) => (typeof x === 'number' ? `[${x}]` : i ? `.${x}` : x)).join('');

/** Words of the document a free-text leaf must not hold (each >= 3 characters), lower-cased. */
function documentWords(doc: ProjectDocument, o: { titles: boolean }): string[] {
  const out = new Set<string>();
  const add = (w: string | undefined | null) => { const x = (w ?? '').trim().toLocaleLowerCase(); if ([...x].length >= 3) out.add(x); };
  const words = (text: string) => { for (const w of text.split(/[^\p{L}\p{N}]+/u)) if ([...w].filter((c) => /\p{L}/u.test(c)).length >= 3) add(w); };
  for (const [id, a] of Object.entries(doc.assets)) { add(id); add(a.name); add(a.name.replace(/\.[^./\\]*$/, '')); }
  add(doc.name);
  for (const p of Object.values(peopleOf(doc))) add(p.name);
  for (const s of Object.values(doc.sequences)) for (const t of s.tracks) for (const c of t.clips) {
    if (c.type === 'caption') { words(c.text); for (const w of c.words ?? []) words(w.text); }
    else if (o.titles && 'text' in c && typeof c.text === 'string') words(c.text);
  }
  for (const tr of Object.values(doc.transcripts ?? {})) for (const seg of tr.segments) words(seg.text);
  return [...out];
}
const DATE_SHAPES = [/\d{4}-\d{2}-\d{2}/g, /\d{1,2}[./]\d{1,2}[./]\d{2,4}/g];
function denyMatches(text: string, words: readonly string[]): string[] {
  const low = text.toLocaleLowerCase(), found = new Set<string>();
  for (const w of words) if (low.includes(w)) found.add(w);
  for (const re of DATE_SHAPES) for (const m of text.matchAll(re)) found.add(m[0]);
  return [...found];
}

export function scanOwnTemplate(def: TemplateDef, o: { keepWords: boolean }, doc?: ProjectDocument): OwnScanResult {
  const findings: OwnScanFinding[] = [];
  const freeName: string[] = [], freeWords: string[] = [];
  const visit = (v: unknown, path: Seg[]) => {
    if (typeof v === 'string') {
      const shape = shapeOf(path);
      if (shape === 'name.he' || shape === 'name.en') { freeName.push(v); return; }
      if (/^texts\.#\.(default|fallback)\.(he|en)$/.test(shape)) {
        const n = nth(path), placeholder = path[3] === 'he' ? OWN_TEMPLATE_WORDS.titlePlaceholder.he(n) : OWN_TEMPLATE_WORDS.titlePlaceholder.en(n);
        if (v === placeholder || onlyLiveTokens(v)) return;
        if (o.keepWords) { freeWords.push(v); return; }
        findings.push({ path: pathText(path), rule: 'not_allowed' });
        return;
      }
      const rule = Object.hasOwn(RULES, shape) ? RULES[shape]! : null;
      if (!rule || !rule(v, path, def)) findings.push({ path: pathText(path), rule: 'not_allowed' });
      return;
    }
    if (Array.isArray(v)) { v.forEach((x, i) => visit(x, [...path, i])); return; }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) visit((v as Record<string, unknown>)[k], [...path, k]);
    // a key of an object is itself a string a template could hide words in: only effect params have keys that are not fixed
    if (v && typeof v === 'object' && !Array.isArray(v) && path.length === 5 && path[2] === 'effects' && path[4] === 'params') {
      const item = (path[0] === 'slots' ? def.slots[Number(path[1])] : def.adjust[Number(path[1])]) as { effects?: { type: string }[] } | undefined;
      const shape = findEffect(item?.effects?.[Number(path[3])]?.type ?? '')?.params.shape as Record<string, unknown> | undefined;
      for (const k of Object.keys(v)) if (!shape || !Object.hasOwn(shape, k)) findings.push({ path: pathText([...path, '<key>']), rule: 'not_allowed' });
    }
  };
  visit(def, []);
  const nameWords = doc ? documentWords(doc, { titles: true }) : [], keptWords = doc && freeWords.length ? documentWords(doc, { titles: false }) : [];
  // the deny check is a cross-check with the document: without one only the allow-list runs
  const nameWarnings = doc ? [...new Set(freeName.flatMap((t) => denyMatches(t, nameWords)))] : [];
  // the titles' own words are what «להשאיר את הטקסט» keeps: the list names the other words of the film found in them
  const keptWordMatches = doc ? [...new Set(freeWords.flatMap((t) => denyMatches(t, keptWords)))] : [];
  return { ok: findings.length === 0, findings, nameWarnings, keptWordMatches };
}
