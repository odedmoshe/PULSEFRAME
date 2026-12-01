/**
 * The in-editor agent's model adapters (wave 8 autonomy Part 2). LEAD PRE-PASS: the provider-neutral interface, the two wire
 * families' request and response TYPES, the provider presets and the converter SIGNATURES (stubs). BUILDER W2 (opus) owns this
 * file after the pre-pass and writes the converters and the two network adapters in agentAnthropic.ts and agentOpenAIChat.ts.
 *
 * Wire facts come ONLY from .artifacts/wave8/providers-research.md (official pages read 2026-11-26), never from memory. Section
 * numbers below (R§1.2 …) point into it. Version 1 has two families (lead decision, Part 2 §1):
 *  A `anthropic-messages`  POST {baseUrl}/v1/messages; `x-api-key` (or Authorization: Bearer); `anthropic-version: 2026-10-21`
 *                          REQUIRED (R§1.1); that version REMOVES temperature/top_p/top_k (400 if sent, R§1.1); tool input is an
 *                          OBJECT; results are `tool_result` blocks inside a user message, FIRST in its content, one per tool_use,
 *                          `is_error` for failures (R§1.2); images may sit inside tool_result.content (R§1.2, vision); forced
 *                          tool_choice (`any`/`tool`) is a 400 on Fable 5.2, Opus 5.5, Sonnet 5.5 (R§1.1): the loop sends `auto`;
 *                          caching is opt-in with `cache_control` (R§1.4).
 *  C `openai-chat`         POST {baseUrl}/chat/completions; Authorization: Bearer (none for a local server); tool arguments are a
 *                          JSON STRING; results are `{role:"tool", tool_call_id, content}` (R§2.3); an image in a tool message is
 *                          NOT confirmed for any provider (R§8), so stills go in a FOLLOWING user message (verifier C11);
 *                          image parts are `{type:"image_url", image_url:{url:"data:…"}}` (R§2.3, R§4.8; Ollama's own example uses
 *                          a plain string, R§5); xAI streams a call whole (R§3.3); llama.cpp parallel calls are off by default
 *                          (R§6); Ollama does not support tool_choice (R§5); images on local servers need a projector (R§6).
 * Families B (OpenAI Responses, which OpenAI recommends and xAI prefers) and D (Gemini Interactions) are the NEXT step; the connect
 * card says «מחובר דרך נקודת הקצה התואמת» for providers reached through family C (preset.compatNote).
 *
 * Errors (C16): every adapter maps its provider's answer to AgentProviderError with one of AGENT_PROVIDER_ERROR_CODES (core):
 *  Anthropic (R§1.5): 401 / 403 unauthorized · 402 / 400 "spend limit" → no_credit · 429 → rate_limited (retry-after) · 529 / 500 / 504
 *  → overloaded · 400 "prompt is too long" or stop_reason model_context_window_exceeded → context_too_long · stop_reason refusal → refused.
 *  OpenAI-style (R§2.6, R§3.5, R§4.6): 401 unauthorized · 429 credit_balance_exhausted / insufficient_quota / *_spend_limit_exceeded
 *  → no_credit · other 429 → rate_limited · 503 / 500 → overloaded · 402 (Gemini payment_required) → no_credit · ECONNREFUSED on a
 *  loopback/LAN base URL → local_server_down · context too long: code not documented (R§2.6) → the adapter matches the message.
 *  A request written and its answer lost → unknown_after_send (never re-sent; counted as unknown money).
 * Keys: passed per call, never stored here, never put in an error (redact before building `detail`).
 */
/** The same list as core AGENT_PROVIDER_ERROR_CODES (providers does not depend on core; apps/server/src/agentContracts.test.ts keeps them equal). */
export const AGENT_ADAPTER_ERROR_CODES = ['unauthorized', 'no_credit', 'rate_limited', 'overloaded', 'unreachable', 'local_server_down', 'context_too_long', 'no_tool_calling', 'bad_tool_call', 'refused', 'bad_request', 'unknown_after_send'] as const;
export type AgentProviderErrorCode = (typeof AGENT_ADAPTER_ERROR_CODES)[number];

import type { JsonSchema } from './chat.ts';
import { EFFORT_WIRE, type AgentEffort } from './agentOutput.ts';

// ---------- provider-neutral messages (what the loop rebuilds from the steps) ----------
export interface AgentImage { mediaType: 'image/png' | 'image/jpeg'; base64: string; /** what the loop shows instead once the image is dropped (keepImages) */ label: string }
export type AgentMessage =
  | { role: 'user'; text: string; images?: AgentImage[] }
  | { role: 'assistant'; text: string | null; toolCalls: AgentToolCall[];
      /** the live run's opaque copy of this turn as the provider answered it (AgentTurnResponse.providerState): replayed unchanged by
       *  its own family's converter, never stored, never shown; absent after a restart or once the history was shortened (lead decision 6) */
      providerState?: unknown }
  | { role: 'tool'; results: AgentToolResult[] };
export interface AgentToolCall { id: string; name: string; /** parsed object (family C parses the JSON string; a parse failure is bad_tool_call) */ input: unknown }
export interface AgentToolResult { callId: string; text: string; isError: boolean; images?: AgentImage[] }
export interface AgentToolSpec { name: string; description: string; inputSchema: JsonSchema }

export interface AgentTurnRequest {
  system: string;
  messages: AgentMessage[];
  tools: AgentToolSpec[];
  maxOutputTokens: number;
  /** family A: mark the system, the tools and the conversation for caching (cache_control); ignored by family C (implicit caching:
   *  the loop keeps the message prefix byte-stable between compactions so it can hit) */
  cache: boolean;
  /** family A with `cache`: indices into `messages` whose LAST block also carries a breakpoint (the loop sends the compaction boundary);
   *  the last block of the request always carries one. At most two are used (four breakpoints in all: tools, system, these). */
  cacheBreaks?: number[];
  /** false for local servers (llama.cpp parallel calls off by default, R§6) */
  parallelToolCalls: boolean;
  /** how hard the model thinks (the run's effort level): mapped per family and model, left out where the provider takes none */
  effort?: AgentEffort;
}
export interface AgentEndpoint { providerId: string; family: AgentFamily; baseUrl: string; model: string }
export interface AgentTurnResponse {
  text: string | null;
  toolCalls: AgentToolCall[];
  finish: 'tool' | 'stop' | 'length' | 'refusal' | 'other';
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number } | null;
  providerRequestId: string | null;
  /**
   * Opaque, in memory only (lead decision 6): what the family needs back unchanged on the next request of the same conversation.
   * Family A: the answer's whole `content` (thinking blocks with their signatures included), which the Messages API wants passed
   * back unchanged in a tool loop; the API also accepts a history with ALL thinking blocks removed (a leading run, a trailing run or
   * all of them; the claude-api skill, "preserved thinking"), so a run continues without them after a restart or a trim.
   */
  providerState?: unknown;
}
export type AgentProbeResult = { ok: true; model: string } | { ok: false; code: AgentProviderErrorCode | 'bad_config'; detail: string };

/** What an adapter throws. `retryAfterSeconds` from the provider's header when it sent one. */
export class AgentProviderError extends Error {
  constructor(readonly code: AgentProviderErrorCode, readonly retryable: boolean, detail: string, readonly retryAfterSeconds: number | null = null) {
    super(detail);
    this.name = 'AgentProviderError';
  }
}

export const AGENT_FAMILIES = ['anthropic-messages', 'openai-chat'] as const;
export type AgentFamily = (typeof AGENT_FAMILIES)[number];

/** One network adapter per family; a test double says MOCK in its id. */
export interface AgentModelAdapter {
  readonly id: string;
  readonly family: AgentFamily | 'mock-scripted';
  turn(req: AgentTurnRequest, ep: AgentEndpoint, key: string | null, signal: AbortSignal): Promise<AgentTurnResponse>;
  /** «בדיקה»: the smallest request that proves the key, the base URL and the model (a 1-token turn without tools) */
  probe(ep: AgentEndpoint, key: string | null, signal: AbortSignal): Promise<AgentProbeResult>;
}

// ---------- family A wire types (R§1.2, R§1.4) ----------
export type AnthropicImageBlock = { type: 'image'; source: { type: 'base64'; media_type: 'image/png' | 'image/jpeg'; data: string }; cache_control?: { type: 'ephemeral' } };
export type AnthropicTextBlock = { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } };
export type AnthropicToolUseBlock = { type: 'tool_use'; id: string; name: string; input: unknown; cache_control?: { type: 'ephemeral' } };
export type AnthropicToolResultBlock = { type: 'tool_result'; tool_use_id: string; content: string | (AnthropicTextBlock | AnthropicImageBlock)[]; is_error?: boolean; cache_control?: { type: 'ephemeral' } };
export interface AnthropicMessagesRequest {
  model: string;
  max_tokens: number;
  system?: string | AnthropicTextBlock[];
  /** left out when the request has no tools (the describer of wave 8 understand; the probe sends none either) */
  tools?: { name: string; description: string; input_schema: JsonSchema; cache_control?: { type: 'ephemeral' } }[];
  /** always {type:'auto'} (forced choice is a 400 on the 5.5 models, R§1.1); disable_parallel_tool_use when parallelToolCalls is false */
  tool_choice?: { type: 'auto'; disable_parallel_tool_use?: boolean };
  messages: { role: 'user' | 'assistant'; content: string | (AnthropicTextBlock | AnthropicImageBlock | AnthropicToolUseBlock | AnthropicToolResultBlock)[] }[];
  /** effort (GA, no beta header; the claude-api skill, Thinking & Effort): only for models anthropicTakesEffort names. `thinking` is
   *  never sent: every such model runs adaptive thinking when it is left out, and Opus 5.5 / Sonnet 5.5 refuse `disabled` with a 400 */
  output_config?: { effort: 'low' | 'medium' | 'high' };
  /** NEVER temperature / top_p / top_k (removed in 2026-10-21, R§1.1) */
}
export interface AnthropicMessagesResponse {
  id: string; model: string; role: 'assistant';
  stop_reason: 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'model_context_window_exceeded' | string;
  content: (AnthropicTextBlock | AnthropicToolUseBlock)[];
  usage?: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
}
export const ANTHROPIC_VERSION = '2026-10-21';
/**
 * Models that take `output_config.effort` with low / medium / high (the claude-api skill's thinking table, cached 2026-11-03):
 * Fable / Mythos 5.x, Opus 5.5, 5, 4.8, 4.7, 4.6, Sonnet 5.5, 5, 4.6, Haiku 5.5. Any other id (an older model, Haiku 4.5 or
 * Sonnet 4.5, where effort errors, or an id the owner typed) is sent no effort: the provider's default applies.
 */
export function anthropicTakesEffort(model: string): boolean {
  return /^claude-(fable-5|mythos-5|opus-5|opus-4-[678]|sonnet-5|sonnet-4-6|haiku-5)/.test(model);
}

// ---------- family C wire types (R§2.3) ----------
/** `image_url` as a plain data-URL string only where the preset says so (Ollama's own example, R§5). */
export type OpenAIChatContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } | string };
export type OpenAIChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | OpenAIChatContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export interface OpenAIChatRequest {
  model: string;
  messages: OpenAIChatMessage[];
  /** left out when the request has no tools (an empty array is not a documented value, R§2.3; wave 8 understand verify C1) */
  tools?: { type: 'function'; function: { name: string; description: string; parameters: JsonSchema } }[];
  /** 'auto' except for providers whose preset says tool_choice is unsupported (Ollama, R§5): then omitted */
  tool_choice?: 'auto';
  parallel_tool_calls?: boolean;
  max_tokens?: number;
  /** only where the preset says the provider documents it (preset.reasoningEffort: Gemini's compatible endpoint, R§4.8); never to a
   *  local server or a provider whose page the research did not read it on */
  reasoning_effort?: 'low' | 'medium' | 'high';
}
export interface OpenAIChatResponse {
  id?: string;
  choices: { index: number; finish_reason: 'stop' | 'tool_calls' | 'length' | 'content_filter' | string; message: { role: 'assistant'; content: string | null; refusal?: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] } }[];
  usage?: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number } };
}

// ---------- converters (W2; pure, unit-tested against the research's quoted examples) ----------
/** JSON object (not an array, not null): the shape both families' tool input must have. */
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Shown to the model in place of a tool result the history does not hold (both families need exactly one result per call). */
export const MISSING_RESULT_TEXT = 'no result was recorded for this call (the run was interrupted before it answered)';

/**
 * Family A (R§1.2, R§1.4). Rules: tool input is an OBJECT; the user message after an assistant turn with tool_use starts with
 * EXACTLY one tool_result per tool_use, in the calls' order (a missing one becomes an is_error result with MISSING_RESULT_TEXT;
 * a result whose call is not in the previous assistant turn is dropped), and any text or picture of a following user turn comes
 * AFTER the results in the same message; pictures of a tool result sit inside its tool_result.content; `is_error: true` only on
 * failures (the docs' success example has no flag); tool_choice is always {type:'auto'} (+ disable_parallel_tool_use when
 * parallel calls are off), and is left out when there are no tools; `cache` marks the system text and the LAST tool with
 * cache_control ephemeral (two of the four breakpoints); NEVER temperature / top_p / top_k (a 400 on 2026-10-21, R§1.1).
 * Thinking blocks: an assistant message carrying `providerState` from fromAnthropicResponse is replayed as that answer's content,
 * UNCHANGED (thinking blocks and their signatures included, lead decision 6); without it the turn is rebuilt from its text and calls
 * and holds no thinking block (the API accepts a history with all of them removed: after a restart, or once the loop shortened it).
 */
export function toAnthropicRequest(req: AgentTurnRequest, model: string): AnthropicMessagesRequest {
  type Block = AnthropicTextBlock | AnthropicImageBlock | AnthropicToolUseBlock | AnthropicToolResultBlock;
  const img = (i: AgentImage): AnthropicImageBlock => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.base64 } });
  const out: { role: 'user' | 'assistant'; content: Block[] }[] = [];
  const push = (role: 'user' | 'assistant', blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks); else out.push({ role, content: blocks });
  };
  let pendingCalls: AgentToolCall[] = [];
  /** neutral message index → [out message, block] of its last cacheable block */
  const lastBlock = new Map<number, [number, number]>();
  const mark = (i: number) => { const o = out.length - 1; if (o < 0) return; const blocks = out[o]!.content; for (let b = blocks.length - 1; b >= 0; b--) if (['text', 'image', 'tool_use', 'tool_result'].includes(blocks[b]!.type)) { lastBlock.set(i, [o, b]); return; } };
  for (const [i, m] of req.messages.entries()) {
    if (i > 0) mark(i - 1);
    if (m.role === 'assistant') {
      const raw = anthropicContentOf(m.providerState);
      const blocks: Block[] = [];
      if (raw && sameCalls(raw, m.toolCalls)) blocks.push(...(raw as Block[]));
      else {
        if (m.text) blocks.push({ type: 'text', text: m.text });
        for (const c of m.toolCalls) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: isObject(c.input) ? c.input : {} });
      }
      push('assistant', blocks);
      pendingCalls = m.toolCalls;
      continue;
    }
    if (m.role === 'tool') {
      const byId = new Map(m.results.map((r) => [r.callId, r]));
      const blocks: Block[] = pendingCalls.map((c): AnthropicToolResultBlock => {
        const r = byId.get(c.id);
        if (!r) return { type: 'tool_result', tool_use_id: c.id, content: MISSING_RESULT_TEXT, is_error: true };
        const content: AnthropicToolResultBlock['content'] = r.images?.length ? [...(r.text ? [{ type: 'text' as const, text: r.text }] : []), ...r.images.map(img)] : r.text;
        return { type: 'tool_result', tool_use_id: c.id, content, ...(r.isError ? { is_error: true } : {}) };
      });
      pendingCalls = [];
      push('user', blocks);
      continue;
    }
    // a user turn: if it directly follows an assistant turn with calls and no tool message, the results are missing
    if (pendingCalls.length) { push('user', pendingCalls.map((c) => ({ type: 'tool_result' as const, tool_use_id: c.id, content: MISSING_RESULT_TEXT, is_error: true }))); pendingCalls = []; }
    push('user', [...(m.images ?? []).map(img), ...(m.text ? [{ type: 'text' as const, text: m.text }] : [])]);
  }
  if (req.messages.length) mark(req.messages.length - 1);
  if (pendingCalls.length) push('user', pendingCalls.map((c) => ({ type: 'tool_result' as const, tool_use_id: c.id, content: MISSING_RESULT_TEXT, is_error: true })));
  if (req.cache && out.length) {
    // the conversation's breakpoint moves with it (the last block), plus the loop's compaction boundary: earlier turns are read from
    // the cache instead of sent again at the full price (the claude-api skill, prompt-caching.md). Blocks are copied, never mutated:
    // a replayed answer's blocks belong to the loop's memory.
    const at = new Set<string>();
    const lastOut = out.length - 1;
    for (let b = out[lastOut]!.content.length - 1; b >= 0; b--) if (['text', 'image', 'tool_use', 'tool_result'].includes(out[lastOut]!.content[b]!.type)) { at.add(`${lastOut}:${b}`); break; }
    for (const i of [...new Set(req.cacheBreaks ?? [])].sort((x, y) => y - x)) { if (at.size >= 2) break; const pos = lastBlock.get(i); if (pos) at.add(`${pos[0]}:${pos[1]}`); }
    for (const k of at) { const [o, b] = k.split(':').map(Number) as [number, number]; out[o]!.content[b] = { ...out[o]!.content[b]!, cache_control: { type: 'ephemeral' } } as Block; }
  }
  const tools = req.tools.map((t, i) => ({ name: t.name, description: t.description, input_schema: t.inputSchema, ...(req.cache && i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}) }));
  const body: AnthropicMessagesRequest = { model, max_tokens: req.maxOutputTokens, ...(tools.length ? { tools } : {}), messages: out };
  if (req.system) body.system = req.cache ? [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }] : req.system;
  if (tools.length) body.tool_choice = req.parallelToolCalls ? { type: 'auto' } : { type: 'auto', disable_parallel_tool_use: true };
  if (req.effort && anthropicTakesEffort(model)) body.output_config = { effort: EFFORT_WIRE[req.effort] };
  return body;
}

/** The raw content an anthropic-messages providerState carries, or null (another family's state, or none). */
function anthropicContentOf(state: unknown): unknown[] | null {
  if (!state || typeof state !== 'object') return null;
  const c = (state as { anthropicContent?: unknown }).anthropicContent;
  return Array.isArray(c) && c.length ? c : null;
}
/** The raw content's tool_use blocks are exactly the turn's calls (same ids, same order): otherwise the turn is rebuilt. */
function sameCalls(raw: unknown[], calls: AgentToolCall[]): boolean {
  const ids = raw.filter((b) => isObject(b) && (b as { type?: unknown }).type === 'tool_use').map((b) => (b as { id?: unknown }).id);
  return ids.length === calls.length && ids.every((id, i) => id === calls[i]!.id);
}

/**
 * Family A answer → neutral. Text blocks are joined; tool_use blocks become calls (an input that is not an object throws
 * bad_tool_call); every other block type (thinking, progress updates, anything newer) is ignored. Raw stop reasons the loop
 * must act on are mapped by the network adapter (agentAnthropic.ts): refusal → refused, model_context_window_exceeded →
 * context_too_long; here they read as finish 'refusal' / 'length'.
 */
export function fromAnthropicResponse(res: AnthropicMessagesResponse): AgentTurnResponse {
  const content = Array.isArray(res.content) ? res.content as { type: string }[] : [];
  const texts: string[] = [];
  const toolCalls: AgentToolCall[] = [];
  // cut at max_tokens: a tool_use block may be cut too; it is dropped, not an error (the loop runs no call of a cut turn)
  const cut = res.stop_reason === 'max_tokens';
  for (const b of content) {
    if (b.type === 'text') texts.push((b as AnthropicTextBlock).text);
    else if (b.type === 'tool_use') {
      const u = b as AnthropicToolUseBlock;
      if (cut && (!isObject(u.input) || typeof u.id !== 'string' || typeof u.name !== 'string')) continue;
      if (!isObject(u.input) || typeof u.id !== 'string' || typeof u.name !== 'string') throw new AgentProviderError('bad_tool_call', false, `tool_use block ${String(u.id)} has no object input`);
      toolCalls.push({ id: u.id, name: u.name, input: u.input });
    }
  }
  const sr = res.stop_reason;
  const finish: AgentTurnResponse['finish'] = sr === 'tool_use' ? 'tool' : sr === 'end_turn' || sr === 'stop_sequence' ? 'stop' : sr === 'max_tokens' || sr === 'model_context_window_exceeded' ? 'length' : sr === 'refusal' ? 'refusal' : toolCalls.length ? 'tool' : 'other';
  const u = res.usage;
  return {
    text: texts.length ? texts.join('\n') : null,
    toolCalls,
    finish,
    usage: u ? { inputTokens: u.input_tokens, outputTokens: u.output_tokens, ...(u.cache_read_input_tokens !== undefined ? { cacheReadTokens: u.cache_read_input_tokens } : {}), ...(u.cache_creation_input_tokens !== undefined ? { cacheWriteTokens: u.cache_creation_input_tokens } : {}) } : null,
    providerRequestId: typeof res.id === 'string' ? res.id : null,
    // the whole answer, unchanged, for the next request of this live run only (lead decision 6); never stored
    ...(content.length ? { providerState: { anthropicContent: structuredClone(content) } } : {}),
  };
}

/** The label line that introduces the stills of the tool calls just above (family C, verifier C11). */
export const STILLS_FOLLOW_TEXT = 'Pictures returned by the tool calls above:';
/**
 * Family C (R§2.3, R§4.8, R§5, R§6). Rules: the system text is the first message; tool arguments are a JSON STRING; results are
 * `{role:"tool", tool_call_id, content}` text only, one per call in the calls' order (a missing one says MISSING_RESULT_TEXT), an
 * error result's text starts with "Error: " (no is_error flag exists, R§2.3); the stills of the results go in ONE following user
 * message, after a text line naming each picture's call (an image in a tool message is confirmed for no provider, R§8);
 * an image part is `{type:"image_url", image_url:{url:"data:…"}}`, or the plain data-URL string where the preset says so (Ollama's
 * own example, R§5); tool_choice 'auto' only when the preset supports it (Ollama: not supported, R§5); `parallel_tool_calls:false`
 * is sent when parallel calls are off for the request or the preset (local servers, R§6), and nothing when they are on (the default
 * on OpenAI and xAI; unknown on Gemini's compat endpoint, R§4.8, so nothing unasked is sent).
 */
export function toOpenAIChatRequest(req: AgentTurnRequest, model: string, preset: AgentProviderPreset): OpenAIChatRequest {
  const part = (i: AgentImage): OpenAIChatContentPart => {
    const url = `data:${i.mediaType};base64,${i.base64}`;
    return preset.imageUrlAsString ? { type: 'image_url', image_url: url } : { type: 'image_url', image_url: { url } };
  };
  const messages: OpenAIChatMessage[] = [];
  if (req.system) messages.push({ role: 'system', content: req.system });
  let pendingCalls: AgentToolCall[] = [];
  const closeMissing = () => { for (const c of pendingCalls) messages.push({ role: 'tool', tool_call_id: c.id, content: MISSING_RESULT_TEXT }); pendingCalls = []; };
  for (const m of req.messages) {
    if (m.role === 'assistant') {
      closeMissing();
      messages.push({ role: 'assistant', content: m.text ?? null, ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(isObject(c.input) ? c.input : {}) } })) } : {}) });
      pendingCalls = m.toolCalls;
      continue;
    }
    if (m.role === 'tool') {
      const byId = new Map(m.results.map((r) => [r.callId, r]));
      const stills: { callId: string; image: AgentImage }[] = [];
      for (const c of pendingCalls) {
        const r = byId.get(c.id);
        messages.push({ role: 'tool', tool_call_id: c.id, content: !r ? MISSING_RESULT_TEXT : r.isError ? `Error: ${r.text}` : r.text });
        for (const image of r?.images ?? []) stills.push({ callId: c.id, image });
      }
      pendingCalls = [];
      if (stills.length) {
        const lines = stills.map((s, k) => `${k + 1}. ${s.image.label} (call ${s.callId})`);
        messages.push({ role: 'user', content: [{ type: 'text', text: [STILLS_FOLLOW_TEXT, ...lines].join('\n') }, ...stills.map((s) => part(s.image))] });
      }
      continue;
    }
    closeMissing();
    messages.push({ role: 'user', content: m.images?.length ? [...(m.text ? [{ type: 'text' as const, text: m.text }] : []), ...m.images.map(part)] : m.text });
  }
  closeMissing();
  const body: OpenAIChatRequest = { model, messages, max_tokens: req.maxOutputTokens };
  if (req.tools.length) body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  if (req.tools.length && preset.supportsToolChoice) body.tool_choice = 'auto';
  if (req.tools.length && (!req.parallelToolCalls || !preset.parallelToolCalls)) body.parallel_tool_calls = false;
  if (req.effort && preset.reasoningEffort) body.reasoning_effort = EFFORT_WIRE[req.effort];
  return body;
}

/**
 * Family C answer → neutral. choices[0] only; arguments are parsed from the JSON string (unparseable, or not an object →
 * bad_tool_call); finish_reason tool_calls → 'tool', stop → 'stop', length → 'length', content_filter or a non-empty `refusal`
 * → 'refusal'; no choices → bad_request.
 */
export function fromOpenAIChatResponse(res: OpenAIChatResponse, toolNames?: ReadonlySet<string>): AgentTurnResponse {
  const choice = Array.isArray(res.choices) ? res.choices[0] : undefined;
  if (!choice || !choice.message) throw new AgentProviderError('bad_request', false, 'the answer has no choices');
  const msg = choice.message;
  // cut at the length limit: a call whose arguments were cut is dropped, not an error (the loop runs no call of a cut turn)
  const cut = choice.finish_reason === 'length';
  let toolCalls: AgentToolCall[] = (msg.tool_calls ?? []).filter((c) => !cut || isObject(repairToolJson(typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments ?? {})))).map((c, k) => {
    const input = repairToolJson(typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments ?? {}));
    if (input === undefined) throw new AgentProviderError('bad_tool_call', false, `the arguments of call ${c.id} (${c.function?.name}) are not JSON`);
    if (!isObject(input)) throw new AgentProviderError('bad_tool_call', false, `the arguments of call ${c.id} (${c.function?.name}) are not a JSON object`);
    return { id: typeof c.id === 'string' && c.id ? c.id : `call_repaired_${k}`, name: c.function.name, input };
  });
  // a small local model that writes its call as text (a JSON object, in a code fence or <tool_call> tags) instead of tool_calls:
  // taken as a call only when it names one of the request's tools (REPAIR, labelled in the id)
  let repairedFromText = false;
  if (!toolCalls.length && toolNames?.size && typeof msg.content === 'string') { toolCalls = toolCallsInText(msg.content, toolNames); repairedFromText = toolCalls.length > 0; }
  const fr = choice.finish_reason;
  const finish: AgentTurnResponse['finish'] = msg.refusal ? 'refusal' : repairedFromText ? 'tool' : fr === 'tool_calls' ? 'tool' : fr === 'stop' ? (toolCalls.length ? 'tool' : 'stop') : fr === 'length' ? 'length' : fr === 'content_filter' ? 'refusal' : toolCalls.length ? 'tool' : 'other';
  const u = res.usage;
  const cached = u?.prompt_tokens_details?.cached_tokens;
  return {
    text: repairedFromText ? null : typeof msg.content === 'string' && msg.content.length ? msg.content : (msg.refusal ?? null),
    toolCalls,
    finish,
    // inputTokens is the input NOT read from the cache (prompt_tokens includes cached_tokens here; Anthropic's input_tokens does not)
    usage: u ? { inputTokens: Math.max(0, u.prompt_tokens - (cached ?? 0)), outputTokens: u.completion_tokens, ...(cached !== undefined ? { cacheReadTokens: cached } : {}) } : null,
    providerRequestId: typeof res.id === 'string' ? res.id : null,
  };
}

/**
 * JSON REPAIR of a tool call's arguments (small local models): JSON as sent; else with a code fence removed, trailing commas
 * dropped, Python's True/False/None outside strings made JSON, and missing closing brackets added. undefined = still not JSON.
 */
export function repairToolJson(text: string): unknown {
  const tryParse = (t: string): unknown => { try { return JSON.parse(t); } catch { return undefined; } };
  let v = tryParse(text);
  if (v !== undefined) return typeof v === 'string' ? (tryParse(v) ?? v) : v;
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = t.search(/[{[]/);
  if (start > 0) t = t.slice(start);
  let outStr = '', inStr = false, esc = false;
  const stack: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (inStr) { outStr += c; if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; outStr += c; continue; }
    if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') stack.pop();
    const word = /^(True|False|None)\b/.exec(t.slice(i));
    if (word && !/[A-Za-z0-9_]/.test(t[i - 1] ?? '')) { outStr += word[1] === 'True' ? 'true' : word[1] === 'False' ? 'false' : 'null'; i += word[1]!.length - 1; continue; }
    outStr += c;
  }
  if (inStr) outStr += '"';
  outStr = outStr.replace(/,\s*$/, '') + stack.reverse().join('');
  outStr = outStr.replace(/,(\s*[}\]])/g, '$1');
  v = tryParse(outStr);
  return v;
}
/** Calls written as text by a model without native tool calls: {"name": …, "arguments"|"parameters": {…}} objects naming a known tool. */
export function toolCallsInText(content: string, toolNames: ReadonlySet<string>): AgentToolCall[] {
  const chunks = [...content.matchAll(/<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g)].map((m) => m[1]!);
  if (!chunks.length) chunks.push(content);
  const calls: AgentToolCall[] = [];
  for (const ch of chunks) {
    const v = repairToolJson(ch);
    for (const o of Array.isArray(v) ? v : [v]) {
      if (!isObject(o)) continue;
      const fn = isObject(o.function) ? o.function : o;
      const name = fn.name, args = fn.arguments ?? fn.parameters ?? {};
      const input = typeof args === 'string' ? repairToolJson(args) : args;
      if (typeof name === 'string' && toolNames.has(name) && isObject(input)) calls.push({ id: `call_repaired_text_${calls.length}`, name, input });
    }
  }
  return calls;
}

// ---------- provider presets (data; the owner edits base URL and model in the connect card) ----------
export interface AgentProviderPreset {
  id: string;
  family: AgentFamily;
  baseUrl: string;
  /** false for local servers: the key field is hidden and no key is sent */
  needsKey: boolean;
  /** headers family A must send besides the key */
  versionHeader: string | null;
  supportsToolChoice: boolean;
  parallelToolCalls: boolean;
  /** the provider's own default API is another family: the card says «מחובר דרך נקודת הקצה התואמת» */
  compatNote: boolean;
  /** http:// to a non-loopback host: the card says «החיבור לא מוצפן» (verifier C5) and nothing blocks it; computed per base URL too */
  local: boolean;
  /** research section the facts come from */
  source: string;
  /** the image part's `image_url` is the plain data-URL string (Ollama's compat page example, R§5); otherwise {url} */
  imageUrlAsString?: boolean;
  /** the provider's compatible endpoint documents `reasoning_effort` (Gemini, R§4.8: mapped to its thinking_level). Off for the
   *  rest: OpenAI's and xAI's Chat Completions pages as read did not name it, and a local server (Ollama, llama.cpp) runs whatever
   *  model the owner loaded, which may reject it */
  reasoningEffort?: boolean;
}
export const AGENT_PROVIDER_PRESETS: readonly AgentProviderPreset[] = Object.freeze([
  { id: 'anthropic', family: 'anthropic-messages', baseUrl: 'https://api.anthropic.com', needsKey: true, versionHeader: `anthropic-version: ${ANTHROPIC_VERSION}`, supportsToolChoice: true, parallelToolCalls: true, compatNote: false, local: false, source: 'R§1' },
  { id: 'openai', family: 'openai-chat', baseUrl: 'https://api.openai.com/v1', needsKey: true, versionHeader: null, supportsToolChoice: true, parallelToolCalls: true, compatNote: true, local: false, source: 'R§2.1, R§2.3' },
  { id: 'xai', family: 'openai-chat', baseUrl: 'https://api.x.ai/v1', needsKey: true, versionHeader: null, supportsToolChoice: true, parallelToolCalls: true, compatNote: true, local: false, source: 'R§3.1 (Chat Completions is xAI\'s legacy endpoint)' },
  { id: 'gemini', family: 'openai-chat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, versionHeader: null, supportsToolChoice: true, parallelToolCalls: true, compatNote: true, local: false, source: 'R§4.8 (beta)', reasoningEffort: true },
  { id: 'ollama', family: 'openai-chat', baseUrl: 'http://localhost:11434/v1', needsKey: false, versionHeader: null, supportsToolChoice: false, parallelToolCalls: false, compatNote: false, local: true, source: 'R§5', imageUrlAsString: true },
  { id: 'llamacpp', family: 'openai-chat', baseUrl: 'http://127.0.0.1:9931/v1', needsKey: false, versionHeader: null, supportsToolChoice: true, parallelToolCalls: false, compatNote: false, local: true, source: 'R§6 (port of this README version; the owner types his)' },
]);
/** True when the key and the stills would cross the network unencrypted (http:// to a host other than loopback): the card says so. */
export function isUnencryptedRemote(baseUrl: string): boolean {
  let u: URL;
  try { u = new URL(baseUrl); } catch { return false; }
  return u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
}
