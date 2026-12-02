/** The interchange contract (wave 8 interchange, lead pre-pass): caps, the internal op, the untrusted-name cleaning (C12, complete). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { listOps } from '../ops.ts';
import { ApplyTimelineImportArgsSchema, cleanIxName, IX_LIMITS, ixBasename, IxTimelineSchema, TIMELINE_IMPORT_OP } from './contract.ts';
import './importOp.ts';

const t = (f: number) => T.frameTime(f, { num: 30, den: 1 });

describe('interchange contract', () => {
  it('apply_timeline_import is registered INTERNAL (so neither prompt digest moves, verify C7)', () => {
    const op = listOps().find((o) => o.name === TIMELINE_IMPORT_OP);
    expect(op?.internal).toBe(true);
  });
  it('the op args cap the clips at 2,000 over all tracks', () => {
    const clip = (k: number) => ({ key: `t0c${k}`, assetId: 'ast_a', start: t(k), duration: t(1), sourceIn: T.ZERO, gain: 1 });
    const args = (n: number) => ({ name: 'x', fileName: 'x.otio', tracks: [{ kind: 'video', name: 'V1', clips: Array.from({ length: n }, (_, k) => clip(k)) }], markers: [], steps: [] });
    expect(ApplyTimelineImportArgsSchema.safeParse(args(IX_LIMITS.maxClips)).success).toBe(true);
    expect(ApplyTimelineImportArgsSchema.safeParse(args(IX_LIMITS.maxClips + 1)).success).toBe(false);
  });
  it('the neutral form caps clips over all tracks and is strict', () => {
    const item = { kind: 'clip', name: 'a', media: null, at: t(0), duration: t(1), sourceIn: T.ZERO, enabled: true };
    const tl = (per: number, tracks: number) => ({ name: 'x', rate: { num: 30, den: 1 }, gridRate: { num: 30, den: 1 }, tracks: Array.from({ length: tracks }, () => ({ kind: 'video', name: 'V', enabled: true, items: Array.from({ length: per }, () => item) })), markers: [], media: [] });
    expect(IxTimelineSchema.safeParse(tl(1000, 2)).success).toBe(true);
    expect(IxTimelineSchema.safeParse(tl(1000, 3)).success).toBe(false);
    expect(IxTimelineSchema.safeParse({ ...tl(1, 1), extra: 1 }).success).toBe(false);
  });
  it('cleanIxName strips controls, bidi overrides and isolates and lone surrogates; NFC; caps by code point (C12)', () => {
    expect(cleanIxName('a\u0000b\u001Fc\u007F\u0085d')).toBe('abcd');
    expect(cleanIxName('\u202Eevil\u202C \u2066x\u2069')).toBe('evil x');
    expect(cleanIxName('x\uD800y\uDC00z')).toBe('xyz');
    expect(cleanIxName('😀😀😀', 2)).toBe('😀😀');
    expect(cleanIxName('e\u0301')).toBe('\u00E9');
    expect(cleanIxName('  שלום  ')).toBe('שלום');
  });
  it('ixBasename takes the last component, decodes percent-encoding when valid, never more', () => {
    expect(ixBasename('file://localhost/E:/media/IMG%202041.MOV')).toBe('IMG 2041.MOV');
    expect(ixBasename('C:\\clips\\a.mov')).toBe('a.mov');
    expect(ixBasename('../../etc/passwd')).toBe('passwd');
    expect(ixBasename('http://127.0.0.1:1/x?y=1#z')).toBe('x');
    expect(ixBasename('bad%E0%A4%A.mov')).toBe('bad%E0%A4%A.mov');
    expect(ixBasename('a%2F..%2Fb.mov')).toBe('b.mov');
  });
  it('the interchange folder is pure: no fs, net, http, child_process or fetch in any non-test file (the reader never opens or fetches, C14)', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const bad: string[] = [];
    for (const n of fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
      const text = fs.readFileSync(path.join(dir, n), 'utf8');
      if (/from ['"](node:)?(fs|net|http|https|dgram|child_process|fs\/promises)['"]|\bfetch\(|\bXMLHttpRequest\b|\brequire\(/.test(text)) bad.push(n);
    }
    expect(bad).toEqual([]);
  });
});
