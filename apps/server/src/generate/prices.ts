/**
 * The owner's price rows of «יצירה» (wave 8 generate; verify "Minor": prices are code in providers catalog.ts, the owner can override a
 * row like agent-models.json; decisions: an unknown price is refused until a price row exists). BUILDER W1.
 *
 * - The file `<dataDir>/generate-prices.json` (no secret; backed up by name, backup.ts) holds the owner's own figure for a model's price
 *   variant: `{ "version": 1, "prices": { "<service>/<model>/<variant>": { "usd": 0.06, "readAt": "2026-12-02", "note": "my plan" } } }`.
 * - The read date is KEPT as the owner wrote it (never replaced by "now" when read), so the 30-day stale line (core priceStale) applies to
 *   an owner row as to a catalog row.
 * - An owner row wins over the catalog row of the same variant; a model whose catalog price is unknown (usd null) becomes priced only by
 *   an owner row. A malformed file or entry is ignored (the catalog figure stands; nothing is invented).
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { GeneratorDescriptor, GenModelRow, GenPrice } from '@pulseframe/providers';
import { writePrivateFile } from '../assistant/credential.ts';

export const GENERATE_PRICES_FILE = 'generate-prices.json' as const;
/** The highest USD figure an owner row may carry for one unit (a typing guard, not a policy). */
export const OWNER_PRICE_MAX_USD = 1000;
const Row = z.object({
  usd: z.number().nonnegative().max(OWNER_PRICE_MAX_USD).refine((x) => Number.isFinite(x), 'a finite number'),
  readAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/).max(40),
  note: z.string().max(200).optional(),
}).strict();
export type OwnerPriceRow = z.infer<typeof Row>;
const KEY = /^[a-z0-9][a-z0-9._-]{0,39}\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}\/[A-Za-z0-9._-]{1,24}$/;
export const ownerPriceKey = (service: string, model: string, variant: string): string => `${service}/${model}/${variant}`;

/** Every valid owner row by key; a missing or malformed file is none. */
export function readGeneratePrices(dataDir: string): Record<string, OwnerPriceRow> {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(path.join(dataDir, GENERATE_PRICES_FILE), 'utf8')); } catch { return {}; }
  const prices = (raw as { version?: unknown; prices?: unknown } | null)?.prices;
  if ((raw as { version?: unknown } | null)?.version !== 1 || !prices || typeof prices !== 'object') return {};
  const out: Record<string, OwnerPriceRow> = {};
  for (const [k, v] of Object.entries(prices as Record<string, unknown>)) {
    if (!KEY.test(k)) continue;
    const r = Row.safeParse(v);
    if (r.success) out[k] = r.data;
  }
  return out;
}
/** Set (usd) or remove (null) one owner row; the read date is today's unless given. Returns the rows now stored. */
export function writeGeneratePrice(dataDir: string, key: { service: string; model: string; variant: string }, usd: number | null, readAt = new Date().toISOString().slice(0, 10), note?: string): Record<string, OwnerPriceRow> {
  const k = ownerPriceKey(key.service, key.model, key.variant);
  if (!KEY.test(k)) throw new RangeError('not a price row key');
  const rows = readGeneratePrices(dataDir);
  if (usd === null) delete rows[k];
  else rows[k] = Row.parse({ usd, readAt, ...(note ? { note } : {}) });
  fs.mkdirSync(dataDir, { recursive: true });
  writePrivateFile(path.join(dataDir, GENERATE_PRICES_FILE), `${JSON.stringify({ version: 1, prices: rows }, null, 1)}\n`);
  return rows;
}

/** The price a request is estimated at: the owner's row of that variant, else the catalog's (its 'default' when it has one price). */
export interface EffectivePrice extends GenPrice { variant: string; owner: boolean }
export function effectivePrice(d: GeneratorDescriptor, row: GenModelRow, variant: string, owner: Readonly<Record<string, OwnerPriceRow>>): EffectivePrice | null {
  const v = Object.hasOwn(row.price, variant) ? variant : Object.hasOwn(row.price, 'default') ? 'default' : variant;
  const cat = Object.hasOwn(row.price, v) ? row.price[v]! : null;
  const mine = owner[ownerPriceKey(d.id, row.id, v)];
  if (mine) return { unit: cat?.unit ?? 'image', usd: mine.usd, readAt: mine.readAt, source: `the owner's price (${GENERATE_PRICES_FILE})`, confirmed: true, ...(mine.note ? { note: mine.note } : {}), variant: v, owner: true };
  return cat ? { ...cat, variant: v, owner: false } : null;
}
