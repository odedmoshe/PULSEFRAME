/**
 * index.ts wiring of «יצירה» (wave 8 generate, W1): ONE runtime instance for REST and MCP; without the TEST seam the production adapter
 * and transport are used (state honest: not_built until W2 merges, then not_connected without a key); with the labelled `generateTest`
 * seam (the W1 test stand-in) a request made over REST is read back over MCP. Port 0; nothing reaches any provider.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GEMINI_ADAPTER_BUILT } from '@pulseframe/providers';
import { startServer, type RunningServer } from '../index.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { standinAdapter, standinTransport } from './testStandin.ts';

const dirs: string[] = [];
const servers: RunningServer[] = [];
afterAll(async () => { for (const s of servers) await s.close(); for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
async function boot(deps: Parameters<typeof startServer>[1] = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-wiring-'));
  dirs.push(dataDir);
  const s = await startServer({ port: 0, dataDir, backupDir: null, dropPort: 0, pickupPort: 0, mode: 'open' } as never, deps);
  servers.push(s);
  const h = { authorization: `Bearer ${s.auth.tokens.agent}`, 'content-type': 'application/json', connection: 'close' }; // an editing agent (the server in open mode)
  return { s, h };
}

describe('server wiring', () => {
  it('production path: GET /api/v1/generate answers the honest state of the real adapter (no network call)', async () => {
    const { s, h } = await boot();
    const r = await fetch(`${s.url}/api/v1/generate`, { headers: h });
    const g = (await r.json() as { id: string; state: string }[]).find((x) => x.id === 'gemini')!;
    expect(g.state).toBe(GEMINI_ADAPTER_BUILT ? 'not_connected' : 'not_built');
  });
  it('the labelled seam: a request made over REST is the same job MCP reads (one runtime instance)', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
    const transport = standinTransport([{ pictures: [{ b64: png.toString('base64'), mime: 'image/png' }] }]);
    const { s, h } = await boot({ generateTest: { adapters: { gemini: standinAdapter() }, transport } });
    new ConnectorKeyStore(s.cfg.dataDir).write('generate.gemini', 'AIza-wiring-test-key');
    const pid = s.store.createProject({ name: 'wiring' }).doc.id;
    const start = await fetch(`${s.url}/api/v1/projects/${pid}/generate`, { method: 'POST', headers: h, body: JSON.stringify({ service: 'gemini', task: 'image', prompt: 'a kite', candidates: 1 }) });
    expect([start.status, start.status === 202 ? null : await start.clone().text()]).toEqual([202, null]);
    const job = await start.json() as { jobId: string };
    expect(s.generate.get({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, pid, job.jobId).jobId).toBe(job.jobId);
    const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { ...h, accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_generation', arguments: { projectId: pid, jobId: job.jobId } } }) });
    const text = await r.text();
    expect(text).toContain(job.jobId);
    expect(text).not.toContain('generate_not_built');
  });
});
