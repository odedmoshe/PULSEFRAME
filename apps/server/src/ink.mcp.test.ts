/**
 * «ציור חי» for agents (wave 8 ink, proof check I12 at unit level), through a real server on port 0 and its MCP endpoint (JSON-RPC
 * over HTTP, as an agent sends it): add_ink with readable arrays is stored packed; get_timeline (and get_summary) show the kind's
 * summary — counts and the box — and never a packed string; a propose-mode credential gets a proposal and the project is
 * unchanged; an observe credential is refused; no REST ink route exists (cut, C7 of the verifier's cut list).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { isInkPayload, unpackInkPoints, type ProjectDocument } from '@pulseframe/core';
import type { Principal } from './governance.ts';
import { startServer, type RunningServer } from './index.ts';
import { buildOpenApi } from './openapi.ts';

const R = { num: 30, den: 1 };
const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
let s: RunningServer, dir: string, pid = '', proposeToken = '';
let rpcId = 0;
async function tool(token: string, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; data: any }> {
  const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }) });
  const raw = await r.text();
  const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : raw);
  const text = msg.result?.content?.[0]?.text ?? JSON.stringify(msg.error ?? msg);
  let data: unknown = text; try { data = JSON.parse(text); } catch { /* a plain message */ }
  return { isError: !!msg.result?.isError || !!msg.error, text, data };
}
const stored = () => s.store.getProject(pid).doc as ProjectDocument;
const inkClips = (doc: ProjectDocument) => Object.values(doc.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).filter((c) => c.type === 'drawn' && isInkPayload(c.drawn));
const STROKES = [
  { brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: [-1000, -500, 0, 500, 1000], y: [0, 400, 600, 400, 0], t: [0, 30, 60, 90, 120] },
  { brush: 'neon', color: '#00FFAA', width: 160, at: 400, x: [0, 0], y: [-800, 800], t: [0, 200] },
];

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-ink-mcp-'));
  s = await startServer({ port: 0, dataDir: dir, libraryDir: null, backupDir: null });
  pid = s.store.createProject({ name: 'ink mcp' }).doc.id;
  proposeToken = s.governance.createGrant({ name: 'ink proposer', mode: 'propose' }, OWNER).token;
}, 60_000);
afterAll(async () => {
  await s?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('«ציור חי» over MCP (I12)', () => {
  it('add_ink with arrays is stored as one drawing, its points packed around the anchor', async () => {
    const r = await tool(s.auth.tokens.agent, 'add_ink', { projectId: pid, start: T.frameTime(30, R), strokes: STROKES });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.committed).toBe(true);
    const clips = inkClips(stored());
    expect(clips).toHaveLength(1);
    const p = clips[0]!.type === 'drawn' && isInkPayload(clips[0]!.drawn) ? clips[0]!.drawn : null;
    expect(p!.strokes.map((k) => [k.brush, k.color, k.n])).toEqual([['marker', '#FFCC00', 5], ['neon', '#00FFAA', 2]]);
    // the anchor is the centre of the points' box (x −1000…1000, y −800…800 → 0, 0), so the stored points are the given ones
    expect(unpackInkPoints(p!.strokes[0]!.pts)).toEqual({ x: STROKES[0]!.x, y: STROKES[0]!.y, t: STROKES[0]!.t });
  });
  it('get_timeline and get_summary show the summary (counts and box) and no packed string', async () => {
    const p = (inkClips(stored())[0] as Extract<ReturnType<typeof inkClips>[number], { type: 'drawn' }>).drawn;
    if (!isInkPayload(p)) throw new Error('not ink');
    const tl = await tool(s.auth.tokens.agent, 'get_timeline', { projectId: pid });
    expect(tl.isError, tl.text).toBe(false);
    const clip = tl.data.tracks.flatMap((t: any) => t.clips).find((c: any) => c.type === 'drawn');
    expect(clip.drawn).toMatchObject({ kind: 'ink', strokes: 2, points: 7, brushes: { marker: 1, neon: 1 }, drawMs: 600, play: 'drawn', speed: '1' });
    expect(clip.drawn.box).toEqual({ x: -0.104, y: -0.088, w: 0.208, h: 0.176 }); // each point widened by half its own stroke's width, in frame heights
    expect(clip.drawn.name).toEqual({ he: 'ציור', en: 'Drawing' });
    for (const k of p.strokes) expect(tl.text).not.toContain(k.pts);
    expect(tl.text).not.toMatch(/"pts"/);
    const sum = await tool(s.auth.tokens.agent, 'get_summary', { projectId: pid });
    expect(sum.isError, sum.text).toBe(false);
    for (const k of p.strokes) expect(sum.text).not.toContain(k.pts);
  });
  it('a propose-mode credential gets a proposal; the project is unchanged until the owner decides', async () => {
    const rev = s.store.getProject(pid).revision;
    const r = await tool(proposeToken, 'add_ink', { projectId: pid, start: T.frameTime(300, R), strokes: STROKES });
    expect(r.isError, r.text).toBe(false);
    expect(r.data).toMatchObject({ proposed: true, committed: false, status: 'open' });
    expect(r.data.proposalId).toMatch(/\w/);
    expect(s.store.getProject(pid).revision).toBe(rev);
    expect(inkClips(stored())).toHaveLength(1);
    const listed = s.governance.listProposals(pid, 'open');
    expect(listed.map((x: any) => x.id)).toContain(r.data.proposalId);
  });
  it('an observe credential is refused, and nothing is stored', async () => {
    const rev = s.store.getProject(pid).revision;
    const r = await tool(s.auth.tokens.observer, 'add_ink', { projectId: pid, start: T.frameTime(600, R), strokes: STROKES });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/insufficient_scope|scope/);
    const e = await tool(s.auth.tokens.observer, 'edit_ink', { projectId: pid, clipId: inkClips(stored())[0]!.id, play: 'all' });
    expect(e.isError).toBe(true);
    expect(s.store.getProject(pid).revision).toBe(rev);
  });
  it('no REST ink route: OpenAPI has no path with "ink" as a segment, and GET …/ink/:clipId answers 404', async () => {
    const doc = buildOpenApi() as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths).filter((p) => /\/ink(\/|$)/.test(p))).toEqual([]);
    const clipId = inkClips(stored())[0]!.id;
    const r = await fetch(`${s.url}/api/v1/projects/${pid}/ink/${clipId}`, { headers: { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' } });
    expect(r.status).toBe(404);
  });
});
