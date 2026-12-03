/**
 * A .cube that is not a colour table (apps/server ingest.ts) is worded in Hebrew with its next step (visual audit 2026-12-02: the
 * Hebrew error bar showed the server's English, with the parser's quoted keyword scrambled by the bidi algorithm). The message is the
 * server's, built the way ingest.ts builds it.
 */
import { describe, expect, it } from 'vitest';
import { translateRefusal } from './index.ts';

const server = (line: number | null, detail: string) => `this .cube file could not be read as a 3D colour table${line ? ` (line ${line})` : ''}: ${detail}`;

describe('an unreadable colour table', () => {
  it('is worded in Hebrew with the line and the next step, without the parser English', () => {
    const he = translateRefusal('he', server(1, 'Unknown keyword "this"'))!;
    expect(he).toMatch(/טבלת צבע תלת־ממדית/);
    expect(he).toMatch(/שורה 1/);
    expect(he).toMatch(/לייצא את הטבלה שוב/);
    expect(he).not.toMatch(/Unknown|keyword/);
    expect(translateRefusal('he', server(null, 'too large'))).not.toMatch(/שורה/);
    expect(translateRefusal('en', server(1, 'x'))).toBeUndefined();
  });
});
