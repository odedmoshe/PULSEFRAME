/**
 * The owntemplate interface contract (wave 8, W3). There is no DOM in the unit tests: the section, the schematic and the palette command
 * are rendered to markup or called with a stand-in editor (LABELLED STAND-IN: a minimal Editor with a state, not the real store); the
 * dialog's requests and its 409 handling are read from its source here and driven in the browser by proof:editor-interactions and the
 * a11y states own-template-dialog / own-template-section / toast-in-own-template-dialog.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OwnTemplateSummary, ProjectDocument } from '@pulseframe/core';
import { EditorContext, type Editor } from '../store.ts';
import { OWN_TEMPLATE_TESTIDS } from './ownTemplate.testids.ts';
import { OWN_TEMPLATE_UI_BUILT } from './ownTemplate.contract.ts';
import { OWN_TEMPLATE_COMMANDS } from './ownTemplate.commands.ts';
import { OwnTemplateSection } from './OwnTemplateSection.tsx';
import { OwnTemplateSchematic } from './OwnTemplateSchematic.tsx';

const here = import.meta.dirname;
const src = (f: string) => fs.readFileSync(path.join(here, f), 'utf8');
const doc = (shots: number) => ({ id: 'p', mainSequenceId: 'm', assets: { v: { video: {} } }, sequences: { m: { tracks: [{ kind: 'video', clips: Array.from({ length: shots }, () => ({ type: 'media', assetId: 'v' })) }] } }, settings: { frameRate: { num: 30, den: 1 } } }) as unknown as ProjectDocument;
const standIn = (actor: string | null, shots: number) => {
  const state = { actor, doc: doc(shots), revision: 4, lang: 'en' };
  return { subscribe: () => () => {}, getState: () => state, t: (k: string) => k, openTemplates: () => { state.lang = 'en'; } } as unknown as Editor;
};
const summary = (id: string, available = true): OwnTemplateSummary => ({
  id, version: 1, name: { he: 'שלי', en: 'Mine' }, hint: { he: '', en: '' }, genre: 'montage', designedFor: 'wide', slots: [{ key: 'shot1' }, { key: 'shot2' }] as never, texts: [], seconds: 12,
  needs: { music: 'optional', elements: false, gpu: false, model: null }, available, unavailableReason: available ? null : 'unreadable', method: 'recipe' as never, pack: null, fields: [], liveFields: false, builtinMusic: null,
  own: { madeFrom: 'own-film', axis: 'beats', bpm: 120, keptWords: false, schematic: { unit: 'ticks', meter: 4, lead: 0, slots: [{ len: 384, accept: 'video' }, { len: 384, accept: 'image' }], texts: [{ from: 0, to: 192 }], looks: [] } },
}) as unknown as OwnTemplateSummary;
const render = (actor: string | null, shots: number, templates: OwnTemplateSummary[]) =>
  renderToStaticMarkup(createElement(EditorContext.Provider, { value: standIn(actor, shots) }, createElement(OwnTemplateSection, { lang: 'en', templates, onOpen: () => {}, onDeleted: () => {} })));

describe('owntemplate interface contract', () => {
  it('test ids are unique and start with own-template-', () => {
    const ids = Object.values(OWN_TEMPLATE_TESTIDS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^own-template-[a-z-]+$/);
  });
  it('the interface is built, with its palette command', () => {
    expect(OWN_TEMPLATE_UI_BUILT).toBe(true);
    expect(OWN_TEMPLATE_COMMANDS.map((c) => c.id)).toEqual(['file.saveAsTemplate']);
    expect(OWN_TEMPLATE_COMMANDS[0]!.keys).toEqual([]);
  });
  it('the save button is disabled with «אין בסרט צילומים לשמור» when the main sequence has no shots', () => {
    const html = render('user:local', 0, []);
    expect(html).toMatch(/data-testid="own-template-save"[^>]*disabled/);
    expect(html).toContain('There are no shots to save');
    const live = render('user:local', 3, []);
    expect(live).toContain('data-testid="own-template-save"');
    expect(live).not.toMatch(/data-testid="own-template-save"[^>]*disabled/);
  });
  it('an agent session sees no save button and no delete button, only the cards', () => {
    const html = render('agent:x', 3, [summary('tpl.own-aaa')]);
    expect(html).not.toContain('own-template-save');
    expect(html).not.toContain('own-template-delete');
    expect(html).toContain('data-own="true"');
  });
  it('an own card reuses template-card with data-own, the badge and the schematic; delete is a sibling after the card, not inside it', () => {
    const html = render('user:local', 3, [summary('tpl.own-aaa'), summary('tpl.own-bbb', false)]);
    expect(html).toContain('data-testid="own-template-section"');
    expect((html.match(/data-testid="template-card"[^>]*data-own="true"/g) ?? []).length).toBe(2);
    expect((html.match(/data-testid="own-template-badge"/g) ?? []).length).toBe(2);
    expect(html).toContain('role="img"');
    const card = html.slice(html.indexOf('<button type="button" class="pf-tpl-card'), html.indexOf('</button>', html.indexOf('<button type="button" class="pf-tpl-card')));
    expect(card).not.toContain('own-template-delete');
    expect(html.indexOf('own-template-delete')).toBeGreaterThan(html.indexOf('</button>'));
    expect(html).toContain('unreadable'); // an unavailable own entry says why and is not openable
    expect(html).toMatch(/aria-disabled="true"/);
  });
  it('the schematic is an ltr role=img with the counts, and tells video from picture by words', () => {
    const html = renderToStaticMarkup(createElement(OwnTemplateSchematic, { lang: 'en', schematic: summary('x').own.schematic }));
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('aria-label="The film as a strip: 2 shots, 1 titles, 0 looks"');
    expect(html).toContain('pattern');
    expect(html).toMatch(/>video</);
    expect(html).toMatch(/>picture</);
    expect(html).not.toContain('<img');
  });
  it('the palette command exists for the owner\'s own session with shots only', () => {
    const c = OWN_TEMPLATE_COMMANDS[0]!;
    expect(c.enabled!(standIn('user:local', 2))).toBe(true);
    expect(c.enabled!(standIn('user:local', 0))).toBe(false);
    expect(c.enabled!(standIn('agent:x', 2))).toBe(false);
    expect(c.enabled!(standIn(null, 2))).toBe(false);
  });
  it('the dialog fetches the preview on open and after each keepWords change, always with expectedRevision, and keeps the dialog open on stale_revision', () => {
    const d = src('OwnTemplateDialog.tsx');
    expect(d).toMatch(/useEffect\(\(\) => \{ fetchPreview\(keepWords, rev\); \}, \[keepWords\]\)/);
    expect((d.match(/expectedRevision: (expected|rev)/g) ?? []).length).toBe(2); // preview and save
    expect(d).toContain('previewOwnTemplate');
    expect(d).toContain('saveOwnTemplate');
    expect(d).toMatch(/const fresh = stalePreview\(e\);\s*if \(fresh\) \{ seq\.current\+\+; setPreview\(fresh\)/);
    expect(d.slice(d.indexOf('const save = async'), d.indexOf('const rows ='))).not.toContain('onClose');
    expect(d).toContain("from '../../ds/Dialog.tsx'");
  });
  it('every clip shows in exactly one list: the dialog draws the two lists from the one report and says when it does not hold', () => {
    const d = src('OwnTemplateDialog.tsx');
    expect(d).toContain('rows.problems');
    expect(d).toContain('data-code={r.code}');
    expect(d).toContain('data-code={r.kind}');
  });
  it('no site reads a clip\'s type or words', () => {
    for (const f of ['OwnTemplateDialog.tsx', 'OwnTemplateSection.tsx', 'OwnTemplateSchematic.tsx']) expect(src(f)).not.toMatch(/type === 'text'|kind === 'text'/);
  });
});
