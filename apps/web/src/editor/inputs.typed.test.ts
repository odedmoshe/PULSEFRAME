/**
 * Every text field the editor's shared look should style says its type. The editor's field look (theme.css, inspector.css and the
 * dialogs' sheets) is written for `input[type='text']`, `[type='number']` and `[type='search']`: an `<input>` with no type and no
 * class of its own fell through to the browser's default grey box (visual audit 2026-12-02: Settings «תיקיית הגיבוי» showed as a
 * flat grey bar, so did the library folder, the access panel, the projects dialog's name fields and the multicam speaker names).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.dirname(new URL(import.meta.url).pathname);
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) ? [p] : []; });

describe('text fields carry a type or a class of their own', () => {
  it('no bare <input> in the editor', () => {
    const bare: string[] = [];
    for (const f of files(path.join(root, '..'))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/<input\b([\s\S]*?)\/>/g)) if (!/\btype=/.test(m[1]!) && !/\bclassName=/.test(m[1]!)) bare.push(`${path.relative(root, f)}: ${m[0].slice(0, 60)}`);
    }
    expect(bare).toEqual([]);
  });
});

describe('file pickers are the editor\'s own buttons', () => {
  it('every <input type="file"> is hidden or sits in a .file / import button label (the browser\'s «No file chosen» is English)', () => {
    const bare: string[] = [];
    for (const f of files(path.join(root, '..'))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/<input\b[\s\S]*?\/>/g)) {
        if (!/type="file"/.test(m[0])) continue;
        if (/\shidden[\s>/]/.test(m[0])) continue;
        const before = src.slice(Math.max(0, m.index! - 600), m.index!);
        const label = before.lastIndexOf('<label'), closed = before.lastIndexOf('</label>');
        if (label > closed && /<label[^>]*className=[{"'`][^>]*\b(file|pf-bw-import)\b/.test(before.slice(label))) continue;
        bare.push(`${path.relative(root, f)}: ${m[0].slice(0, 70)}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
