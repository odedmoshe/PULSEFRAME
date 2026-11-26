/** Lead contract of «ציור חי» in the editor (wave 8 ink pre-pass): ids, words, the mode's keys and its free shortcut. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INK_HE } from '@pulseframe/i18n';
import { COMMANDS, MULTICAM_COMMANDS } from '../commands.ts';
import { INK_TESTIDS } from './ink.testids.ts';
import { inkT } from './ink.strings.ts';
import { INK_COMMAND_ID, INK_MODE_CHORD, inkKeyAction } from './inkKeys.ts';
import { INK_UI_BUILT } from './InkMode.tsx';
import { handleInkKey, type KeyLike } from './inkKeyHandler.ts';
import { inkSession } from './inkSession.ts';
import { INK_MODE } from './inkKeys.ts';

const read = (rel: string) => fs.readFileSync(path.join(import.meta.dirname, rel), 'utf8');

describe('ink editor contract', () => {
  it('test ids are unique and kebab-case', () => {
    const ids = Object.values(INK_TESTIDS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^ink-[a-z0-9-]+$/);
  });
  it('inkT reads every ink.* word in both languages and fills placeholders', () => {
    for (const key of Object.keys(INK_HE).filter((k) => k.startsWith('ink.')).map((k) => k.slice(4))) for (const lang of ['he', 'en'] as const) expect(inkT(lang)(key), `${lang} ${key}`).not.toBe(key);
    expect(inkT('he')('strokesCount', { n: 3 })).toBe('3 קווים');
  });
  it('Shift+D is bound by no command but the mode\'s own (once W3 adds it)', () => {
    const takers = [...COMMANDS, ...MULTICAM_COMMANDS].filter((c) => c.keys.includes(INK_MODE_CHORD)).map((c) => c.id);
    expect(takers.filter((id) => id !== INK_COMMAND_ID)).toEqual([]);
    if (!INK_UI_BUILT) expect(takers).toEqual([]); else expect(takers).toEqual([INK_COMMAND_ID]);
  });
  it('inside the mode no key reaches the command table: trim, duration, undo and play are caught', () => {
    expect(inkKeyAction('BracketLeft')).toEqual({ do: 'width', step: -1 });
    expect(inkKeyAction('BracketRight')).toEqual({ do: 'width', step: 1 });
    expect(inkKeyAction('KeyD')).toEqual({ do: 'swallow' });
    expect(inkKeyAction('Mod+KeyZ')).toEqual({ do: 'undoStroke' });
    expect(inkKeyAction('Mod+Shift+KeyZ')).toEqual({ do: 'swallow' });
    expect(inkKeyAction('Space')).toEqual({ do: 'spaceHint' });
    expect(inkKeyAction('Enter')).toEqual({ do: 'done' });
    expect(inkKeyAction('Enter', true)).toEqual({ do: 'control' });
    expect(inkKeyAction('Escape')).toEqual({ do: 'cancel' });
    expect(inkKeyAction('Digit2')).toEqual({ do: 'brush', brush: 'highlighter' });
    expect(inkKeyAction('Digit4')).toEqual({ do: 'swallow' });
    expect(inkKeyAction(INK_MODE_CHORD)).toEqual({ do: 'leave' });
    // every default binding of the command table is either one of the mode's own actions or caught
    for (const c of [...COMMANDS, ...MULTICAM_COMMANDS]) for (const k of c.keys) expect(['swallow', 'width', 'undoStroke', 'spaceHint', 'done', 'cancel', 'brush', 'leave', 'control'], k).toContain(inkKeyAction(k).do);
    const reachTimeline = [...COMMANDS].flatMap((c) => c.keys).filter((k) => inkKeyAction(k).do === 'control' && !/^(Shift\+)?(Tab|Arrow|Home|End)/.test(k));
    expect(reachTimeline).toEqual([]);
  });
  it('the mode\'s capture listener stops every key but control, and the dispatcher skips while the mode is on', () => {
    const calls: string[] = [];
    const ev = (code: string, o: Partial<KeyLike> = {}): KeyLike => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault: () => calls.push('p'), stopImmediatePropagation: () => calls.push('s'), ...o });
    for (const [code, o] of [['BracketLeft', {}], ['KeyD', {}], ['KeyZ', { ctrlKey: true }], ['Space', {}], ['Enter', {}], ['Escape', {}], ['Digit1', {}], ['KeyS', {}], ['KeyD', { shiftKey: true }]] as const) {
      calls.length = 0; const seen: string[] = [];
      expect(handleInkKey(ev(code, o), false, (a) => seen.push(a.do)), code).toBe(true);
      expect(calls, code).toEqual(['p', 's']);
      expect(seen, code).toHaveLength(1);
    }
    // a key left to a focused control is neither stopped nor acted on
    calls.length = 0;
    expect(handleInkKey(ev('Enter'), true, () => calls.push('act'))).toBe(false);
    expect(handleInkKey(ev('ArrowLeft'), false, () => calls.push('act'))).toBe(false);
    expect(calls).toEqual([]);
    // a held key acts once
    const acts: string[] = [];
    handleInkKey(ev('KeyZ', { ctrlKey: true }), false, (a) => acts.push(a.do)); handleInkKey(ev('KeyZ', { ctrlKey: true, repeat: true }), false, (a) => acts.push(a.do));
    expect(acts).toEqual(['undoStroke']);
    // INK_MODE.on follows the session; App.tsx's dispatcher returns on it, and the mode listens in the CAPTURE phase
    inkSession.set(true); expect(INK_MODE.on).toBe(true); inkSession.set(false); expect(INK_MODE.on).toBe(false);
    expect(read('../../App.tsx')).toMatch(/if \(INK_MODE\.on\) return;/);
    expect(read('InkMode.tsx')).toMatch(/addEventListener\('keydown', onKey, true\)/);
  });
  it('after pen-up the ghost holds the session as add_ink with play all (C2); nothing is stored before «סיום» (source-level wiring; behaviour: inkMath.test.ts «the session ghost»; pixels: proof I17)', () => {
    const src = read('InkMode.tsx');
    expect(src).toMatch(/editor\.showGhost\(ghostDocument\(doc, list, L\.current\.start\)\)/);
    // pen-up: finishCapture (ghost) runs in `up`, and the wet canvas is cleared there
    expect(src.slice(src.indexOf('const up =')).split('\n').slice(0, 10).join('\n')).toMatch(/finishCapture[\s\S]*redrawWet\(null\)/);
  });
  it('«סיום» is exactly one commit of add_ink with play drawn; leaving with strokes asks first and confirming commits nothing (source-level; behaviour: inkMath.test.ts «Done»; end to end: proof I9)', () => {
    const src = read('InkMode.tsx');
    expect(src.match(/editor\.commit\(/g)).toHaveLength(1);
    expect(src).toMatch(/commitSession\(\(ops, label\) => editor\.commit\(ops, label\), l\.strokes, l\.start\)/);
    const leave = src.slice(src.indexOf('const requestLeave'), src.indexOf('const keepDrawing'));
    expect(leave).toMatch(/setPhase\('confirm'\)/);
    expect(leave).not.toMatch(/commit/);
    expect(src.slice(src.indexOf('const confirmYes'), src.indexOf('const done'))).not.toMatch(/commit/);
  });
});
