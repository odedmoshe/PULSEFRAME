/**
 * The pickup door (pickup.ts) on a real server, every port 0 (pickupContracts.ts §2–§9; pickup-verify.md C1, C3, C5, C9, C11).
 * Peers are 127.0.0.x (the bound 127.0.0.1 is admitted for tests and proofs only, as the phone drop's tests do).
 */
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer, type RunningServer } from './index.ts';

let s: RunningServer;
let dir: string;
let pid = '';
const SIZE = 6 * 1024 * 1024;
const bytes = Buffer.from(Array.from({ length: SIZE }, (_, i) => (i * 7) % 253));
const owner = { actor: 'user:local', kind: 'user' as const, scopes: ['observe', 'edit'] as ('observe' | 'edit')[] };
const lines: string[] = [];

function makeJob(name = 'יום ההולדת של נועה'): string {
  const doc = s.store.wholeProject(pid).doc;
  const job = s.store.createJob(pid, 'export', 'user:local', { snapshot: { ...doc, name }, revision: 0, manifest: { options: {} }, warnings: [] });
  fs.mkdirSync(s.store.outDir, { recursive: true });
  fs.writeFileSync(path.join(s.store.outDir, `${job.id}.mp4`), bytes);
  s.store.updateJob(job.id, { status: 'succeeded', output: { file: `${job.id}.mp4`, mimeType: 'video/mp4', bytes: SIZE, manifest: { output: { width: 320, height: 180, frames: 30, frameRate: { num: 30, den: 1 } } } } });
  return job.id;
}
type Raw = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };
function raw(from: string, method: string, target: string, headers: Record<string, string> = {}, body?: string): Promise<Raw> {
  const at = s.pickup.listening()!;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: at.address, port: at.port, localAddress: from, method, path: target, agent: false, headers: { host: `${at.address}:${at.port}`, ...headers } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}
const hello = (from: string, token: string) => raw(from, 'POST', '/hello', { 'content-type': 'application/json' }, JSON.stringify({ token }));
const tokenOf = (url: string) => url.slice(url.indexOf('#') + 1);
const refused = (port: number) => new Promise<boolean>((resolve) => { const c = net.connect({ host: '127.0.0.1', port }); c.once('connect', () => { c.destroy(); resolve(false); }); c.once('error', () => resolve(true)); });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-pickup-door-'));
  s = await startServer({ port: 0, dataDir: path.join(dir, 'data'), dropPort: 0, pickupPort: 0, dropAdmitAddresses: ['127.0.0.1'] });
  pid = s.store.createProject({ name: 'יום ההולדת של נועה' }).doc.id;
}, 120_000);
afterAll(async () => { await s?.close(); vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('the pickup door', () => {
  it('§2 refuses an address that is not admitted, and binds nothing', async () => {
    const job = makeJob();
    for (const a of ['127.0.0.9', '8.8.8.8', '0.0.0.0', '::1']) await expect(s.pickup.open(owner, pid, job, a)).rejects.toMatchObject({ code: 'invalid_address' });
    await expect(s.pickup.open({ actor: 'agent:x', kind: 'agent', scopes: ['observe', 'edit'] } as never, pid, job, '127.0.0.1')).rejects.toMatchObject({ code: 'owner_required' });
    expect(s.pickup.listening()).toBeNull();
  });

  it('§4 one device (C1), re-claim voids the old ticket and the old ticket never counts (C3); ranges; sent in full closes the link and the port', async () => {
    const job = makeJob('נועה\'s "party" (1)\r\nX-Evil: 1 ‮');
    const view = await s.pickup.open(owner, pid, job, '127.0.0.1');
    const at = s.pickup.listening()!;
    expect(view).toMatchObject({ state: 'waiting', fileBytes: SIZE, address: '127.0.0.1', port: at.port });
    const pageRes = await raw('127.0.0.2', 'GET', '/');
    expect([pageRes.status, pageRes.headers['content-type'], pageRes.headers['set-cookie']]).toEqual([200, 'text/html; charset=utf-8', undefined]);
    expect((await raw('127.0.0.2', 'GET', '/', { host: `localhost:${at.port}` })).status).toBe(404);
    expect((await raw('127.0.0.2', 'POST', '/hello', { 'content-type': 'application/json', 'sec-fetch-site': 'same-site' }, JSON.stringify({ token: tokenOf(view.url!) }))).status).toBe(403);
    const first = await hello('127.0.0.2', tokenOf(view.url!));
    expect(first.status).toBe(200);
    const claim = JSON.parse(first.body.toString());
    expect(claim).toMatchObject({ name: 'נועה\'s party (1)X-Evil 1', ext: 'mp4', mimeType: 'video/mp4', bytes: SIZE, seconds: 1, width: 320, height: 180 });
    expect(s.pickup.list(pid)[0]).toMatchObject({ state: 'sending', url: null, device: { ip: '127.0.0.2', sentInFullAt: null } });
    // another device with the right token: 409, not counted
    expect(JSON.parse((await hello('127.0.0.3', tokenOf(view.url!))).body.toString())).toEqual({ error: { code: 'link_used' } });
    // the same device reloads: a new ticket, the old one void (410, never counted, ×5)
    const again = JSON.parse((await hello('127.0.0.2', tokenOf(view.url!))).body.toString());
    for (let i = 0; i < 5; i++) expect(JSON.parse((await raw('127.0.0.2', 'GET', `/f/${claim.ticket}`)).body.toString())).toEqual({ error: { code: 'ticket_replaced' } });
    // the new ticket from another IP: 401, not counted
    expect((await raw('127.0.0.3', 'GET', `/f/${again.ticket}`)).status).toBe(401);
    const head = await raw('127.0.0.2', 'HEAD', `/f/${again.ticket}`);
    expect([head.status, head.headers['content-length'], head.body.length]).toEqual([200, String(SIZE), 0]);
    expect(head.headers['content-disposition']).toMatch(/^attachment; filename="pulseframe-\d{4}-\d{2}-\d{2}\.mp4"; filename\*=UTF-8''%D7%A0%D7%95%D7%A2%D7%94%27s%20party%20%281%29X-Evil%201\.mp4$/);
    expect(head.headers['x-evil']).toBeUndefined();
    const part = await raw('127.0.0.2', 'GET', `/f/${again.ticket}`, { range: 'bytes=0-999' });
    expect([part.status, part.headers['content-range'], Buffer.compare(part.body, bytes.subarray(0, 1000))]).toEqual([206, `bytes 0-999/${SIZE}`, 0]);
    expect(s.pickup.list(pid)[0]!.state).toBe('sending');
    const rest = await raw('127.0.0.2', 'GET', `/f/${again.ticket}`, { range: 'bytes=1000-' });
    expect([rest.status, Buffer.compare(Buffer.concat([part.body, rest.body]), bytes)]).toEqual([206, 0]);
    await new Promise((r) => setTimeout(r, 50));
    const done = s.pickup.list(pid)[0]!;
    expect([done.state, done.closeReason, typeof done.device?.sentInFullAt, done.device!.bytesSent]).toEqual(['closed', 'sent', 'string', SIZE]);
    expect(s.pickup.listening()).toBeNull();
    expect(await refused(at.port)).toBe(true);
  });

  it('§4 counting: wrong tokens lock the peer at 3 and every link at 5; refusals of every other kind count nothing', async () => {
    const view = await s.pickup.open(owner, pid, makeJob(), '127.0.0.1');
    for (let i = 0; i < 3; i++) expect((await hello('127.0.0.4', 'nope')).status).toBe(401);
    expect(JSON.parse((await hello('127.0.0.4', tokenOf(view.url!))).body.toString())).toEqual({ error: { code: 'locked' } });
    expect((await raw('127.0.0.5', 'GET', '/f/../x')).status).toBe(404);
    expect((await hello('127.0.0.5', 'nope')).status).toBe(401);
    expect(s.pickup.list(pid)[0]!.state).toBe('waiting');
    expect((await hello('127.0.0.6', 'nope')).status).toBe(401);
    await new Promise((r) => setTimeout(r, 50));
    expect(s.pickup.list(pid)[0]).toMatchObject({ state: 'closed', closeReason: 'locked' });
  });

  it('§8 pipelined file requests on one socket destroy it (C5)', async () => {
    const view = await s.pickup.open(owner, pid, makeJob(), '127.0.0.1');
    const at = s.pickup.listening()!;
    const ticket = JSON.parse((await hello('127.0.0.7', tokenOf(view.url!))).body.toString()).ticket as string;
    const got = await new Promise<string>((resolve) => {
      const sock = net.connect({ host: at.address, port: at.port, localAddress: '127.0.0.7' }, () => {
        sock.write(Array.from({ length: 50 }, () => `GET /f/${ticket} HTTP/1.1\r\nHost: ${at.address}:${at.port}\r\nRange: bytes=0-${SIZE - 2}\r\n\r\n`).join(''));
      });
      let text = '';
      sock.setEncoding('latin1');
      sock.on('data', (c: string) => { text += c; });
      sock.on('close', () => resolve(text));
    });
    expect((got.match(/HTTP\/1\.1 206/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(s.pickup.list(pid)[0]!.state).toBe('sending');
    s.pickup.close(pid, view.pickupId, 'owner');
  });

  it('§7 deleting the project cuts a transfer in flight (C9)', async () => {
    const view = await s.pickup.open(owner, pid, makeJob(), '127.0.0.1');
    const at = s.pickup.listening()!;
    const ticket = JSON.parse((await hello('127.0.0.8', tokenOf(view.url!))).body.toString()).ticket as string;
    const received = await new Promise<number>((resolve) => {
      let n = 0;
      const req = http.request({ host: at.address, port: at.port, localAddress: '127.0.0.8', path: `/f/${ticket}`, agent: false, headers: { host: `${at.address}:${at.port}` } }, (res) => {
        res.once('data', (c: Buffer) => { n += c.length; res.pause(); s.store.events.emit('projects', { projectId: pid, change: 'deleted' }); setTimeout(() => res.resume(), 100); res.on('data', (d: Buffer) => { n += d.length; }); });
        res.on('close', () => resolve(n));
      });
      req.on('error', () => resolve(n));
      req.end();
    });
    expect(received).toBeLessThan(SIZE);
    expect(s.pickup.list(pid)[0]).toMatchObject({ state: 'closed', closeReason: 'project-deleted' });
  });

  it('§9 no [pickup] line holds an IPv4 address, a secret, an id or the film\'s name', () => {
    const mine = lines.filter((l) => l.startsWith('[pickup]'));
    expect(mine.length).toBeGreaterThan(5);
    for (const l of mine) expect({ l, leak: /\d+\.\d+\.\d+\.\d+|pku_|job_|prj_|נועה|#/.test(l) }).toEqual({ l, leak: false });
  });
});
