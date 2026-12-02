/**
 * The top bar's Export while a linked format is on screen (journey audit 2026-12-02): working in «אנכי 9:16» and pressing Export
 * opened the sheet on the 16:9 master, and the file came out 1920×1080. The sheet now opens on the format being viewed; back on
 * the master, it opens on the master again (unless something else, such as the audience panel, chose a version on purpose).
 * Node only: the sheet's pick is read through readExportPick, nothing renders.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openExportSheet, readExportPick } from './ExportSheet.tsx';

describe('openExportSheet follows the format on screen', () => {
  it('a viewed linked format is chosen alone; back on the master the master is chosen again', () => {
    openExportSheet({ viewed: 'var_v' });
    expect(readExportPick().keys).toEqual(['variant:var_v']);
    openExportSheet({ viewed: null });
    expect(readExportPick().keys).toEqual(['master']);
  });
  it('a version chosen on purpose (the audience panel) is kept by a later open from the master', () => {
    openExportSheet({ variantId: 'var_calm' });
    openExportSheet({ viewed: null });
    expect(readExportPick().keys).toEqual(['variant:var_calm']);
    openExportSheet({ viewed: 'var_v' });
    expect(readExportPick().keys).toEqual(['variant:var_v']);
  });
  it('the top bar button, the file menu and the command (Ctrl+E) pass the viewed format', () => {
    const header = fs.readFileSync(path.join(import.meta.dirname, 'Header.tsx'), 'utf8');
    expect(header.match(/openExportSheet\(\{ viewed: state\.viewVariantId \?\? null \}\)/g)?.length).toBe(2);
    const sheet = fs.readFileSync(path.join(import.meta.dirname, 'ExportSheet.tsx'), 'utf8');
    expect(sheet).toMatch(/openExportSheet\(askedDest \? \{ destination: askedDest \} : \{ viewed: state\.viewVariantId \?\? null \}\)/);
  });
});
