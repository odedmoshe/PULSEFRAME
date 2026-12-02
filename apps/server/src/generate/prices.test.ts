/**
 * The owner's price rows of «יצירה» (generate/prices.ts) and the backup of the generate settings (backup.ts step 3g): the read date is
 * kept as written, an owner row wins over the catalog's, a malformed file or entry is ignored, and a backup holds generate.json and
 * generate-prices.json but never the service key (connectors/). Synthetic files in a temp folder, deleted after.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GEMINI_GENERATOR } from '@pulseframe/providers';
import { backupDataDir } from '../backup.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { Store } from '../store.ts';
import { GENERATE_FILE } from './contract.ts';
import { readGenerateLimits, writeGenerateLimits } from './limits.ts';
import { effectivePrice, GENERATE_PRICES_FILE, readGeneratePrices, writeGeneratePrice } from './prices.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-prices-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const row = GEMINI_GENERATOR.models[0]!;

describe('owner price rows', () => {
  it('none: the catalog row with its own read date; an owner row wins with the date it was written and is said to be the owner\'s', () => {
    const d = path.join(root, 'a'); fs.mkdirSync(d);
    expect(effectivePrice(GEMINI_GENERATOR, row, '2K', readGeneratePrices(d))).toMatchObject({ usd: 0.0504, readAt: '2026-11-26', owner: false, variant: '2K' });
    writeGeneratePrice(d, { service: 'gemini', model: row.id, variant: '4K' }, 0.2, '2026-10-01', 'my plan');
    const p = effectivePrice(GEMINI_GENERATOR, row, '4K', readGeneratePrices(d));
    expect(p).toMatchObject({ usd: 0.2, readAt: '2026-10-01', owner: true, confirmed: true, note: 'my plan', unit: 'image' });
    expect(p!.source).toContain(GENERATE_PRICES_FILE);
    expect(effectivePrice(GEMINI_GENERATOR, row, '2K', readGeneratePrices(d))).toMatchObject({ owner: false });
    writeGeneratePrice(d, { service: 'gemini', model: row.id, variant: '4K' }, null);
    expect(readGeneratePrices(d)).toEqual({});
  });
  it('a malformed file or entry is ignored (nothing invented); a bad key is refused on write', () => {
    const d = path.join(root, 'b'); fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, GENERATE_PRICES_FILE), '{not json');
    expect(readGeneratePrices(d)).toEqual({});
    fs.writeFileSync(path.join(d, GENERATE_PRICES_FILE), JSON.stringify({ version: 1, prices: { 'gemini/m/2K': { usd: -1, readAt: '2026-12-01' }, '../x/y/z': { usd: 1, readAt: '2026-12-01' }, 'gemini/m/4K': { usd: 0.1, readAt: '2026-12-01' } } }));
    expect(Object.keys(readGeneratePrices(d))).toEqual(['gemini/m/4K']);
    expect(() => writeGeneratePrice(d, { service: '../etc', model: 'm', variant: '2K' }, 1)).toThrow();
  });
});

describe('backup (step 3g)', () => {
  it('the limits and the owner\'s price rows are copied; the key is not; a removed file leaves the next backup', async () => {
    const src = path.join(root, 'data'), dest = path.join(root, 'backup');
    const store = new Store(src);
    store.close();
    writeGenerateLimits(src, { perRequestCents: 40, monthlyCents: null });
    writeGeneratePrice(src, { service: 'gemini', model: row.id, variant: '2K' }, 0.07, '2026-12-02');
    new ConnectorKeyStore(src).write('generate.gemini', 'AIza-backup-secret-123');
    await backupDataDir(src, dest);
    expect(readGenerateLimits(dest)).toEqual({ perRequestCents: 40, monthlyCents: null });
    expect(readGeneratePrices(dest)).toEqual({ [`gemini/${row.id}/2K`]: { usd: 0.07, readAt: '2026-12-02' } });
    const all = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    expect(all(dest).some((f) => fs.readFileSync(f).includes('AIza-backup-secret-123'))).toBe(false);
    fs.rmSync(path.join(src, GENERATE_PRICES_FILE));
    await backupDataDir(src, dest);
    expect(fs.existsSync(path.join(dest, GENERATE_PRICES_FILE))).toBe(false);
    expect(fs.existsSync(path.join(dest, GENERATE_FILE))).toBe(true);
  });
});
