/**
 * Where the in-editor agent's input tokens go (owner's report of 2026-12-01, row 1). An ESTIMATE, labelled everywhere it is shown:
 * text tokens ≈ characters / 4; a picture ≈ one token per 28×28 pixel patch (the claude-api skill's current rule, "verify via the
 * Vision docs"), read from the PNG header's width and height (a JPEG or an unreadable header counts AGENT_IMAGE_TOKENS_FALLBACK).
 *
 * Two uses: the measurement test (apps/server/src/agentCost.test.ts) splits each request a run sent by part, and simulates the
 * Anthropic prompt cache over the run's requests (a prefix match up to each `cache_control` breakpoint, render order tools → system
 * → messages, the model's minimum cacheable prefix, a 20-position lookback); and the loop's spend estimate before a call.
 * Nothing here is a provider's count: the ledger keeps the provider's own `usage`.
 */
import type { AnthropicMessagesRequest, OpenAIChatRequest } from './agentModel.ts';

export const AGENT_CHARS_PER_TOKEN = 4;
/** a picture whose size cannot be read from its header: the skill's 1280×720 "safe default" cap of about 1,200 tokens */
export const AGENT_IMAGE_TOKENS_FALLBACK = 1200;
/** the skill's table (prompt-caching.md, API reference): 512 tokens on Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 5.2 */
export const ANTHROPIC_MIN_CACHE_TOKENS = 512;

export const textTokens = (chars: number): number => Math.ceil(chars / AGENT_CHARS_PER_TOKEN);
/** Width and height from a base64 PNG's IHDR chunk, or null. */
export function pngSize(base64: string): { width: number; height: number } | null {
  try {
    const b = Buffer.from(base64.slice(0, 64), 'base64');
    if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  } catch { return null; }
}
/** Estimated tokens of one picture: ceil(w/28) × ceil(h/28) (estimate). */
export function imageTokens(base64: string): number {
  const s = pngSize(base64);
  return s ? Math.ceil(s.width / 28) * Math.ceil(s.height / 28) : AGENT_IMAGE_TOKENS_FALLBACK;
}

export type AgentRequestPart = 'system' | 'tools' | 'history' | 'toolAnswers' | 'images';
export const AGENT_REQUEST_PARTS: readonly AgentRequestPart[] = ['system', 'tools', 'history', 'toolAnswers', 'images'];
/** One rendered piece of a request in prompt order, with its estimated tokens and whether a cache breakpoint sits on it. */
export interface PromptPiece { part: AgentRequestPart; key: string; tokens: number; breakpoint: boolean }

/** A family A request body as pieces in render order (tools → system → messages). */
export function anthropicPieces(body: AnthropicMessagesRequest): PromptPiece[] {
  const out: PromptPiece[] = [];
  const s = (v: unknown) => JSON.stringify(v);
  for (const t of body.tools ?? []) { const { cache_control, ...rest } = t; out.push({ part: 'tools', key: s(rest), tokens: textTokens(s(rest).length), breakpoint: !!cache_control }); }
  if (typeof body.system === 'string') out.push({ part: 'system', key: body.system, tokens: textTokens(body.system.length), breakpoint: false });
  else for (const b of body.system ?? []) out.push({ part: 'system', key: b.text, tokens: textTokens(b.text.length), breakpoint: !!b.cache_control });
  body.messages.forEach((m, mi) => {
    const blocks = typeof m.content === 'string' ? [{ type: 'text' as const, text: m.content }] : m.content;
    blocks.forEach((b) => {
      const bp = !!(b as { cache_control?: unknown }).cache_control;
      const { cache_control: _c, ...plain } = b as Record<string, unknown>;
      if (b.type === 'image') { out.push({ part: 'images', key: s(plain), tokens: imageTokens(b.source.data), breakpoint: bp }); return; }
      if (b.type === 'tool_result') {
        const content = typeof b.content === 'string' ? [{ type: 'text' as const, text: b.content }] : b.content;
        const text = content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
        out.push({ part: 'toolAnswers', key: s({ ...plain, content: text }), tokens: textTokens(text.length + 40), breakpoint: bp && !content.some((c) => c.type === 'image') });
        const imgs = content.filter((c) => c.type === 'image');
        imgs.forEach((c, i) => out.push({ part: 'images', key: s(c), tokens: imageTokens((c as { source: { data: string } }).source.data), breakpoint: bp && i === imgs.length - 1 }));
        return;
      }
      out.push({ part: 'history', key: `${m.role}:${mi}:${s(plain)}`, tokens: textTokens(s(plain).length), breakpoint: bp });
    });
  });
  return out;
}
/** A family C request as pieces (system, tools, then messages; images inside user content parts). No breakpoints (implicit caching). */
export function openAIChatPieces(body: OpenAIChatRequest): PromptPiece[] {
  const out: PromptPiece[] = [];
  const s = (v: unknown) => JSON.stringify(v);
  for (const t of body.tools ?? []) out.push({ part: 'tools', key: s(t), tokens: textTokens(s(t).length), breakpoint: false });
  for (const m of body.messages) {
    if (m.role === 'system') { out.push({ part: 'system', key: m.content, tokens: textTokens(m.content.length), breakpoint: false }); continue; }
    if (m.role === 'tool') { out.push({ part: 'toolAnswers', key: s(m), tokens: textTokens(m.content.length + 40), breakpoint: false }); continue; }
    if (m.role === 'user' && Array.isArray(m.content)) {
      for (const c of m.content) {
        if (c.type === 'text') out.push({ part: 'history', key: s(c), tokens: textTokens(c.text.length), breakpoint: false });
        else { const url = typeof c.image_url === 'string' ? c.image_url : c.image_url.url; out.push({ part: 'images', key: url.slice(0, 200), tokens: imageTokens(url.slice(url.indexOf(',') + 1)), breakpoint: false }); }
      }
      continue;
    }
    out.push({ part: 'history', key: s(m), tokens: textTokens(s(m).length), breakpoint: false });
  }
  return out;
}

export interface RequestMeasure { byPart: Record<AgentRequestPart, number>; total: number; cacheRead: number; cacheWrite: number; uncached: number }
/**
 * The Anthropic prompt cache over a run's requests, in order (an ESTIMATE of the documented behaviour, the claude-api skill
 * prompt-caching.md): an entry is written at each breakpoint whose prefix is at least `minTokens`; a request reads the longest of
 * its breakpoint prefixes (or a prefix within 20 pieces before one) that an earlier request wrote; tokens up to its last breakpoint
 * that were not read are written; the rest is uncached input. Expiry (5 minutes) is not modelled: a run's steps are seconds apart.
 */
export function simulateAnthropicCache(requests: readonly PromptPiece[][], minTokens = ANTHROPIC_MIN_CACHE_TOKENS): RequestMeasure[] {
  const written = new Set<string>();
  return requests.map((pieces) => {
    const byPart = Object.fromEntries(AGENT_REQUEST_PARTS.map((p) => [p, 0])) as Record<AgentRequestPart, number>;
    const hashes: string[] = [];
    const cum: number[] = [];
    let h = '', t = 0;
    for (const p of pieces) { byPart[p.part] += p.tokens; h = `${h.length > 64 ? hashOf(h) : h}|${hashOf(p.key)}`; hashes.push(h); t += p.tokens; cum.push(t); }
    const bps = pieces.map((p, i) => (p.breakpoint ? i : -1)).filter((i) => i >= 0);
    let read = 0;
    for (const b of bps) for (let j = b; j >= Math.max(0, b - 20); j--) if (written.has(hashes[j]!)) { read = Math.max(read, cum[j]!); break; }
    const last = bps.length ? cum[bps[bps.length - 1]!]! : 0;
    for (const b of bps) if (cum[b]! >= minTokens) written.add(hashes[b]!);
    const cacheable = last >= minTokens ? last : 0;
    const cacheWrite = Math.max(0, cacheable - read);
    return { byPart, total: t, cacheRead: read, cacheWrite, uncached: t - read - cacheWrite };
  });
}
/** Implicit prefix caching (family C): what an earlier request's prefix covers, an UPPER estimate of a hit (the provider decides). */
export function simulateImplicitCache(requests: readonly PromptPiece[][]): RequestMeasure[] {
  let prev: string[] = [];
  return requests.map((pieces) => {
    const byPart = Object.fromEntries(AGENT_REQUEST_PARTS.map((p) => [p, 0])) as Record<AgentRequestPart, number>;
    let read = 0, t = 0, same = true;
    const keys = pieces.map((p) => p.key);
    pieces.forEach((p, i) => { byPart[p.part] += p.tokens; t += p.tokens; if (same && prev[i] === keys[i]) read += p.tokens; else same = false; });
    prev = keys;
    return { byPart, total: t, cacheRead: read, cacheWrite: 0, uncached: t - read };
  });
}
function hashOf(s: string): string {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length.toString(36)}`;
}
