/**
 * `pnpm agent:costs` reads the editor's own rows read-only and prints per-run totals by part (owner's report of 2026-12-01).
 * The rows here are written by hand as a labelled fixture; nothing is a provider's answer.
 */
import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { AGENT_MODEL_TABLE } from '@pulseframe/providers';
import { ensureAgentTables } from './agent/contract.ts';
import { costReport, estimateTable, formatEstimate, formatReport } from './agent/costsReport.ts';

describe('agent:costs (fixture rows)', () => {
  it('sums the steps\' usage by part, keeps the ledger figure and reprices the cache tokens from the table', () => {
    const db = new Database(':memory:');
    ensureAgentTables(db);
    db.prepare("INSERT INTO agent_runs (id, project_id, actor, started_by, goal, provider_id, model, status, steps_used, spent_cents, start_revision, job_id, created_at) VALUES ('run_a','p','agent:run_a','user:local','secret goal','anthropic','claude-opus-5-5','succeeded',2,1.2,0,'j','2026-12-01T10:00:00Z')").run();
    const step = db.prepare("INSERT INTO agent_steps (run_id, n, kind, status, model, tool, started_at) VALUES ('run_a', ?, ?, 'done', ?, ?, '')");
    step.run(1, 'model', JSON.stringify({ usage: { inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 20_000 }, cost: { cents: 60, unknown: false } }), null);
    step.run(2, 'tool', null, JSON.stringify({ tool: 'render_frame' }));
    step.run(3, 'model', JSON.stringify({ usage: null, cost: { cents: null, unknown: true } }), null);
    const [r] = costReport(db, AGENT_MODEL_TABLE);
    expect(r).toMatchObject({ calls: 1, callsUnknown: 1, input: 100_000, cacheRead: 1_000_000, cacheWrite: 20_000, output: 10_000, ledgerCents: 1.2, tools: { render_frame: 1 } });
    // 0.1 M × $4 + 1 M × $0.20 + 0.02 M × $5 + 0.01 M × $20 = $0.90
    expect(r!.repricedCents).toBeCloseTo(90, 6);
    const text = formatReport([r!]);
    expect(text).toContain('read from cache 1,000,000');
    expect(text).toContain('ESTIMATE');
    expect(text).not.toContain('secret goal');
  });

  it('--estimate: the typical run per priced model, before and at each effort level, input / cache read / cache write / output apart, labelled an estimate', () => {
    const list = estimateTable(AGENT_MODEL_TABLE);
    const opus = (e: string) => list.find((x) => x.model === 'claude-opus-5-5' && x.effort === e)!;
    expect(opus('economical').wire).toBe('low');
    expect(opus('before').wire).toMatch(/not sent/);
    expect(opus('economical').parts.outputCents).toBeLessThan(opus('before').parts.outputCents / 2);
    expect(opus('economical').parts.cacheReadCents).toBe(opus('before').parts.cacheReadCents); // effort changes output, not input
    for (const e of list) expect(e.parts.totalCents).toBeCloseTo(e.parts.inputCents + e.parts.cacheReadCents + e.parts.cacheWriteCents + e.parts.outputCents, 9);
    // a provider whose request takes no effort field (OpenAI's Chat Completions here): every level costs the same and says why
    const gpt = list.filter((x) => x.model === 'gpt-6.1-terra' && x.effort !== 'before');
    expect(new Set(gpt.map((x) => x.outputTokens)).size).toBe(1);
    expect(gpt[0]!.wire).toMatch(/not sent/);
    const text = formatEstimate(list);
    expect(text).toContain('NOT a bill');
    expect(text).toContain('cache read');
  });
});
