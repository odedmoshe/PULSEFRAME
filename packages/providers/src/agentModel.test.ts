/** The agent's provider contract (wave 8 autonomy Part 2, lead pre-pass): the labelled scripted double, the model table, presets. */
import { describe, expect, it } from 'vitest';
import { AGENT_MODEL_TABLE, AGENT_PROVIDER_PRESETS, AgentModelRowSchema, AgentProviderError, anthropicTakesEffort, costCents, DEFAULT_AGENT_EFFORT, fromAnthropicResponse, fromOpenAIChatResponse, toAnthropicRequest, toOpenAIChatRequest, createScriptedModel, isUnencryptedRemote, lastToolResult, mergeModelTable, MOCK_LABEL, type AgentTurnRequest } from './index.ts';

const req = (messages: AgentTurnRequest['messages'] = []): AgentTurnRequest => ({ system: 's', messages, tools: [], maxOutputTokens: 100, cache: false, parallelToolCalls: true });
const ep = { providerId: 'mock', family: 'openai-chat' as const, baseUrl: 'http://127.0.0.1:1/v1', model: 'm' };
const sig = new AbortController().signal;

describe('the MOCK scripted model (labelled test double)', () => {
  it('says MOCK in its id and every turn, records requests, and stops when the script ends', async () => {
    const m = createScriptedModel([{ text: 'plan', toolCalls: [{ name: 'get_summary', input: { projectId: 'p' } }] }]);
    expect(m.id).toMatch(/MOCK/);
    const a = await m.turn(req(), ep, null, sig);
    expect(a.text).toContain(MOCK_LABEL);
    expect(a.finish).toBe('tool');
    expect(a.toolCalls).toEqual([{ id: 'mock_0_0', name: 'get_summary', input: { projectId: 'p' } }]);
    expect(a.usage).toEqual({ inputTokens: 1000, outputTokens: 100 });
    const b = await m.turn(req(), ep, null, sig);
    expect([b.finish, b.toolCalls.length]).toEqual(['stop', 0]);
    expect(m.requests).toHaveLength(2);
  });
  it('a function turn reads an earlier tool result; a fail turn throws the typed error', async () => {
    const m = createScriptedModel([(r) => ({ toolCalls: [{ name: 'find_silences', input: { assetId: (lastToolResult(r, 'get_summary') as any).assets[0].id } }] }), { fail: 'rate_limited', retryAfterSeconds: 3 }]);
    const history = req([{ role: 'assistant', text: null, toolCalls: [{ id: 'c1', name: 'get_summary', input: {} }] }, { role: 'tool', results: [{ callId: 'c1', text: '{"assets":[{"id":"ast_1"}]}', isError: false }] }]);
    expect((await m.turn(history, ep, null, sig)).toolCalls[0]!.input).toEqual({ assetId: 'ast_1' });
    await expect(m.turn(req(), ep, null, sig)).rejects.toMatchObject({ code: 'rate_limited', retryAfterSeconds: 3 });
    expect(new AgentProviderError('unauthorized', false, 'x')).toBeInstanceOf(Error);
  });
});

describe('model table and presets (data from providers-research.md)', () => {
  it('every row parses, carries its read date and source, and ids are unique per provider', () => {
    const keys = new Set<string>();
    for (const r of AGENT_MODEL_TABLE) { AgentModelRowSchema.parse(r); expect(r.readAt).toBe('2026-11-26'); expect(r.source).toMatch(/^R§/); keys.add(`${r.providerId}/${r.id}`); }
    expect(keys.size).toBe(AGENT_MODEL_TABLE.length);
    for (const r of AGENT_MODEL_TABLE) expect(AGENT_PROVIDER_PRESETS.map((p) => p.id)).toContain(r.providerId);
  });
  it('the owner\'s rows replace built-ins of the same id and add the rest; cost is null without prices', () => {
    const mine = { ...AGENT_MODEL_TABLE[0]!, priceInPerMTok: 1, readAt: 'owner' };
    const extra = { providerId: 'ollama', id: 'qwen-small', label: 'qwen', contextTokens: null, maxOutputTokens: null, priceInPerMTok: null, priceOutPerMTok: null, vision: false, readAt: 'owner', source: 'owner' };
    const t = mergeModelTable(AGENT_MODEL_TABLE, [mine, extra]);
    expect(t[0]!.priceInPerMTok).toBe(1);
    expect(t.at(-1)!.id).toBe('qwen-small');
    expect(costCents(AGENT_MODEL_TABLE[0]!, { inputTokens: 1_000_000, outputTokens: 0 })).toBe(400);
    expect(costCents(extra, { inputTokens: 5, outputTokens: 5 })).toBeNull();
  });
  it('version 1 families only; Anthropic sends the version header; local servers need no key; LAN http is flagged unencrypted', () => {
    for (const p of AGENT_PROVIDER_PRESETS) expect(['anthropic-messages', 'openai-chat']).toContain(p.family);
    expect(AGENT_PROVIDER_PRESETS.find((p) => p.id === 'anthropic')!.versionHeader).toBe('anthropic-version: 2026-10-21');
    for (const p of AGENT_PROVIDER_PRESETS.filter((x) => x.local)) expect(p.needsKey).toBe(false);
    expect(isUnencryptedRemote('http://192.168.1.20:9931/v1')).toBe(true);
    expect(isUnencryptedRemote('http://127.0.0.1:9931/v1')).toBe(false);
    expect(isUnencryptedRemote('https://api.x.ai/v1')).toBe(false);
  });
});

describe('the effort level «חסכוני / רגיל / יסודי» (owner\'s cost report of 2026-12-01, second pass): mapped per family and model, left out where unsupported', () => {
  const tools = [{ name: 'get_summary', description: 'd', inputSchema: { type: 'object', properties: {} } as never }];
  const withEffort = (effort?: AgentTurnRequest['effort']): AgentTurnRequest => ({ ...req([{ role: 'user', text: 'go' }]), tools, ...(effort ? { effort } : {}) });
  it('Anthropic: output_config.effort low / medium / high on the models that take it; never `thinking`; nothing for an unknown or older model', () => {
    for (const [e, w] of [['economical', 'low'], ['regular', 'medium'], ['thorough', 'high']] as const)
      for (const m of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']) expect(toAnthropicRequest(withEffort(e), m).output_config).toEqual({ effort: w });
    expect(DEFAULT_AGENT_EFFORT).toBe('economical');
    const body = toAnthropicRequest(withEffort('economical'), 'claude-opus-5-5') as unknown as Record<string, unknown>;
    expect(body).not.toHaveProperty('thinking');
    for (const m of ['claude-haiku-4-5', 'claude-sonnet-4-5', 'owner-typed-model']) expect(toAnthropicRequest(withEffort('thorough'), m)).not.toHaveProperty('output_config');
    expect(toAnthropicRequest(withEffort(), 'claude-opus-5-5')).not.toHaveProperty('output_config');
    expect(anthropicTakesEffort('claude-opus-4-8')).toBe(true);
  });
  it('OpenAI-style: reasoning_effort only for the preset whose page documents it (Gemini); never to OpenAI, xAI or a local server', () => {
    const P = (id: string) => AGENT_PROVIDER_PRESETS.find((p) => p.id === id)!;
    expect(toOpenAIChatRequest(withEffort('economical'), 'gemini-4-hydrogen', P('gemini')).reasoning_effort).toBe('low');
    expect(toOpenAIChatRequest(withEffort('thorough'), 'gemini-4-hydrogen', P('gemini')).reasoning_effort).toBe('high');
    for (const id of ['openai', 'xai', 'ollama', 'llamacpp']) expect(toOpenAIChatRequest(withEffort('thorough'), 'm', P(id))).not.toHaveProperty('reasoning_effort');
    expect(toOpenAIChatRequest(withEffort(), 'g', P('gemini'))).not.toHaveProperty('reasoning_effort');
  });
});

describe('a turn cut at its output limit (max_tokens / length): a cut call is dropped, never an error', () => {
  it('Anthropic: stop_reason max_tokens with a cut tool_use reads as finish length with no call', () => {
    const r = fromAnthropicResponse({ id: 'msg_1', model: 'm', role: 'assistant', stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Adding' }, { type: 'tool_use', id: 't1', name: 'apply_transaction', input: '{"ops":[{"op":"add_ma' as never }] });
    expect([r.finish, r.toolCalls.length, r.text]).toEqual(['length', 0, 'Adding']);
    expect(() => fromAnthropicResponse({ id: 'msg_2', model: 'm', role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'x', input: 'not an object' as never }] })).toThrow(AgentProviderError);
  });
  it('OpenAI-style: finish_reason length with cut arguments reads as finish length with no call', () => {
    const r = fromOpenAIChatResponse({ choices: [{ index: 0, finish_reason: 'length', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'apply_transaction', arguments: '{"ops":[{"op":"add_marker","args":{"label":"a' } }] } }] });
    expect(r.finish).toBe('length');
  });
});
