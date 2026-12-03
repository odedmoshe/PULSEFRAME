/**
 * Download names built from typed words (whole-system audit 2026-12-02, round 2): stills, timeline files, archives (http.ts uses the
 * same helpers), the phone pickup; Content-Disposition carries the UTF-8 name in filename* (RFC 8187) and an ASCII fallback.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { asciiFallback, attachmentDisposition, downloadNameOf } from './downloadName.ts';
import { stillFileName } from './export.ts';
import { ixFileName } from './interchange/runtime.ts';
import { pickupFileName } from './pickupNet.ts';

describe('Windows-safe download names', () => {
  it('stills: a device name, refused characters and a trailing dot', () => {
    const img = (name: string) => ({ name, kind: 'image' as const, video: undefined, image: { width: 10, height: 10 } }) as any;
    expect(stillFileName(img('CON.jpg'), 0, 'png')).toBe('_CON.png');
    expect(stillFileName(img('a:b?.jpg'), 0, 'jpeg')).toBe('a_b_.jpg');
    expect(stillFileName(img('ים 🌊..jpg'), 0, 'png')).toBe('ים 🌊.png');
    expect(stillFileName(img('.jpg'), 0, 'png')).toBe('picture.png');
    void T;
  });
  it('timeline files and the pickup name: device names', () => {
    expect(ixFileName('NUL', '.otio')).toBe('_NUL.otio');
    expect(ixFileName('aux.', '.xml')).toBe('_aux.xml');
    expect(pickupFileName('COM1', null)).toBe('_COM1');
    expect(pickupFileName('הסרט', 'גרסה קצרה')).toBe('הסרט - גרסה קצרה');
  });
  it('Content-Disposition: ASCII fallback plus the UTF-8 name (RFC 8187: \' ( ) * ! encoded too)', () => {
    const h = attachmentDisposition("טיול (2) it's.tar", 'project.tar');
    expect(h).toBe(`attachment; filename="project.tar"; filename*=UTF-8''%D7%98%D7%99%D7%95%D7%9C%20%282%29%20it%27s.tar`);
    expect(() => new Headers({ 'content-disposition': h })).not.toThrow();
    expect(asciiFallback('ש"\\x')).toBe('_x');
    const d = downloadNameOf('LPT1', '.pfskill.json');
    expect(d.fileName).toBe('_LPT1.pfskill.json');
    expect(d.disposition).toContain(`filename*=UTF-8''_LPT1.pfskill.json`);
  });
});
