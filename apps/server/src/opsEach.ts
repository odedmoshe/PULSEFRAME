/**
 * The compact form of apply_transaction (owner's cost report of 2026-12-01, second pass: a model pays for every character of the
 * arguments it writes). An op entry may carry `each`: the server writes one op per value, so the same change on many items is
 * written once with a list of ids, and many similar items once with only what differs. It is expanded BEFORE the transaction is
 * validated: the result is an ordinary list of registered ops, committed as one revision through Store.commit like any other.
 */
import { z } from 'zod';
import { ApiError } from './store.ts';

/** The most ops one transaction takes (the same as apply_transaction's own list limit, after expansion). */
export const MAX_TX_OPS = 200;

export const OpEntrySchema = z.object({
  op: z.string(),
  args: z.record(z.string(), z.unknown()),
  each: z.object({
    key: z.string().min(1).max(64).optional().describe('An argument name: each value becomes args[key] (for example "clipId" with a list of clip ids). Without key, each value is an object merged over args'),
    values: z.array(z.unknown()).min(1).max(MAX_TX_OPS),
  }).strict().optional().describe('Compact form: one op per value, sharing args (the same change on many items, or many items that differ in a few fields). Expanded by the server into ordinary ops in one transaction'),
}).strict();
export type OpEntry = z.infer<typeof OpEntrySchema>;

/** The entries with `each` expanded into ordinary {op, args} ops, in order; refused when a value is not an object without key, or past MAX_TX_OPS. */
export function expandOpEntries(entries: readonly OpEntry[]): { op: string; args: Record<string, unknown> }[] {
  const out: { op: string; args: Record<string, unknown> }[] = [];
  for (const [i, e] of entries.entries()) {
    if (!e.each) { out.push({ op: e.op, args: e.args }); continue; }
    for (const [k, v] of e.each.values.entries()) {
      if (e.each.key !== undefined) { out.push({ op: e.op, args: { ...e.args, [e.each.key]: v } }); continue; }
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError(400, 'bad_each', `ops[${i}].each.values[${k}] is not an object, and each has no key`, { index: i, value: k }, 'Give each.key (an argument name) for a list of plain values, or make every value an object of arguments.');
      out.push({ op: e.op, args: { ...e.args, ...(v as Record<string, unknown>) } });
    }
  }
  if (out.length > MAX_TX_OPS) throw new ApiError(400, 'too_many_ops', `the transaction expands to ${out.length} ops; at most ${MAX_TX_OPS} are taken at once`, { ops: out.length, max: MAX_TX_OPS }, `Split it into transactions of at most ${MAX_TX_OPS} ops.`);
  return out;
}
