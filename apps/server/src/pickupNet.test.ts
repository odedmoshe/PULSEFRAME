import fs from 'node:fs';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { PICKUP_NAME_CASES, PICKUP_RANGE_CASES, PICKUP_DEFAULTS } from './pickupContracts.ts';
import { contentDisposition, createCoverage, dateIn, parseRange, pickupFileName, pickupFileOf, rfc8187 } from './pickupNet.ts';
import type { JobRow } from './store.ts';

describe('§5 ranges: every PICKUP_RANGE_CASES row', () => {
  const size = 2000;
  for (const c of PICKUP_RANGE_CASES) {
    const h = c.range(size);
    it(String(h).slice(0, 40), () => {
      const got = parseRange(h ?? undefined, size, PICKUP_DEFAULTS.maxRangeHeaderBytes);
      const want = c.expect(size);
      if (want === 'whole') expect(got).toBeNull();
      else if (want === 416) expect(got).toBe('unsatisfiable');
      else expect(got).toEqual({ start: want[0], end: want[1] });
    });
  }
});

describe('§11 names (C4)', () => {
  for (const c of PICKUP_NAME_CASES) it(JSON.stringify(c.raw).slice(0, 40), () => expect(pickupFileName(c.raw, null)).toBe(c.name));
  it('a detail joins with " - "; a 300-character Hebrew name, emoji and every bidi control', () => {
    expect(pickupFileName('סרט', 'אנכי')).toBe('סרט - אנכי');
    expect(pickupFileName('ש'.repeat(300), null)).toBe('ש'.repeat(80));
    expect(pickupFileName('‫א⁦ב‏ג؜ד‮', null)).toBe('אבגד');
    expect(pickupFileName('🎉🎂', null)).toBe('🎉🎂');
  });
  it('rfc8187 encodes \' ( ) * ! too', () => expect(rfc8187("ג'(a)*!")).toBe('%D7%92%27%28a%29%2A%21'));
  it('C4: "\\r\\nSet-Cookie: x=1" never reaches a header', () => {
    const name = pickupFileName('\r\nSet-Cookie: x=1', null);
    const cd = contentDisposition(name, 'mp4', '2026-12-01');
    expect(cd).toBe("attachment; filename=\"pulseframe-2026-12-01.mp4\"; filename*=UTF-8''Set-Cookie%20x%3D1.mp4");
    expect(/[\r\n]/.test(cd)).toBe(false);
  });
  it('the ASCII date is in the home zone', () => expect(dateIn('2026-11-30T22:30:00.000Z', 'Asia/Jerusalem')).toBe('2026-12-01'));
});

describe('§6 coverage', () => {
  it('merges touching and overlapping intervals; complete only for exactly [0, size)', () => {
    const c = createCoverage();
    c.add(100, 200); c.add(0, 50);
    expect(c.complete(200)).toBe(false);
    c.add(50, 100);
    expect(c.intervals).toEqual([[0, 200]]);
    expect(c.complete(200)).toBe(true);
    expect(c.complete(201)).toBe(false);
  });
  it('past the cap a range is not counted (under-reports only)', () => {
    const c = createCoverage(2);
    c.add(0, 1); c.add(5, 6); c.add(10, 11);
    expect(c.intervals.length).toBe(2);
  });
});

describe('§10 sendable', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/pf-pickupnet-`);
  fs.writeFileSync(`${dir}/job_a.mp4`, Buffer.alloc(1234));
  const job = (over: Partial<JobRow> & { output?: unknown } = {}): JobRow => ({ id: 'job_a', projectId: 'prj_a', type: 'export', actor: 'user:local', status: 'succeeded', stage: null, attempt: 1, input: { snapshot: { name: 'סרט' }, manifest: { options: {} } }, output: { file: 'job_a.mp4', mimeType: 'video/mp4', bytes: 1234, manifest: { output: { width: 1920, height: 1080, frames: 90, frameRate: { num: 30, den: 1 } } } }, error: null, createdAt: '', updatedAt: '2026-12-01T10:00:00.000Z', ...over });
  const store = { outDir: dir };
  it('a finished server export is sendable, with its facts', () => expect(pickupFileOf(store, job())).toMatchObject({ ext: 'mp4', bytes: 1234, seconds: 3, width: 1920, height: 1080, name: 'סרט', detail: null }));
  it('every reason', () => {
    expect(pickupFileOf(store, job({ type: 'analysis' }))).toEqual({ reason: 'not_an_export' });
    expect(pickupFileOf(store, job({ status: 'running' }))).toEqual({ reason: 'not_finished' });
    expect(pickupFileOf(store, job({ output: { location: 'client-download', mimeType: 'video/mp4' } }))).toEqual({ reason: 'browser_route' });
    expect(pickupFileOf(store, job({ output: { file: 'job_a.mp4', mimeType: 'video/mp4', bytes: 99 } }))).toEqual({ reason: 'file_missing' });
    expect(pickupFileOf(store, job({ output: { file: 'gone.mp4', mimeType: 'video/mp4', bytes: 1234 } }))).toEqual({ reason: 'file_missing' });
    expect(pickupFileOf(store, job({ output: { file: 'job_a.mp4', mimeType: 'text/vtt', bytes: 1234 } }))).toEqual({ reason: 'type_not_sendable' });
  });
});
