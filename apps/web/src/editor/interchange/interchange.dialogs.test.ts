/**
 * The two dialogs, without a DOM (there is none in the unit tests; the browser rows are packages/evals/src/interchange-ui.rows.ts, run by the
 * integrator). Markup of the pure parts through react-dom/server, and the wiring of the handlers read from the source, as TemplateDialog.focus.test.ts does.
 * The notes and plans below are LABELLED STAND-INS typed by hand.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { NoteGroups } from './NoteGroups.tsx';
import { groupNotes, effectiveBinding, type MediaRow } from './interchange.logic.ts';
import { interchangeStrings } from './interchange.strings.ts';
import { INTERCHANGE_TESTIDS as TID } from './interchange.testids.ts';

const dir = import.meta.dirname;
const src = (n: string) => fs.readFileSync(path.join(dir, n), 'utf8');
const R = { num: 30, den: 1 };

describe('«מה עובר ומה לא» markup', () => {
  const notes = [
    { code: 'ix_title_dropped' as const, level: 'dropped' as const, count: 4, at: T.frameTime(60, R), detail: { name: 'כותרת‮' } },
    { code: 'ix_gain_metadata' as const, level: 'info' as const, count: 1, at: null },
    { code: 'ix_transition_approx' as const, level: 'approximated' as const, count: 2, at: null },
  ];
  it('folds approximated and dropped groups, keeps information open, shows counts and «מעבר» only for a note with a time', () => {
    const S = interchangeStrings('he');
    const html = renderToStaticMarkup(createElement(NoteGroups, { groups: groupNotes(notes), S, onJump: () => undefined }));
    expect((html.match(/<details/g) ?? []).length).toBe(2);
    expect(html).toContain(`data-testid="${TID.note('ix_title_dropped')}"`);
    expect(html).toContain(`data-testid="${TID.noteJump('ix_title_dropped')}"`);
    expect(html).not.toContain(`data-testid="${TID.noteJump('ix_gain_metadata')}"`);
    expect(html).not.toContain(`data-testid="${TID.noteJump('ix_transition_approx')}"`);
    expect(html).toContain(S.note('ix_title_dropped'));
    expect(html).toContain('<bdi dir="ltr">× 4</bdi>');
    expect(html).not.toContain('‮');
    expect(html).toContain(S.jump);
  });
  it('an import plan has no sequence yet: no «מעבר» at all when no jump handler is given', () => {
    const html = renderToStaticMarkup(createElement(NoteGroups, { groups: groupNotes(notes), S: interchangeStrings('en') }));
    expect(html).not.toContain('interchange-note-jump');
  });
  it('no notes: one calm line, no list', () => {
    const html = renderToStaticMarkup(createElement(NoteGroups, { groups: [], S: interchangeStrings('en') }));
    expect(html).not.toContain('<ul');
    expect(html).toContain('No notes');
  });
});

describe('the export dialog\'s wiring', () => {
  const code = src('HandoffDialog.tsx');
  it('«הורדה» downloads the answer\'s own text as a Blob under its fileName (exportBlob), with no second request', () => {
    const at = code.indexOf('const download = () =>');
    const body = code.slice(at, code.indexOf('\n  };', at));
    expect(body).toMatch(/exportBlob\(answer\)/);
    expect(body).toMatch(/saveBlob\(blob, fileName\)/);
    expect(body).not.toMatch(/fetch|interchangeApi/);
  });
  it('the SRT button shows only for a sequence with captions and goes through the existing captions route', () => {
    expect(code).toMatch(/withCaptions && <Button data-testid=\{TID\.downloadCaptions\}/);
    expect(src('interchange.captions.ts')).toContain('/captions?');
  });
  it('has no export-sheet tile and no title-marker tick box (cut by the lead, 2026-12-02)', () => {
    expect(code).not.toMatch(/type="checkbox"|titleMarkers|addMarkers/);
    expect(src('InterchangeMenuItems.tsx')).not.toMatch(/exportSheet|DESTINATIONS/);
  });
  it('the format cards are a radio group with arrow keys and a roving tab stop', () => {
    expect(code).toMatch(/role="radiogroup"/); expect(code).toMatch(/role="radio"/); expect(code).toMatch(/tabIndex=\{format === f \? 0 : -1\}/);
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) expect(code).toContain(`'${k}'`);
  });
});

describe('the import dialog\'s wiring', () => {
  const code = src('ImportTimelineDialog.tsx');
  it('«לבדוק שוב» plans again from the stored file text, keeping the owner\'s choices', () => {
    const at = code.indexOf('const again = () =>');
    const body = code.slice(at, code.indexOf('\n', at));
    expect(body).toMatch(/planFor\(file, choices\)/);
    expect(code).toMatch(/data-testid=\{TID\.checkAgain\}[^>]*onClick=\{again\}/);
  });
  it('a name binding shows «לפי שם — לבדוק» on its row', () => {
    const row: MediaRow = { ref: 'm1', name: 'a.mov', binding: { ref: 'm1', assetId: 'a1', how: 'name' } };
    expect(effectiveBinding(row, {}).how).toBe('name');
    expect(interchangeStrings('he').byName).toBe('לפי שם — לבדוק');
    expect(code).toMatch(/b\.how === 'name' \? S\.byName/);
    expect(code).toMatch(/data-how=\{b\.how\}/);
  });
  it('the import sends the plan\'s revision, reloads, opens the new sequence\'s tab and offers an undo toast; a stale revision plans again', () => {
    expect(code).toMatch(/importBody\(plan, file\.content, file\.name, choices, state\.lang\)/);
    expect(code.indexOf('editor.load(projectId)')).toBeLessThan(code.indexOf('editor.setActiveSequence(r.sequenceId)'));
    expect(code).toMatch(/kind: 'undo'[\s\S]*?undoes: r\.transactionId/);
    expect(code).toMatch(/isStale\(e\)\) \{ setStale\(true\); await planFor\(file, choices\)/);
  });
  it('has no add-file button (cut by the lead, 2026-12-02): files are added through the existing media import', () => {
    expect(code).not.toMatch(/importFiles|uploadMedia|addFile|api\.upload/);
    expect(interchangeStrings('en').addViaLibrary).toMatch(/media import/);
  });
});

describe('focus and keyboard', () => {
  it('no dialog file defers a focus to a timer; closing puts the focus back on the File menu button in the same task', () => {
    for (const n of ['HandoffDialog.tsx', 'ImportTimelineDialog.tsx', 'InterchangeHost.tsx', 'InterchangeMenuItems.tsx', 'interchange.state.ts']) expect(src(n), n).not.toMatch(/setTimeout|requestAnimationFrame|queueMicrotask/);
    const st = src('interchange.state.ts');
    expect(st.indexOf('back.focus()')).toBeLessThan(st.indexOf('interchangeSurface.set(null)'));
    expect(st).toContain('data-testid="file-menu"');
    expect(src('InterchangeMenuItems.tsx')).toMatch(/props\.close\(\); fileMenuButton\(\)\?\.focus\(\); openInterchange/);
  });
});
