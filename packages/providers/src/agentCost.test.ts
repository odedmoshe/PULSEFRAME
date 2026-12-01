/**
 * The cost fixes on the wire (owner's report of 2026-12-01, row 1): the family A converter moves a cache breakpoint with the
 * conversation, cache tokens are priced from the table, the OpenAI-style usage counts the uncached input only, and malformed tool
 * calls of small local models are repaired. Pure: no socket.
 */
import { describe, expect, it } from 'vitest';
import { AGENT_MODEL_TABLE, costCents, suggestedModel } from './agentModels.ts';
import { fromOpenAIChatResponse, repairToolJson, toAnthropicRequest, toolCallsInText, type AgentTurnRequest } from './agentModel.ts';
import { anthropicPieces, imageTokens, simulateAnthropicCache } from './agentCost.ts';

const base = (messages: AgentTurnRequest['messages'], extra: Partial<AgentTurnRequest> = {}): AgentTurnRequest => ({
  system: 'S'.repeat(4000), messages, tools: [{ name: 'a', description: 'd', inputSchema: { type: 'object' } }, { name: 'b', description: 'd', inputSchema: { type: 'object' } }],
  maxOutputTokens: 100, cache: true, parallelToolCalls: true, ...extra,
});
const turn = (i: number): AgentTurnRequest['messages'] => [
  { role: 'assistant', text: `t${i}`, toolCalls: [{ id: `c${i}`, name: 'a', input: {} }] },
  { role: 'tool', results: [{ callId: `c${i}`, text: 'R'.repeat(3000), isError: false }] },
];
const marks = (body: ReturnType<typeof toAnthropicRequest>) => body.messages.flatMap((m, mi) => (typeof m.content === 'string' ? [] : m.content.map((b, bi) => ((b as { cache_control?: unknown }).cache_control ? `${mi}:${bi}` : null)).filter(Boolean)));

describe('family A: the cache breakpoint moves with the conversation', () => {
  it('the last block of every request carries one, plus the boundary the loop names; system and the last tool keep theirs; four at most', () => {
    const msgs: AgentTurnRequest['messages'] = [{ role: 'user', text: 'goal' }, ...turn(1), ...turn(2), ...turn(3)];
    const body = toAnthropicRequest(base(msgs, { cacheBreaks: [2, 4] }), 'claude-sonnet-5-5');
    expect((body.system as { cache_control?: unknown }[])[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(body.tools!.map((t) => !!t.cache_control)).toEqual([false, true]);
    // the last block (the 3rd turn's result) and ONE boundary (the newest named): tools + system + 2 = 4
    expect(marks(body)).toEqual(['4:0', '6:0']);
    expect(toAnthropicRequest(base(msgs, { cache: false }), 'm').messages.flatMap((m) => (typeof m.content === 'string' ? [] : m.content)).some((b) => 'cache_control' in b)).toBe(false);
  });
  it('a replayed answer\'s blocks are copied, never marked in the loop\'s memory', () => {
    const state = { anthropicContent: [{ type: 'thinking', thinking: '', signature: 'TEST-ONLY' }, { type: 'tool_use', id: 'c1', name: 'a', input: {} }] };
    const msgs: AgentTurnRequest['messages'] = [{ role: 'user', text: 'goal' }, { role: 'assistant', text: null, toolCalls: [{ id: 'c1', name: 'a', input: {} }], providerState: state }];
    toAnthropicRequest(base(msgs, { cacheBreaks: [1] }), 'm');
    expect(JSON.stringify(state)).not.toContain('cache_control');
  });
  it('simulated over a growing run, earlier turns are read from the cache (estimate)', () => {
    const reqs = [1, 2, 3, 4].map((n) => toAnthropicRequest(base([{ role: 'user', text: 'goal' }, ...Array.from({ length: n }, (_, i) => turn(i + 1)).flat()]), 'm'));
    const ms = simulateAnthropicCache(reqs.map(anthropicPieces));
    expect(ms[3]!.cacheRead).toBeGreaterThan(ms[3]!.total * 0.7);
    expect(ms.every((m) => m.uncached < 50)).toBe(true);
  });
  it('picture tokens from the PNG header by 28×28 patches (estimate)', () => {
    const png = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).copy(png); png.write('IHDR', 12, 'latin1'); png.writeUInt32BE(480, 16); png.writeUInt32BE(270, 20);
    expect(imageTokens(png.toString('base64'))).toBe(18 * 10);
  });
});

describe('money: cache tokens are priced from the table', () => {
  it('reads and writes at their own prices; a row without them prices them as plain input (an upper bound)', () => {
    const opus = AGENT_MODEL_TABLE.find((r) => r.id === 'claude-opus-5-5')!;
    expect([opus.priceCacheReadPerMTok, opus.priceCacheWritePerMTok]).toEqual([0.2, 5]);
    expect(costCents(opus, { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 })).toBeCloseTo(400 + 20 + 500, 6);
    const haiku = AGENT_MODEL_TABLE.find((r) => r.id === 'claude-haiku-5-5')!;
    expect(costCents(haiku, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000 })).toBeCloseTo(10, 6);
  });
  it('each provider suggests its cheapest capable row by default; the dearer ones stay a choice', () => {
    expect(suggestedModel(AGENT_MODEL_TABLE, 'anthropic')!.id).toBe('claude-sonnet-5-5');
    expect(AGENT_MODEL_TABLE.filter((r) => r.suggested).map((r) => r.providerId).sort()).toEqual(['anthropic', 'gemini', 'openai', 'xai']);
    expect(suggestedModel(AGENT_MODEL_TABLE, 'ollama')).toBeNull();
  });
});

describe('family C: usage and repaired tool calls', () => {
  const answer = (message: object, usage?: object) => ({ id: 'x', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant' as const, content: null, ...message } }], ...(usage ? { usage } : {}) }) as never;
  it('inputTokens is the uncached input (prompt_tokens includes cached_tokens)', () => {
    expect(fromOpenAIChatResponse(answer({ content: 'hi' }, { prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 60 } })).usage).toEqual({ inputTokens: 40, outputTokens: 5, cacheReadTokens: 60 });
  });
  it('JSON repair: fences, trailing commas, Python literals, missing closers; text that is not JSON stays not JSON', () => {
    expect(repairToolJson('```json\n{"a": 1, "b": [1, 2,],}\n```')).toEqual({ a: 1, b: [1, 2] });
    expect(repairToolJson('{"on": True, "x": None, "s": "True story"')).toEqual({ on: true, x: null, s: 'True story' });
    expect(repairToolJson('"{\\"a\\":1}"')).toEqual({ a: 1 });
    expect(repairToolJson('no json here')).toBeUndefined();
    const r = fromOpenAIChatResponse(answer({ tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_summary', arguments: '{"projectId": "p",}' } }] }));
    expect(r.toolCalls).toEqual([{ id: 'c1', name: 'get_summary', input: { projectId: 'p' } }]);
  });
  it('a call written as text is taken only when it names a tool of the request (labelled id)', () => {
    const names = new Set(['get_summary']);
    expect(toolCallsInText('<tool_call>{"name": "get_summary", "arguments": {}}</tool_call>', names)).toEqual([{ id: 'call_repaired_text_0', name: 'get_summary', input: {} }]);
    expect(toolCallsInText('{"name": "rm_rf", "arguments": {}}', names)).toEqual([]);
    const r = fromOpenAIChatResponse(answer({ content: '```json\n{"name":"get_summary","parameters":{}}\n```' }), names);
    expect([r.finish, r.text, r.toolCalls.map((c) => c.name)]).toEqual(['tool', null, ['get_summary']]);
    expect(fromOpenAIChatResponse(answer({ content: 'just words' }), names).toolCalls).toEqual([]);
  });
});
