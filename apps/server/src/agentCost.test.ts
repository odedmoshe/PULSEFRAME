/**
 * MEASUREMENT of where a run's input tokens go (owner's report of 2026-12-01, row 1). The model is the LABELLED test double
 * `MOCK-scripted-model`; nothing is sent to any provider. A scripted run of a typical short edit ("background music, a title,
 * look, export") goes through the real loop and the editor's own MCP tools in process; every request the loop sent is converted
 * with the family A converter (toAnthropicRequest, the bytes the Anthropic adapter posts) and split by part, then the Anthropic
 * prompt cache is simulated over the run (agentCost.ts). All token numbers are ESTIMATES (characters / 4; pictures by the 28×28
 * patch rule from the PNG header the recording exporter writes at the requested scale); the printed table says so.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { AGENT_RUN_FINAL, type AgentRunAnswer, type ProjectDocument } from '@pulseframe/core';
import { AGENT_MODEL_TABLE, AGENT_PROVIDER_PRESETS, AGENT_REQUEST_PARTS, anthropicPieces, defaultWireEffort, EFFORT_WIRE, outputSplit, createScriptedModel, lastToolResult, openAIChatPieces, simulateAnthropicCache, simulateImplicitCache, toAnthropicRequest, toOpenAIChatRequest, type AgentTurnRequest, type RequestMeasure, type ScriptedTurn } from '@pulseframe/providers';
import { Auth } from './auth.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Exporter } from './export.ts';
import { Governance, type Principal } from './governance.ts';
import { createMcp } from './mcp.ts';
import { Presence } from './presence.ts';
import { Store, type JobRow } from './store.ts';
import type { AgentProviders } from './agent/contract.ts';
import { createAgentService } from './agent/loop.ts';
import { TYPICAL_RUN as TYPICAL_ESTIMATE } from './agent/costsReport.ts';

/** A PNG whose header names the size a real still at this scale would have (the body is not a picture: nothing decodes it here). */
function sizedPng(width: number, height: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); b[24] = 8; b[25] = 2;
  return b;
}
class SizedExporter extends Exporter {
  override async renderStill(doc: ProjectDocument, _r: number, _f: number, scale: 1 | 0.5 | 0.25 = 1): Promise<Buffer> { return sizedPng(Math.round(doc.settings.width * scale), Math.round(doc.settings.height * scale)); }
  override enqueue(_job: JobRow) { /* no worker */ }
}

let dir: string, cfg: Config, store: Store, gov: Governance, mcp: ReturnType<typeof createMcp>, pid = '';
const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const row = AGENT_MODEL_TABLE.find((r) => r.providerId === 'anthropic' && r.id === 'claude-opus-5-5')!;
const preset = AGENT_PROVIDER_PRESETS.find((p) => p.id === 'anthropic')!;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-agent-cost-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 8, speechPython: null, voicePython: null, speechModelsDir: path.join(dir, 'speech-models'), backupDir: null };
  store = new Store(dir);
  const auth = new Auth(cfg);
  const exporter = new SizedExporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  mcp = createMcp(store, auth, exporter, new Capabilities(store, cfg), new Presence(), gov);
  pid = project();
});
afterAll(async () => { await (mcp as any).close?.(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

/** A labelled fixture: a 1920×1080 project, one 50 s sound file cut into 12 clips with a marker each (a short film's timeline). */
function project(): string {
  const id = store.createProject({ name: 'cost measure', width: 1920, height: 1080, frameRate: { num: 30, den: 1 } }).doc.id;
  const prov = { origin: 'fixture' as const, importedAt: '2026-12-01T00:00:00Z', importedBy: 'test' };
  const bytes = Buffer.from('a labelled fixture: not a real recording');
  const contentHash = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  const tmp = path.join(store.tmpDir, 'fixture.wav'); fs.writeFileSync(tmp, bytes); store.putBlob(contentHash, tmp, bytes.length, 'audio/wav');
  const audio = { kind: 'audio' as const, name: 'voice.wav', contentHash, byteSize: bytes.length, container: 'wav', mimeType: 'audio/wav', duration: T.rt(50, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov };
  const asset = store.commit({ projectId: id, actor: 'test', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: audio } }] }).results[0]!.output!.assetId as string;
  for (let i = 0; i < 12; i++) store.commit({ projectId: id, actor: 'test', ops: [{ op: 'add_clip', args: { assetId: asset, start: T.rt(i * 4, 1), duration: T.rt(4, 1) } }, { op: 'add_marker', args: { time: T.rt(i * 4, 1), label: `shot ${i + 1}` } }] });
  return id;
}

/** Calls a tool by name, through the loop's call_tool when the core list does not hold it (so the same script runs before and after). */
const call = (req: AgentTurnRequest, name: string, input: Record<string, unknown>) =>
  req.tools.some((t) => t.name === name) ? { name, input } : { name: 'call_tool', input: { name, arguments: input } };
const turn = (...calls: [string, Record<string, unknown>][]): ScriptedTurn => (req) => ({ text: 'next', toolCalls: calls.map(([n, i]) => call(req, n, i)) });
const marker = (label: string, at: number) => ({ op: 'add_marker', args: { time: T.rt(at, 1), label } });
/** A typical short run: 16 model turns. */
export const TYPICAL_RUN: ScriptedTurn[] = [
  turn(['update_plan', { steps: [{ title: 'לקרוא' }, { title: 'מוזיקה' }, { title: 'כותרת' }, { title: 'לבדוק' }, { title: 'לייצא' }] }]),
  turn(['get_summary', {}], ['get_timeline', {}]),
  turn(['list_catalog', {}]),
  turn(['render_contact_sheet', { frames: [0, 300, 600, 900, 1200, 1490] }]),
  turn(['apply_transaction', { ops: [marker('music', 0)] }]),
  turn(['render_frame', { frameIndex: 30 }]),
  turn(['apply_transaction', { ops: [marker('title', 1)] }]),
  turn(['render_frame', { frameIndex: 60 }]),
  turn(['get_timeline', {}]),
  turn(['apply_transaction', { ops: [marker('end', 40)] }]),
  turn(['render_frame', { frameIndex: 1200 }]),
  turn(['render_frame', { frameIndex: 1400 }]),
  turn(['export_project', { format: 'wav' }]),
  (req) => ({ toolCalls: [{ name: 'wait_for_job', input: { jobId: (lastToolResult(req, 'export_project') as any)?.jobId ?? 'none', timeoutSeconds: 1 } }] }),
  turn(['update_plan', { steps: [{ title: 'לקרוא', status: 'done' }, { title: 'לייצא', status: 'done' }] }]),
  turn(['finish', { summary: 'done', outcome: 'done' }]),
];
const OUT_TOKENS_PER_TURN = 600; // ASSUMPTION for the estimate: a tool-call turn with adaptive thinking at the default effort

export async function measureRun(script: ScriptedTurn[] = TYPICAL_RUN) {
  const model = createScriptedModel(script);
  const providers: AgentProviders = { resolve: () => ({ preset, endpoint: { providerId: 'anthropic', family: 'anthropic-messages', baseUrl: preset.baseUrl, model: row.id }, adapter: model, key: null, row }), view: () => { throw new Error('not used'); } };
  const svc = createAgentService({ store, gov, mcp, providers, adapters: new Map([['anthropic-messages', model]]), sleep: async () => {} });
  const id = svc.start(OWNER, pid, { goal: 'תוסיפו מוזיקת רקע, כותרת בהתחלה, תבדקו ותייצאו / add background music and a title, check and export', stepLimit: null, spendLimitCents: null }).runId;
  let a: AgentRunAnswer;
  for (const t = Date.now(); ; await new Promise((r) => setTimeout(r, 15))) { a = svc.get(OWNER, pid, id); if (AGENT_RUN_FINAL.includes(a.run.status) || Date.now() - t > 20_000) break; }
  await svc.whenIdle(id);
  const pieces = model.requests.map((r) => anthropicPieces(toAnthropicRequest(r, row.id)));
  return { run: a!, requests: model.requests, measures: simulateAnthropicCache(pieces) };
}
/** Dollars of a run from the measures, Opus 5.5 prices from the table (estimate). */
export function dollarsOf(ms: RequestMeasure[]): number {
  const p = row;
  const read = p.priceCacheReadPerMTok ?? p.priceInPerMTok!, write = p.priceCacheWritePerMTok ?? p.priceInPerMTok!;
  return ms.reduce((s, m) => s + (m.uncached * p.priceInPerMTok! + m.cacheRead * read + m.cacheWrite * write + OUT_TOKENS_PER_TURN * p.priceOutPerMTok!) / 1e6, 0);
}
export function table(ms: RequestMeasure[]): string {
  const head = ['step', ...AGENT_REQUEST_PARTS, 'total', 'cacheRead', 'cacheWrite', 'uncached'];
  const lines = ms.map((m, i) => [String(i + 1), ...AGENT_REQUEST_PARTS.map((p) => String(m.byPart[p])), String(m.total), String(m.cacheRead), String(m.cacheWrite), String(m.uncached)]);
  const sum = (f: (m: RequestMeasure) => number) => String(ms.reduce((s, m) => s + f(m), 0));
  lines.push(['sum', ...AGENT_REQUEST_PARTS.map((p) => sum((m) => m.byPart[p])), sum((m) => m.total), sum((m) => m.cacheRead), sum((m) => m.cacheWrite), sum((m) => m.uncached)]);
  return ['ESTIMATE (chars/4; pictures by 28x28 patches), input tokens per request:', head.join('\t'), ...lines.map((l) => l.join('\t'))].join('\n');
}

describe('where a run\'s input tokens go (MOCK scripted model; estimates)', () => {
  it('measures a typical 16-turn run by part, with the Anthropic cache simulated', async () => {
    const { run, measures, requests } = await measureRun();
    console.log(`${table(measures)}\nrun ${run.run.status}; tools sent ${requests[0]!.tools.length}; estimated cost at Opus 5.5 prices with ${OUT_TOKENS_PER_TURN} output tokens a turn: $${dollarsOf(measures).toFixed(3)}`);
    expect(run.run.status).toBe('succeeded');
    expect(measures.length).toBe(16);
    // BEFORE (2026-12-01, this table at commit 84e12e8): 1,437,337 input tokens, 1,135,945 of them uncached; 44 tools, 13,604 tokens
    // of definitions a request; one catalogue answer of ~83,000 tokens sent again on every step; about $5.94 at Opus 5.5 prices.
    const sum = (f: (m: RequestMeasure) => number) => measures.reduce((n, m) => n + f(m), 0);
    expect(sum((m) => m.total)).toBeLessThan(200_000);
    expect(sum((m) => m.uncached + m.cacheWrite)).toBeLessThan(40_000);
    expect(sum((m) => m.cacheRead) / sum((m) => m.total)).toBeGreaterThan(0.8);
    expect(Math.max(...measures.map((m) => m.byPart.tools))).toBeLessThan(6_000);
    expect(Math.max(...measures.map((m) => m.total))).toBeLessThan(15_000);
    expect(dollarsOf(measures)).toBeLessThan(0.5);
    // family C sends no markers: the loop keeps the prefix stable so the provider's implicit cache can hit (an upper estimate)
    const preset = AGENT_PROVIDER_PRESETS.find((p) => p.id === 'openai')!;
    const implicit = simulateImplicitCache(requests.map((r) => openAIChatPieces(toOpenAIChatRequest(r, 'm', preset))));
    expect(implicit.reduce((n, m) => n + m.cacheRead, 0) / implicit.reduce((n, m) => n + m.total, 0)).toBeGreaterThan(0.7);
  }, 60_000);
});

/** The model turns of a run as its steps recorded them (the ledger's own rows: text and every call's input). */
const modelTurns = (a: AgentRunAnswer) => a.steps.filter((s) => s.kind === 'model' && s.model).map((s) => ({ toolCalls: s.model!.toolCalls.map((c) => ({ name: c.tool, input: c.input })) }));

describe('where a run\'s OUTPUT tokens go (MOCK scripted model; tool arguments measured, thinking and text ASSUMED)', () => {
  it('splits the typical run\'s output into thinking, visible text and tool-call arguments', async () => {
    const { run, requests, measures } = await measureRun();
    const turns = modelTurns(run);
    expect(turns.length).toBe(16);
    // the estimate of `pnpm agent:costs --estimate` is pinned to this measurement (within 10 %)
    const sum = (f: (m: RequestMeasure) => number) => measures.reduce((n, m) => n + f(m), 0);
    const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(50, b * 0.1);
    expect([near(sum((m) => m.cacheRead), TYPICAL_ESTIMATE.input.cacheRead), near(sum((m) => m.cacheWrite), TYPICAL_ESTIMATE.input.cacheWrite), near(sum((m) => m.uncached), TYPICAL_ESTIMATE.input.uncached)]).toEqual([true, true, true]);
    expect(near(outputSplit(turns, 'low', 'after').toolArgs, TYPICAL_ESTIMATE.toolArgTokens)).toBe(true);
    // BEFORE (2026-12-01, before this pass): no effort sent (Opus 5.5 runs its default, medium), no output rules in the prompt
    const before = outputSplit(turns, defaultWireEffort('anthropic', row.id), 'before');
    console.log(`OUTPUT split, ESTIMATE (tool arguments measured at chars/4 from the steps; thinking and text are OUTPUT_ASSUMPTIONS, not measured): before ${JSON.stringify(before)}`);
    expect(before.toolArgs).toBeGreaterThan(0);
    expect(before.toolArgs).toBeLessThan(1_000); // the typical run's calls are small: thinking and text are where output goes
    expect(before.thinking).toBeGreaterThan(before.text + before.toolArgs);
    // AFTER: the run's default effort (economical → low, sent on every request) and the prompt's output rules
    expect(run.run.effort).toBe('economical');
    expect(new Set(requests.map((r) => toAnthropicRequest(r, row.id).output_config?.effort))).toEqual(new Set(['low']));
    const after = outputSplit(turns, EFFORT_WIRE[run.run.effort!], 'after');
    console.log(`OUTPUT split, ESTIMATE: after ${JSON.stringify(after)}`);
    expect(after.total).toBeLessThan(before.total * 0.5);
  }, 60_000);
});
