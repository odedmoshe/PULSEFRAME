/**
 * `pnpm agent:costs` (owner's report of 2026-12-01, row 1): READ-ONLY totals of the in-editor agent's runs from the editor's own
 * rows (agent_runs, agent_steps), to set beside the provider's bill. Per run: model calls, the provider's own token counts by part
 * (input not cached, read from the cache, written to the cache, output; thinking is inside output), what the editor's ledger
 * counted, and the same tokens priced again from the model table WITH the cache prices (an estimate: the table's prices, not a
 * bill). Before 2026-12-01 the ledger priced input and output only, so cache tokens were missing from its total.
 * Opens the database read-only; writes nothing; prints no goal text unless asked (--goals), never a key (none is in these rows).
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { AGENT_EFFORT_LEVELS, AGENT_MODEL_TABLE, AGENT_PROVIDER_PRESETS, AgentModelTableSchema, anthropicTakesEffort, costCents, costParts, defaultWireEffort, EFFORT_WIRE, mergeModelTable, OUTPUT_ASSUMPTIONS, type AgentEffort, type AgentModelRow, type CostParts, type InputProfile } from '@pulseframe/providers';
import { AGENT_OWNER_MODELS_FILE } from './keys.ts';

export interface RunCost {
  runId: string; createdAt: string; providerId: string; model: string; /** the run's effort level; null for runs written before it existed */ effort: string | null; status: string; stopReason: string | null; stepsUsed: number;
  calls: number; callsUnknown: number; input: number; cacheRead: number; cacheWrite: number; output: number;
  /** the editor's ledger total for the run (agent_runs.spent_cents) */ ledgerCents: number;
  /** the same tokens at the table's prices with cache reads and writes priced (estimate); null = no priced row */ repricedCents: number | null;
  tools: Record<string, number>; goal?: string;
}

/** Totals of the newest `limit` runs (all when null), newest first. */
export function costReport(db: Database.Database, rows: readonly AgentModelRow[], opts: { limit?: number | null; goals?: boolean } = {}): RunCost[] {
  const hasEffort = (db.prepare('PRAGMA table_info(agent_runs)').all() as { name: string }[]).some((c) => c.name === 'effort'); // read-only: an older database has no column
  const runs = db.prepare(`SELECT id, created_at, provider_id, model, ${hasEffort ? 'effort' : 'NULL AS effort'}, status, stop_reason, steps_used, spent_cents, goal FROM agent_runs ORDER BY created_at DESC${opts.limit ? ' LIMIT ?' : ''}`).all(...(opts.limit ? [opts.limit] : [])) as any[];
  const steps = db.prepare('SELECT kind, model, tool FROM agent_steps WHERE run_id = ? ORDER BY n');
  return runs.map((r) => {
    const out: RunCost = { runId: r.id, createdAt: r.created_at, providerId: r.provider_id, model: r.model, effort: r.effort ?? null, status: r.status, stopReason: r.stop_reason ?? null, stepsUsed: r.steps_used, calls: 0, callsUnknown: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, ledgerCents: Math.round(r.spent_cents * 10000) / 10000, repricedCents: null, tools: {}, ...(opts.goals ? { goal: r.goal } : {}) };
    const row = rows.find((x) => x.providerId === r.provider_id && x.id === r.model) ?? null;
    let cents: number | null = row ? 0 : null;
    for (const s of steps.all(r.id) as any[]) {
      if (s.kind === 'tool' && s.tool) { const t = JSON.parse(s.tool) as { tool?: string }; if (t.tool) out.tools[t.tool] = (out.tools[t.tool] ?? 0) + 1; continue; }
      if (s.kind !== 'model' || !s.model) continue;
      const m = JSON.parse(s.model) as { usage?: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number } | null; cost?: { unknown?: boolean } };
      if (m.cost?.unknown) out.callsUnknown++;
      if (!m.usage) continue;
      out.calls++;
      out.input += m.usage.inputTokens; out.output += m.usage.outputTokens; out.cacheRead += m.usage.cacheReadTokens ?? 0; out.cacheWrite += m.usage.cacheWriteTokens ?? 0;
      if (cents !== null) { const c = costCents(row, m.usage); cents = c === null ? null : cents + c; }
    }
    out.repricedCents = cents === null ? null : Math.round(cents * 10000) / 10000;
    return out;
  });
}

export function formatReport(list: readonly RunCost[]): string {
  const usd = (c: number | null) => (c === null ? 'no price' : `$${(c / 100).toFixed(4)}`);
  const n = (x: number) => x.toLocaleString('en-US');
  const lines = list.map((r) => [
    `${r.runId}  ${r.createdAt}  ${r.providerId}/${r.model}${r.effort ? ` (${r.effort})` : ''}  ${r.status}${r.stopReason ? ` (${r.stopReason})` : ''}  steps ${r.stepsUsed}, model calls ${r.calls}${r.callsUnknown ? ` (+${r.callsUnknown} with the answer lost: cost unknown)` : ''}`,
    `  tokens: input ${n(r.input)} · read from cache ${n(r.cacheRead)} · written to cache ${n(r.cacheWrite)} · output ${n(r.output)} (thinking is inside output)`,
    `  editor ledger ${usd(r.ledgerCents)} · repriced with cache prices ${usd(r.repricedCents)} (ESTIMATE from the model table; the provider's bill decides)`,
    `  tool calls: ${Object.entries(r.tools).sort((a, b) => b[1] - a[1]).map(([t, k]) => `${t} ${k}`).join(', ') || 'none'}`,
    ...(r.goal !== undefined ? [`  goal: ${r.goal}`] : []),
  ].join('\n'));
  const sum = (f: (r: RunCost) => number) => list.reduce((s, r) => s + f(r), 0);
  const priced = list.every((r) => r.repricedCents !== null);
  lines.push(`TOTAL of ${list.length} run(s): input ${n(sum((r) => r.input))} · cache read ${n(sum((r) => r.cacheRead))} · cache write ${n(sum((r) => r.cacheWrite))} · output ${n(sum((r) => r.output))}; editor ledger ${usd(sum((r) => r.ledgerCents))}; repriced ${priced ? usd(sum((r) => r.repricedCents!)) : 'not every run has a priced row'}`);
  return lines.join('\n\n');
}

/** The model table as the server answers it: built-in rows with the owner's (agent-models.json) merged in, read-only. */
export function tableFor(dataDir: string): AgentModelRow[] {
  try {
    const own = AgentModelTableSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dataDir, AGENT_OWNER_MODELS_FILE), 'utf8')));
    return mergeModelTable(AGENT_MODEL_TABLE, own.success ? own.data : []);
  } catch { return [...AGENT_MODEL_TABLE]; }
}

// ---------- the typical-run ESTIMATE (`pnpm agent:costs --estimate`) ----------
/**
 * The typical 16-turn run of apps/server/src/agentCost.test.ts ("background music, a title, check, export"), as measured there with
 * the MOCK scripted model: input tokens by cache part (the simulated Anthropic cache, chars / 4) and the tool-call arguments its turns
 * wrote. The test fails when the measurement moves more than 10 % away from these numbers (then they are pinned again).
 */
export const TYPICAL_RUN = Object.freeze({ turns: 16, input: Object.freeze({ uncached: 0, cacheRead: 109_487, cacheWrite: 15_200 }) as InputProfile, toolArgTokens: 314 });
export interface EstimateRow { providerId: string; model: string; label: string; effort: AgentEffort | 'before'; wire: string; outputTokens: number; parts: CostParts }
/**
 * Per priced model of the table: the typical run BEFORE this pass (no effort sent: the provider's default; no output rules in the
 * prompt) and at each effort level now. Output = measured tool arguments + OUTPUT_ASSUMPTIONS for thinking and text at the wire effort
 * the adapter sends (where it sends none, the provider's default). An ESTIMATE from the price table and the assumptions, not a bill.
 */
export function estimateTable(rows: readonly AgentModelRow[], run: { turns: number; input: InputProfile; toolArgTokens: number } = TYPICAL_RUN): EstimateRow[] {
  const A = OUTPUT_ASSUMPTIONS;
  const out: EstimateRow[] = [];
  for (const r of rows) {
    const preset = AGENT_PROVIDER_PRESETS.find((p) => p.id === r.providerId);
    if (!preset || r.priceInPerMTok === null || r.priceOutPerMTok === null) continue;
    const takes = preset.family === 'anthropic-messages' ? anthropicTakesEffort(r.id) : !!preset.reasoningEffort;
    const dflt = defaultWireEffort(r.providerId, r.id);
    const line = (effort: AgentEffort | 'before') => {
      const sent = effort !== 'before' && takes;
      const wire = sent ? EFFORT_WIRE[effort as AgentEffort] : dflt;
      const text = effort === 'before' ? run.turns * A.narrationPerTurnBefore + A.finalSummaryBefore : run.turns * A.narrationPerTurnAfter + A.finalSummaryAfter;
      const outputTokens = run.turns * A.thinkingPerTurn[wire] + text + run.toolArgTokens;
      out.push({ providerId: r.providerId, model: r.id, label: r.label, effort, wire: sent ? wire : `${wire} (default, not sent)`, outputTokens, parts: costParts(r, run.input, outputTokens)! });
    };
    line('before');
    for (const e of AGENT_EFFORT_LEVELS) line(e);
  }
  return out;
}
export function formatEstimate(list: readonly EstimateRow[]): string {
  const d = (c: number) => `$${(c / 100).toFixed(4)}`;
  const head = ['model', 'effort', 'wire effort', 'input', 'cache read', 'cache write', 'output (tokens)', 'total'];
  const lines = list.map((e) => [`${e.providerId}/${e.model}`, e.effort, e.wire, d(e.parts.inputCents), d(e.parts.cacheReadCents), d(e.parts.cacheWriteCents), `${d(e.parts.outputCents)} (${e.outputTokens.toLocaleString('en-US')})`, d(e.parts.totalCents)].join('  '));
  return [
    `ESTIMATE of the typical ${TYPICAL_RUN.turns}-turn run from the model table's prices, NOT a bill. Input: measured with the MOCK scripted model (chars / 4, Anthropic cache simulated; cache priced as input where the table has no cache price). Output: tool arguments measured; thinking and text are assumptions (OUTPUT_ASSUMPTIONS), not measured. "before" = no effort sent and no output rules in the prompt.`,
    head.join('  '), ...lines,
  ].join('\n');
}
