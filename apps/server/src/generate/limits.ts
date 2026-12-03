/**
 * Money of «יצירה» (wave 8 generate; verify C1–C3; decisions «generate» Money). LEAD PRE-PASS, COMPLETE — the builders call it and do
 * not change it. Modelled on Governance.reserveAssistant and agent/ledger.ts, NOT on Governance.reserve / settleFor:
 *
 * - One budget_ledger row per provider request, id `<jobId>:gen<n>` (core generationLedgerId), for EVERY principal including the owner.
 *   The id never equals a job id, so Governance.settleFor (WHERE job_id = <jobId>) can never settle a generate row at its estimate, and
 *   a canceled job with attempt 0 can never release money already sent (C3).
 * - Group: an agent's ledgerGroup (its grant with a budget, else `open-agents`); the owner's own session `generate-owner`.
 * - One `.immediate()` transaction checks, in order: the per-request limit (the request's whole estimate, all its rows), the monthly
 *   generate limit (every principal's generate rows of the UTC month, by the id pattern: agent rows sit under `open-agents`), and for an
 *   agent the agents' budget (its grant's budget, or the owner-wide agentBudgetCents; the group's model calls count too). Over any →
 *   402 spend_limit_reached / budget_exceeded with the numbers, and nothing is written (so nothing is sent).
 * - A request with an unknown price never reaches here (generate_price_unknown): cents must be a whole number ≥ 1.
 * - settle at the provider-reported cost when its usage maps to the price unit, else at the reservation (COALESCE); release when
 *   nothing was charged (refused before generating, never sent); unknown when sent and the answer was lost or canceled after sending —
 *   counted until the owner releases it through POST /api/v1/jobs/:ledgerId/budget/release (Governance.releaseUnknown, existing route).
 * These are spend limits the owner set, not approval gates: inside them nobody is asked.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_GENERATE_LIMITS, GENERATE_JOB_TYPE, GENERATION_LEDGER_LIKE, generationLedgerId, GenerateLimitsBodySchema, type GenerateLimits, type GenerateLimitsAnswer } from '@pulseframe/core';
import { writePrivateFile } from '../assistant/credential.ts';
import { OPEN_AGENTS_LEDGER } from '../autonomy.ts';
import { ledgerGroup } from '../agent/ledger.ts';
import type { Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { GENERATE_FILE, GENERATE_OWNER_LEDGER, generateError } from './contract.ts';

const nowIso = (at?: number) => new Date(at ?? Date.now()).toISOString();
/** Which ledger group pays: an agent's grant or the owner-wide agents' group; the owner's own session its own group (not a gate). */
export const generationGroup = (p: Principal): string => (p.kind === 'agent' ? ledgerGroup(p) : GENERATE_OWNER_LEDGER);

/** The UTC month of `at` as 'YYYY-MM' and its bounds. */
export function generationMonth(at = Date.now()): { month: string; from: string; to: string } {
  const d = new Date(at);
  const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return { month: from.toISOString().slice(0, 7), from: from.toISOString(), to: to.toISOString() };
}
/** Every principal's generate rows of the month: settled actual, and reserved + unknown (held). */
export function generationMonthSpend(store: Store, at = Date.now()): { month: string; spentCents: number; heldCents: number } {
  const m = generationMonth(at);
  const r = store.db.prepare("SELECT COALESCE(SUM(CASE WHEN state = 'settled' THEN actual_cents ELSE 0 END),0) AS spent, COALESCE(SUM(CASE WHEN state IN ('reserved','unknown') THEN reserved_cents ELSE 0 END),0) AS held FROM budget_ledger WHERE job_id LIKE ? AND created_at >= ? AND created_at < ?").get(GENERATION_LEDGER_LIKE, m.from, m.to) as { spent: number; held: number };
  return { month: m.month, spentCents: r.spent, heldCents: r.held };
}
/** The group's settled + held cents (all its rows: model calls and generate requests alike), as agent/ledger.ts counts it. */
function groupUsed(store: Store, group: string): number {
  return (store.db.prepare("SELECT COALESCE(SUM(CASE WHEN state = 'settled' THEN actual_cents WHEN state IN ('reserved','unknown') THEN reserved_cents ELSE 0 END),0) AS n FROM budget_ledger WHERE grant_id = ?").get(group) as { n: number }).n;
}

export interface GenerationReservation {
  jobId: string;
  /** one entry per provider request (1-based n): its estimated cents; their sum is the request's estimate */ requests: number[];
  limits: GenerateLimits;
  /** the owner-wide agents' budget (autonomy.ts agentBudgetCents; null = none) */ agentBudgetCents: number | null;
  at?: number;
}
/** Reserve every provider request of one job, or nothing (see the header). Returns the ledger ids written. */
export function reserveGeneration(store: Store, p: Principal, r: GenerationReservation): string[] {
  if (r.requests.length === 0 || r.requests.some((c) => !Number.isInteger(c) || c < 1)) throw new ApiError(400, 'invalid_request', 'a reservation is a whole, positive number of cents per request', { requests: r.requests }, 'A request with an unknown price is refused before it reaches the ledger (generate_price_unknown).');
  const total = r.requests.reduce((a, b) => a + b, 0);
  if (total > r.limits.perRequestCents) throw generateError('spendLimit', { limit: 'per_request', limitCents: r.limits.perRequestCents, requestedCents: total }, 'per-request', r.limits.perRequestCents, total);
  const group = generationGroup(p);
  const ids = r.requests.map((_, i) => generationLedgerId(r.jobId, i + 1));
  store.db.transaction(() => {
    if (r.limits.monthlyCents !== null) {
      const m = generationMonthSpend(store, r.at);
      if (m.spentCents + m.heldCents + total > r.limits.monthlyCents) throw generateError('spendLimit', { limit: 'monthly', month: m.month, limitCents: r.limits.monthlyCents, spentCents: m.spentCents, heldCents: m.heldCents, requestedCents: total }, 'monthly', r.limits.monthlyCents, total);
    }
    if (group !== GENERATE_OWNER_LEDGER) {
      const budget = group === OPEN_AGENTS_LEDGER ? r.agentBudgetCents : p.grant?.budgetCents ?? null;
      const used = groupUsed(store, group);
      if (budget !== null && used + total > budget) throw new ApiError(402, 'budget_exceeded', 'this request would pass the agents\' budget', { budgetCents: budget, usedCents: used, requestedCents: total }, 'The owner raises the agents\' budget in Settings › Access, or clears it.');
    }
    const at = nowIso(r.at);
    const ins = store.db.prepare('INSERT INTO budget_ledger (job_id, grant_id, reserved_cents, state, created_at, updated_at) VALUES (?,?,?,?,?,?)');
    r.requests.forEach((c, i) => ins.run(ids[i]!, group, c, 'reserved', at, at));
  }).immediate();
  return ids;
}
/** Settled: the provider-reported cents when usage maps to the price unit, else the reservation (null). Only a 'reserved' row. */
export function settleGeneration(store: Store, jobId: string, n: number, actualCents: number | null): boolean {
  if (actualCents !== null && (!Number.isInteger(actualCents) || actualCents < 0)) throw new ApiError(400, 'invalid_request', 'an actual cost is a whole, non-negative number of cents', { actualCents });
  return store.db.prepare("UPDATE budget_ledger SET state = 'settled', actual_cents = COALESCE(?, reserved_cents), updated_at = ? WHERE job_id = ? AND state = 'reserved'").run(actualCents, nowIso(), generationLedgerId(jobId, n)).changes === 1;
}
/** Nothing was charged: never sent (link refused, not connected), or refused by the service before generating. */
export function releaseGeneration(store: Store, jobId: string, n: number): boolean {
  return store.db.prepare("UPDATE budget_ledger SET state = 'released', updated_at = ? WHERE job_id = ? AND state = 'reserved'").run(nowIso(), generationLedgerId(jobId, n)).changes === 1;
}
/** Sent and the answer lost, canceled after sending, a crash during the call: counted until the owner releases it. */
export function markGenerationUnknown(store: Store, jobId: string, n: number): boolean {
  return store.db.prepare("UPDATE budget_ledger SET state = 'unknown', updated_at = ? WHERE job_id = ? AND state = 'reserved'").run(nowIso(), generationLedgerId(jobId, n)).changes === 1;
}
/** The job's rows in request order. */
export function generationLedger(store: Store, jobId: string): { id: string; n: number; state: string; reservedCents: number; actualCents: number | null }[] {
  const prefix = `${jobId}:gen`;
  const rows = store.db.prepare('SELECT job_id AS id, state, reserved_cents AS reservedCents, actual_cents AS actualCents FROM budget_ledger WHERE substr(job_id, 1, ?) = ?').all(prefix.length, prefix) as { id: string; state: string; reservedCents: number; actualCents: number | null }[];
  return rows.map((r) => ({ ...r, n: Number(r.id.slice(prefix.length)) })).filter((r) => Number.isInteger(r.n)).sort((a, b) => a.n - b.n);
}
/** The month's held rows ('unknown'), oldest first, with how the job ended (null when its project was deleted). */
export function generationHeld(store: Store, at = Date.now()): GenerateLimitsAnswer['held'] {
  const m = generationMonth(at);
  const rows = store.db.prepare("SELECT l.job_id AS ledgerId, l.reserved_cents AS cents, l.created_at AS at, j.status AS status FROM budget_ledger l LEFT JOIN jobs j ON j.id = substr(l.job_id, 1, instr(l.job_id, ':gen') - 1) AND j.type = ? WHERE l.job_id LIKE ? AND l.state = 'unknown' AND l.created_at >= ? AND l.created_at < ? ORDER BY l.created_at, l.job_id").all(GENERATE_JOB_TYPE, GENERATION_LEDGER_LIKE, m.from, m.to) as { ledgerId: string; cents: number; at: string; status: string | null }[];
  return rows.map((r) => ({ ...r, jobId: r.ledgerId.slice(0, r.ledgerId.lastIndexOf(':gen')) }));
}

// ---------------------------------------------------------------- the owner's limits (no secret; generate.json)
export function readGenerateLimits(dataDir: string): GenerateLimits {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, GENERATE_FILE), 'utf8')) as { limits?: unknown };
    const r = GenerateLimitsBodySchema.safeParse(raw.limits);
    if (!r.success) return { ...DEFAULT_GENERATE_LIMITS };
    return { perRequestCents: r.data.perRequestCents ?? DEFAULT_GENERATE_LIMITS.perRequestCents, monthlyCents: r.data.monthlyCents === undefined ? DEFAULT_GENERATE_LIMITS.monthlyCents : r.data.monthlyCents };
  } catch { return { ...DEFAULT_GENERATE_LIMITS }; }
}
/** The owner's switch (PUT /api/v1/generate/limits, ownerKeeps in routes.ts). Absent fields keep their value. */
export function writeGenerateLimits(dataDir: string, body: unknown): GenerateLimits {
  const r = GenerateLimitsBodySchema.safeParse(body ?? {});
  if (!r.success) throw new ApiError(400, 'invalid_request', 'perRequestCents is a whole number of cents from 1, monthlyCents a whole number of cents or null for no monthly limit', { issues: r.error.issues }, 'Send {"perRequestCents":100,"monthlyCents":500} or {"monthlyCents":null}.');
  const cur = readGenerateLimits(dataDir);
  const next: GenerateLimits = { perRequestCents: r.data.perRequestCents ?? cur.perRequestCents, monthlyCents: r.data.monthlyCents === undefined ? cur.monthlyCents : r.data.monthlyCents };
  fs.mkdirSync(dataDir, { recursive: true });
  writePrivateFile(path.join(dataDir, GENERATE_FILE), `${JSON.stringify({ version: 1, limits: next }, null, 1)}\n`);
  return next;
}
export function generateLimitsAnswer(store: Store, dataDir: string, at = Date.now()): GenerateLimitsAnswer {
  const m = generationMonthSpend(store, at);
  return { limits: readGenerateLimits(dataDir), month: m.month, spentCents: m.spentCents, heldCents: m.heldCents, held: generationHeld(store, at) };
}
