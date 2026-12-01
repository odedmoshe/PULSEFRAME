/**
 * The privacy scan of an own definition (wave 8 owntemplate, builder W1; verifier C2f; proof check K11). Synthetic, labelled test
 * data. A finding names a path, never the value.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, captureOwnTemplate, createProject, scanOwnTemplate, type Asset, type ProjectDocument, type TemplateDef } from './index.ts';

const R30 = { num: 30, den: 1 };
const hash = (n: number) => `sha256:${n.toString(16).padStart(64, '0')}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' };
let seq = 1;
const image = (id: string, name: string): Asset => ({ id, kind: 'image', name, contentHash: hash(seq++), byteSize: 100, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 1920, height: 1080, codec: 'png', hasAlpha: false }, provenance: prov });
const video = (id: string, name: string): Asset => ({ id, kind: 'video', name, contentHash: hash(seq++), byteSize: 100, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(30, 1), video: { width: 1920, height: 1080, frameRate: R30, codec: 'h264', rotation: 0, frameCount: null }, provenance: prov });
const fr = (f: number) => T.frameTime(f, R30);
let n = 0;
const run = (doc: ProjectDocument, op: string, args: Record<string, unknown>) => {
  const r = applyTransaction(doc, [{ op, args }], { idSeed: `s${n++}_`, actor: 'test' });
  return { doc: r.doc, out: (r.results[0] as { output?: Record<string, unknown> }).output ?? {} };
};

/** A film whose files have telling names (one is color.mp4), with a person, a caption, titles and looks with colour effects. */
function film(): ProjectDocument {
  let doc = createProject({ id: 'prj_scan', name: 'Grandma Ruth 80', width: 1920, height: 1080, frameRate: R30 });
  doc.assets.ast_one = image('ast_one', 'IMG_2041 Ruth.png');
  doc.assets.ast_two = video('ast_two', 'color.mp4');
  doc.people = { per_r: { id: 'per_r', name: 'Ruthie', birthDate: null } };
  const a = run(doc, 'add_clip', { assetId: 'ast_one', trackId: 'trk_video', start: fr(0), duration: fr(30) });
  const b = run(a.doc, 'add_clip', { assetId: 'ast_two', trackId: 'trk_video', start: fr(30), duration: fr(30), withLinkedAudio: false });
  doc = run(b.doc, 'add_effect', { clipId: b.out.clipId, type: 'color.grade', params: { exposure: 0.2 } }).doc;
  doc = run(doc, 'add_effect', { clipId: a.out.clipId, type: 'stylize.duotone', params: { dark: '#112233' } }).doc;
  doc = run(doc, 'add_text', { trackId: 'trk_text', text: 'Ruth turns eighty · 12.05.2026', start: fr(5), duration: fr(40), presetId: 'neon-pink' }).doc;
  doc = run(doc, 'add_adjustment', { span: { start: fr(0), duration: fr(60) }, effects: [{ type: 'color.adjust', params: { saturation: 1.2 } }] }).doc;
  return doc;
}
const capture = (doc: ProjectDocument, keepWords: boolean, name = 'Warm look') => captureOwnTemplate(doc, { name, genre: 'celebration', lang: 'en', keepWords }).def;

describe('scanOwnTemplate: the allow-list holds every string leaf (C2f)', () => {
  it('a captured definition passes; with the words off nothing of the film is in it', () => {
    const doc = film();
    const def = capture(doc, false);
    expect(scanOwnTemplate(def, { keepWords: false }, doc)).toEqual({ ok: true, findings: [], nameWarnings: [], keptWordMatches: [] });
    expect(JSON.stringify(def)).not.toMatch(/Ruth|IMG_2041|ast_one|ast_two|12\.05|Grandma/);
  });
  it('an asset named color.mp4 does not refuse a template that carries color.* effects: the deny check runs on free-text leaves only (K11)', () => {
    const doc = film();
    const def = capture(doc, false);
    expect(def.slots.flatMap((s) => s.effects ?? []).map((e) => e.type)).toContain('color.grade');
    expect(def.adjust[0]!.effects[0]!.type).toBe('color.adjust');
    expect(scanOwnTemplate(def, { keepWords: false }, doc).ok).toBe(true);
  });
  it('an injected file name in an effect string param is not allowed, named by its path only (the value is absent from the finding)', () => {
    const doc = film();
    const def = structuredClone(capture(doc, false)) as TemplateDef;
    def.slots[0]!.effects![0]!.params = { ...def.slots[0]!.effects![0]!.params, dark: 'IMG_2041 Ruth.png' };
    const r = scanOwnTemplate(def, { keepWords: false }, doc);
    expect(r.ok).toBe(false);
    expect(r.findings).toEqual([{ path: 'slots[0].effects[0].params.dark', rule: 'not_allowed' }]);
    expect(JSON.stringify(r)).not.toContain('IMG_2041');
  });
  it('fail closed: a free string anywhere else, a word in a title when the words are off, an unknown param key, an element', () => {
    const doc = film();
    const base = capture(doc, false);
    const cases: [string, (d: TemplateDef) => void][] = [
      ['hint.en', (d) => { d.hint.en = 'Ruth\'s 80th'; }],
      ['slots[1].role.he', (d) => { d.slots[1]!.role.he = 'צילום 7'; }],
      ['texts[0].default.en', (d) => { d.texts[0]!.default.en = 'Ruth turns eighty'; }],
      ['texts[0].style.fontFamily', (d) => { d.texts[0]!.style!.fontFamily = 'Ruth Hand'; }],
      ['slots[0].effects[0].params.<key>', (d) => { (d.slots[0]!.effects![0]!.params as Record<string, unknown>).ruth = 1; }],
      ['slots[1].tag', (d) => { d.slots[1]!.tag = 'ruth'; }],
      ['pack', (d) => { (d as { pack?: string }).pack = 'pack.ruth'; }],
      ['music.builtin', (d) => { d.music.builtin = 'music.ruth'; }],
    ];
    for (const [path, mutate] of cases) {
      const def = structuredClone(base) as TemplateDef;
      mutate(def);
      const r = scanOwnTemplate(def, { keepWords: false }, doc);
      expect(r.findings.map((f) => f.path), path).toContain(path);
      expect(r.ok).toBe(false);
    }
  });
  it('the placeholders, role words, hint and live tokens of FIELD_NAMES are allowed; a person token is not', () => {
    const doc = film();
    const def = structuredClone(capture(doc, false)) as TemplateDef;
    def.texts[0]!.default = { he: '{hebrewDate} {year}', en: '{date:numeric}' };
    expect(scanOwnTemplate(def, { keepWords: false }).ok).toBe(true);
    def.texts[0]!.default = { he: '{name:per_r}', en: '{name:per_r}' };
    expect(scanOwnTemplate(def, { keepWords: false }).findings.map((f) => f.path)).toEqual(['texts[0].default.he', 'texts[0].default.en']);
  });
});

describe('scanOwnTemplate: the deny check on the free-text leaves', () => {
  it('the name the owner typed: words of the film are warnings, never a refusal (names, stems, people, dates)', () => {
    const doc = film();
    const def = capture(doc, false, 'Ruthie IMG_2041 Ruth 12.05.2026');
    const r = scanOwnTemplate(def, { keepWords: false }, doc);
    expect(r.ok).toBe(true);
    expect(r.nameWarnings).toEqual(expect.arrayContaining(['ruthie', 'ruth', '12.05.2026']));
  });
  it('kept words: allowed, and the other words of the film found in them are listed for the dialog (asset names, people, dates)', () => {
    const doc = film();
    const def = capture(doc, true);
    expect(def.texts[0]!.default.en).toBe('Ruth turns eighty · 12.05.2026');
    const r = scanOwnTemplate(def, { keepWords: true }, doc);
    expect(r.ok).toBe(true);
    expect(r.keptWordMatches).toEqual(['12.05.2026']);
    const named = structuredClone(def) as TemplateDef;
    named.texts[0]!.default = { he: 'Ruthie', en: 'see IMG_2041 Ruth.png' };
    expect(scanOwnTemplate(named, { keepWords: true }, doc).keptWordMatches).toEqual(expect.arrayContaining(['ruthie', 'img_2041 ruth.png', 'img_2041 ruth']));
    // with the words off the same definition is refused: its words are not allowed there
    expect(scanOwnTemplate(def, { keepWords: false }, doc).findings.map((f) => f.path)).toEqual(['texts[0].default.he', 'texts[0].default.en']);
  });
  it('without a document only the allow-list runs', () => {
    const def = capture(film(), true);
    expect(scanOwnTemplate(def, { keepWords: true })).toMatchObject({ ok: true, nameWarnings: [], keptWordMatches: [] });
  });
});
