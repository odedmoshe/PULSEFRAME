/**
 * Verify C2 (wave 8 generate, W1): the in-editor agent's run counts a `generate` job's reserved cents in run.spentCents, records them on
 * the step (spentCents) and in «ביטול הכול»'s list of what cannot be undone, checks the remaining run limit BEFORE the call, and stops at
 * its spend limit. The model is the LABELLED `MOCK-scripted-model` (packages/providers agentScripted.ts) with an unpriced row, so only the
 * generate jobs spend; the service is the LABELLED W1 test stand-in (testStandin.ts). No provider is contacted; no socket is opened.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENT_RUN_FINAL, summarizeNotUndone, type AgentRunAnswer } from '@pulseframe/core';
import { AGENT_MODEL_TABLE, AGENT_PROVIDER_PRESETS, createScriptedModel, type ScriptedTurn } from '@pulseframe/providers';
import { createAgentService } from '../agent/loop.ts';
import type { AgentProviders } from '../agent/contract.ts';
import { Auth } from '../auth.ts';
import { actsAsOwner, stampOpen } from '../autonomy.ts';
import { Capabilities } from '../capabilities.ts';
import { loadConfig, type Config } from '../config.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { Exporter } from '../export.ts';
import { Governance, type Principal } from '../governance.ts';
import { createMcp } from '../mcp.ts';
import { Presence } from '../presence.ts';
import { Store } from '../store.ts';
import { generationLedger, writeGenerateLimits } from './limits.ts';
import { createGenerateRuntime, type GenerateRuntimeImpl } from './runtime.ts';
import { standinAdapter, standinTransport } from './testStandin.ts';

let dir = '', cfg: Config, store: Store, gov: Governance, mcp: ReturnType<typeof createMcp>, runtime: GenerateRuntimeImpl, transport: ReturnType<typeof standinTransport>, pid = '';
const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const row = AGENT_MODEL_TABLE.find((r) => r.providerId === 'anthropic')!;
const preset = AGENT_PROVIDER_PRESETS.find((p) => p.id === 'anthropic')!;
const GEN = { service: 'gemini', task: 'image', prompt: 'a red kite over a beach', candidates: 2 };

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-agent-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 9, speechPython: null, voicePython: null, speechModelsDir: path.join(dir, 'speech-models'), backupDir: null };
  store = new Store(dir);
  const auth = new Auth(cfg);
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  const png = path.join(dir, 'a.png');
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=64x48', '-frames:v', '1', png], { stdio: 'ignore' });
  transport = standinTransport([{ pictures: [{ b64: fs.readFileSync(png).toString('base64'), mime: 'image/png' }] }]);
  runtime = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: standinAdapter() }, transport });
  mcp = createMcp(store, auth, new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist')), new Capabilities(store, cfg), new Presence(), gov, undefined, undefined, { generate: runtime });
  pid = store.createProject({ name: 'agent spend' }).doc.id;
  new ConnectorKeyStore(dir).write('generate.gemini', 'AIza-test-key-agent-spend');
  writeGenerateLimits(dir, { monthlyCents: null });
});
afterAll(async () => { await runtime.stop(); await mcp.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

/** A labelled stand-in for the agent's providers with an UNPRICED row: the model's turns spend nothing countable here. */
const providersFor = (model: ReturnType<typeof createScriptedModel>): AgentProviders => ({
  resolve: () => ({ preset, endpoint: { providerId: 'anthropic', family: 'anthropic-messages', baseUrl: preset.baseUrl, model: row.id }, adapter: model, key: null, row: null }),
  view: () => { throw new Error('not used'); },
});
function service(script: readonly ScriptedTurn[]) {
  const model = createScriptedModel(script);
  return createAgentService({ store, gov, mcp, providers: providersFor(model), adapters: new Map([['anthropic-messages', model]]), sleep: async () => {}, stamp: (p) => stampOpen(p, 'open'), actsAsOwner });
}
async function final(svc: ReturnType<typeof createAgentService>, runId: string): Promise<AgentRunAnswer> {
  const t = Date.now();
  for (;;) {
    const a = svc.get(OWNER, pid, runId);
    if (AGENT_RUN_FINAL.includes(a.run.status)) return a;
    if (Date.now() - t > 20_000) throw new Error(`run stayed ${a.run.status}: ${JSON.stringify(a.steps.map((s) => [s.n, s.kind, s.tool?.tool, s.tool?.errorCode]))}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('C2: generate inside the in-editor agent\'s run limit', () => {
  it('W1 C2: the loop adds each generate job\'s reserved cents to run.spentCents, refuses a call over the remaining limit before sending it, and lists the money under «ביטול הכול»', async () => {
    const svc = service([
      { toolCalls: [{ name: 'call_tool', input: { name: 'generate', arguments: GEN } }, { name: 'call_tool', input: { name: 'generate', arguments: GEN } }, { name: 'call_tool', input: { name: 'generate', arguments: GEN } }] },
      { toolCalls: [{ name: 'finish', input: { summary: 'two pictures', outcome: 'partial' } }] },
    ]);
    const sends = transport.sends.length;
    const start = svc.start(OWNER, pid, { goal: 'make pictures', spendLimitCents: 30 });
    const a = await final(svc, start.runId);
    const gens = a.steps.filter((s) => s.tool?.tool === 'generate');
    expect(gens.map((s) => [s.status, s.tool!.errorCode, s.tool!.spentCents])).toEqual([['done', null, 12], ['done', null, 12], ['failed', 'run_spend_limit', undefined]]);
    expect(gens[2]!.tool!.resultSummary).toMatch(/estimated at 12 cents.*6 cents left; nothing was sent/);
    expect(a.run.spentCents).toBe(24);
    for (const s of gens.slice(0, 2)) for (let i = 0; i < 1000 && !['succeeded', 'failed', 'canceled'].includes(store.getJob(s.tool!.jobIds[0]!).status); i++) await new Promise((r) => setTimeout(r, 10));
    expect(transport.sends.length - sends).toBe(4); // two jobs × two provider requests; the third was never sent
    for (const s of gens.slice(0, 2)) expect(generationLedger(store, s.tool!.jobIds[0]!).map((r) => r.reservedCents)).toEqual([6, 6]);
    const money = summarizeNotUndone(a.steps).find((x) => x.kind === 'money_spent');
    expect(money).toMatchObject({ kind: 'money_spent', cents: 24 });
  }, 30_000); // audit 2026-12-02 (X1): honest work: 3.3 s alone under load 16; the run's own wait (final) allows 20 s, which the 5 s default cut short
  it('W1 C2: a run whose generate calls reach its spend limit stops at the limit (scripted model calling generate until the limit)', async () => {
    const svc = service(Array.from({ length: 6 }, () => ({ toolCalls: [{ name: 'call_tool', input: { name: 'generate', arguments: GEN } }] })));
    const start = svc.start(OWNER, pid, { goal: 'keep making pictures', spendLimitCents: 24 });
    const a = await final(svc, start.runId);
    expect([a.run.status, a.run.stopReason, a.run.spentCents]).toEqual(['stopped_at_limit', 'spend_limit', 24]);
    expect(a.steps.filter((s) => s.tool?.tool === 'generate').map((s) => s.tool!.spentCents)).toEqual([12, 12]);
  }, 30_000); // audit 2026-12-02 (X1): honest work: 3.3 s alone under load 16; the run's own wait (final) allows 20 s, which the 5 s default cut short
});
