/**
 * Where the in-editor agent's OUTPUT tokens go, and the effort setting (owner's cost report of 2026-12-01, second pass). An ESTIMATE,
 * labelled everywhere it is shown.
 *
 * Output tokens are thinking + visible text + tool-call arguments (Anthropic counts all three in usage.output_tokens; the editor's
 * ledger keeps only that total). What can be MEASURED without a provider: the tool-call arguments a run wrote (the steps keep every
 * call's input), at characters / 4. What cannot: thinking and the model's own wording. Those come from OUTPUT_ASSUMPTIONS below,
 * numbers chosen by the editor (no source: no real provider call was made to measure them), kept in one place so every printed
 * estimate uses the same ones and says so.
 */
import { AGENT_CHARS_PER_TOKEN } from './agentCost.ts';
import type { AgentModelRow } from './agentModels.ts';

/** The owner's three words (core AGENT_EFFORTS keeps the same list: apps/server/src/agentContracts.test.ts keeps them equal). */
export const AGENT_EFFORT_LEVELS = ['economical', 'regular', 'thorough'] as const;
export type AgentEffort = (typeof AGENT_EFFORT_LEVELS)[number];
/** The default: the cheapest level that still uses tools (Anthropic's `low` keeps tool use: the claude-api skill, effort). */
export const DEFAULT_AGENT_EFFORT: AgentEffort = 'economical';
/** The wire word each level maps to where a provider takes one (Anthropic output_config.effort; the OpenAI-style reasoning_effort). */
export const EFFORT_WIRE: Readonly<Record<AgentEffort, 'low' | 'medium' | 'high'>> = Object.freeze({ economical: 'low', regular: 'medium', thorough: 'high' });
/** Output tokens a turn may write at each level (max_tokens): enough for a turn of several calls, never the model's 128K. */
export const EFFORT_MAX_OUTPUT_TOKENS: Readonly<Record<AgentEffort, number>> = Object.freeze({ economical: 4096, regular: 8192, thorough: 16384 });

/**
 * ASSUMPTIONS (not measured; no provider was called): thinking tokens per model turn at each wire effort, and the visible text a
 * turn writes. `narration*` is the text between tool calls and the closing summary before the 2026-12-01 output rules of the system
 * prompt (a sentence or two per turn) and after them (none between calls; a summary of a few lines).
 */
export const OUTPUT_ASSUMPTIONS = Object.freeze({
  thinkingPerTurn: Object.freeze({ low: 150, medium: 450, high: 700 }),
  narrationPerTurnBefore: 60,
  finalSummaryBefore: 200,
  narrationPerTurnAfter: 0,
  finalSummaryAfter: 80,
});
/** The provider's own default effort when the request names none (the claude-api skill: medium on Opus 5.5 and Haiku 5.5, high elsewhere). */
export function defaultWireEffort(providerId: string, model: string): 'low' | 'medium' | 'high' {
  if (providerId === 'anthropic' && /^claude-(opus-5-5|haiku-5-5)/.test(model)) return 'medium';
  return providerId === 'anthropic' ? 'high' : 'medium';
}

/** Estimated output tokens of a call's arguments as the model writes them ({"name":…,"input":…} JSON, characters / 4). */
export function toolArgTokens(call: { name: string; input: unknown }): number {
  return Math.ceil(JSON.stringify({ name: call.name, input: call.input }).length / AGENT_CHARS_PER_TOKEN);
}
export interface OutputSplit { turns: number; thinking: number; text: number; toolArgs: number; total: number }
/**
 * The output of a run's model turns by part. `toolArgs` is measured from the turns' calls (chars / 4); thinking and text are
 * OUTPUT_ASSUMPTIONS at `wire` effort, `rules` = before or after the prompt's output rules.
 */
export function outputSplit(turns: readonly { toolCalls: readonly { name: string; input: unknown }[] }[], wire: 'low' | 'medium' | 'high', rules: 'before' | 'after'): OutputSplit {
  const A = OUTPUT_ASSUMPTIONS;
  const toolArgs = turns.reduce((n, t) => n + t.toolCalls.reduce((m, c) => m + toolArgTokens(c), 0), 0);
  const thinking = turns.length * A.thinkingPerTurn[wire];
  const text = rules === 'before' ? turns.length * A.narrationPerTurnBefore + A.finalSummaryBefore : turns.length * A.narrationPerTurnAfter + A.finalSummaryAfter;
  return { turns: turns.length, thinking, text, toolArgs, total: thinking + text + toolArgs };
}

/** Input of a run by cache part (the measurement test's simulated Anthropic cache), in tokens. */
export interface InputProfile { uncached: number; cacheRead: number; cacheWrite: number }
export interface CostParts { inputCents: number; cacheReadCents: number; cacheWriteCents: number; outputCents: number; totalCents: number }
/** A run's dollars by part at a row's prices (cache priced as input where the row has no cache price: an upper bound); null = no price. */
export function costParts(row: Pick<AgentModelRow, 'priceInPerMTok' | 'priceOutPerMTok' | 'priceCacheReadPerMTok' | 'priceCacheWritePerMTok'>, input: InputProfile, outputTokens: number): CostParts | null {
  if (row.priceInPerMTok === null || row.priceOutPerMTok === null) return null;
  const c = (tok: number, perM: number) => (tok * perM) / 1e4;
  const p: CostParts = { inputCents: c(input.uncached, row.priceInPerMTok), cacheReadCents: c(input.cacheRead, row.priceCacheReadPerMTok ?? row.priceInPerMTok), cacheWriteCents: c(input.cacheWrite, row.priceCacheWritePerMTok ?? row.priceInPerMTok), outputCents: c(outputTokens, row.priceOutPerMTok), totalCents: 0 };
  p.totalCents = p.inputCents + p.cacheReadCents + p.cacheWriteCents + p.outputCents;
  return p;
}
