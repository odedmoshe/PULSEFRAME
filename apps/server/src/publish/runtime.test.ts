/**
 * «פרסום» W1: the publish runtime against a real Store, with a LABELLED stand-in YouTube adapter (`standIn`, below) in place of W2's
 * publish/youtube.ts. The stand-in contacts nothing: it records what the job handed it and answers like the contract says the real
 * adapter does (a result only after its own read-back; PublishJobError on failure). Synthetic export files are written at test time
 * into the store's out/ folder and deleted with the temp folder. No real service, no real credential.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describeCredits, PUBLISH_API, PUBLISH_JOB_TYPE, PUBLISH_LIMITS, type CreditLine, type PublishResult } from '@pulseframe/core';
import { loadConfig, type Config } from '../config.ts';
import { ConnectorKeyStore, readConnectorSettings } from '../connectors/keys.ts';
import { Governance, type Principal } from '../governance.ts';
import { ApiError, Store } from '../store.ts';
import { PublishJobError, type YoutubeAdapter, type YoutubeUploadCtx } from './contract.ts';
import { progressOf, sessionFileOf } from './job.ts';
import { createPublishRuntime, isInside, notBuiltYoutubeAdapter, type PublishRuntimeImpl } from './runtime.ts';

const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const AGENT: Principal = { actor: 'agent:a', kind: 'agent', scopes: ['observe', 'edit'] };
const OTHER: Principal = { actor: 'agent:b', kind: 'agent', scopes: ['observe', 'edit'] };
const STAND_IN_SECRET = 'stand-in-client-secret-abcdef';

/** LABELLED TEST STAND-IN for W2's YoutubeAdapter: nothing is contacted. `hold` makes upload wait for the abort signal. */
function standIn(opts: { ready?: boolean; hold?: boolean; fail?: unknown; remoteIdBeforeHold?: string } = {}) {
  const calls: YoutubeUploadCtx[] = [];
  let release: (() => void) | null = null;
  const a: YoutubeAdapter & { calls: YoutubeUploadCtx[]; label: 'TEST STAND-IN: youtube'; release(): void } = {
    label: 'TEST STAND-IN: youtube', calls,
    release: () => release?.(),
    state: () => (opts.ready === false ? { clientSet: true, signedInAt: null } : { clientSet: true, signedInAt: '2026-11-30T10:00:00.000Z' }),
    setClient: () => {}, deleteClient: () => {}, signIn: async () => ({ authorizeUrl: 'http://127.0.0.1:1/stand-in', listensUntil: '' }), signOut: () => {},
    async upload(ctx) {
      calls.push(ctx);
      ctx.report({ stage: 'uploading', bytes: ctx.file.bytes, total: ctx.file.bytes });
      if (opts.remoteIdBeforeHold) ctx.report({ remoteId: opts.remoteIdBeforeHold });
      if (opts.hold) await new Promise<void>((res, rej) => { release = res; ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }); });
      if (opts.fail) throw opts.fail;
      ctx.report({ stage: 'verifying', remoteId: 'vid_standin' });
      return { destination: 'youtube', remoteId: 'vid_standin', url: 'https://www.youtube.com/watch?v=vid_standin', visibility: ctx.meta.visibility, publishAt: ctx.meta.publishAt ?? null, thumbnail: ctx.thumbnail ? 'set' : 'none', warnings: [] };
    },
    stop: async () => {},
  };
  return a;
}

let dir = '', out = '', cfg: Config, store: Store, gov: Governance, keys: ConnectorKeyStore, rt: PublishRuntimeImpl, pid = '';
const NOW = Date.parse('2026-12-01T12:00:00Z');
const boot = (adapter: YoutubeAdapter) => { rt = createPublishRuntime({ cfg, store, gov, keys, test: { now: () => NOW } }, adapter); return rt; };

/** A finished export job of `projectId` with a synthetic file of `bytes` bytes (the job row records the size, as export.ts does). */
function exportJob(opts: { projectId?: string; format?: string; mime?: string; ext?: string; bytes?: number; width?: number; height?: number; licence?: unknown; status?: string; type?: string } = {}) {
  const j = store.createJob(opts.projectId ?? pid, opts.type ?? 'export', 'user:local', { options: { format: opts.format ?? 'mp4-h264-aac' } });
  const file = `${j.id}.${opts.ext ?? 'mp4'}`;
  const buf = Buffer.alloc(opts.bytes ?? 4096, 7);
  fs.writeFileSync(path.join(store.outDir, file), buf);
  store.updateJob(j.id, { status: opts.status ?? 'succeeded', output: { file, bytes: buf.length, mimeType: opts.mime ?? 'video/mp4', options: { format: opts.format ?? 'mp4-h264-aac' }, manifest: { output: { width: opts.width ?? 1920, height: opts.height ?? 1080 } }, ...(opts.licence ? { licence: opts.licence } : {}) } });
  return { id: j.id, path: path.join(store.outDir, file), sha: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
}
const png = () => exportJob({ format: 'png', mime: 'image/png', ext: 'png', bytes: 2048 });
const errOf = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); } catch (e) { return e as ApiError; } throw new Error('expected a refusal'); };
const META = { title: 'A walk by the sea', madeForKids: false };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-rt-'));
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-out-'));
  cfg = { ...loadConfig({}), dataDir: path.join(dir, 'data'), port: 0 };
  store = new Store(cfg.dataDir);
  gov = new Governance(store);
  keys = new ConnectorKeyStore(cfg.dataDir);
  pid = store.createProject({ name: 'Sea walk' }).doc.id;
});
afterEach(async () => {
  await rt?.stop();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
});

describe('destinations and the folder setting', () => {
  it('YouTube: not_built with the labelled not-built adapter; needs_sign_in / ready from the adapter, with the 7-day estimate', () => {
    expect(boot(notBuiltYoutubeAdapter).destinations(OWNER)[0]).toMatchObject({ destination: 'youtube', state: 'not_built' });
    expect(boot(standIn({ ready: false })).destinations(OWNER)[0]).toMatchObject({ state: 'needs_sign_in', clientSet: true, signedInAt: null });
    expect(boot(standIn()).destinations(OWNER)[0]).toEqual({ destination: 'youtube', state: 'ready', clientSet: true, signedInAt: '2026-11-30T10:00:00.000Z', signInExpiresEstimate: '2026-12-07T10:00:00.000Z' });
  });
  it('the not-built adapter answers 501 publish_not_built on the client and sign-in calls (W2 builds them)', async () => {
    boot(notBuiltYoutubeAdapter);
    expect((await errOf(() => rt.setClient(OWNER, { clientId: 'x'.repeat(12), clientSecret: 'y'.repeat(9) }))).code).toBe(PUBLISH_API.notBuilt.code);
    expect((await errOf(rt.signIn(OWNER))).code).toBe(PUBLISH_API.notBuilt.code);
  });
  it('folder: needs_folder → set (absolute, existing, writable) → ready; stored in connectors.json; null forgets it', () => {
    boot(standIn());
    expect(rt.destinations(OWNER)[1]).toEqual({ destination: 'folder', state: 'needs_folder', folder: null });
    expect(rt.setSettings(AGENT, out)).toEqual({ folder: out });
    expect(readConnectorSettings(cfg.dataDir).publish.folder).toBe(out);
    expect(rt.destinations(OWNER)[1]).toEqual({ destination: 'folder', state: 'ready', folder: out });
    expect(rt.setSettings(OWNER, null)).toEqual({ folder: null });
    expect(rt.settings(OWNER)).toEqual({ folder: null });
  });
  it('folder: a relative path, a missing folder, a file are folder_invalid; the data folder, a folder inside it and a symlink into it are folder_inside_data', async () => {
    boot(standIn());
    expect((await errOf(() => rt.setSettings(OWNER, 'relative/dir'))).code).toBe(PUBLISH_API.folderInvalid.code);
    expect((await errOf(() => rt.setSettings(OWNER, path.join(out, 'nope')))).code).toBe(PUBLISH_API.folderInvalid.code);
    fs.writeFileSync(path.join(out, 'f.txt'), 'x');
    expect((await errOf(() => rt.setSettings(OWNER, path.join(out, 'f.txt')))).code).toBe(PUBLISH_API.folderInvalid.code);
    expect((await errOf(() => rt.setSettings(OWNER, cfg.dataDir))).code).toBe(PUBLISH_API.folderInsideData.code);
    expect((await errOf(() => rt.setSettings(OWNER, store.outDir))).code).toBe(PUBLISH_API.folderInsideData.code);
    fs.symlinkSync(store.outDir, path.join(out, 'link'));
    expect((await errOf(() => rt.setSettings(OWNER, path.join(out, 'link')))).code).toBe(PUBLISH_API.folderInsideData.code);
    expect(readConnectorSettings(cfg.dataDir).publish.folder).toBe(null);
    expect([isInside('/a/b', '/a/b'), isInside('/a/b', '/a/b/c'), isInside('/a/b', '/a/bc'), isInside('/a/b', '/a')]).toEqual([true, true, false, false]);
  });
});

describe('plan', () => {
  it('resolution: another kind of job, another project\'s export or an unknown id is 400 not_an_export; unfinished 409; a gone or resized file 404', async () => {
    boot(standIn());
    const other = store.createProject({ name: 'other' }).doc.id;
    const plan = (exportJobId: string) => rt.plan(OWNER, pid, { destination: 'youtube', exportJobId });
    expect((await errOf(plan('job_none'))).code).toBe(PUBLISH_API.notAnExport.code);
    expect((await errOf(plan(exportJob({ type: 'analysis' }).id))).code).toBe(PUBLISH_API.notAnExport.code);
    expect((await errOf(plan(exportJob({ projectId: other }).id))).code).toBe(PUBLISH_API.notAnExport.code);
    expect((await errOf(plan(exportJob({ status: 'running' }).id))).code).toBe(PUBLISH_API.exportNotFinished.code);
    const gone = exportJob(); fs.rmSync(gone.path);
    expect((await errOf(plan(gone.id))).status).toBe(404);
    const resized = exportJob(); fs.appendFileSync(resized.path, 'x');
    expect((await errOf(plan(resized.id))).code).toBe(PUBLISH_API.exportFileGone.code);
  });
  it('prefill: the project\'s name, private by default (said), made-for-kids asked as an issue, the thumbnail hint; a folder has no hint', async () => {
    boot(standIn());
    const e = exportJob();
    const p = await rt.plan(OWNER, pid, { destination: 'youtube', exportJobId: e.id });
    expect(p.meta).toMatchObject({ title: 'Sea walk', visibility: 'private', tags: [] });
    expect(p.issues.map((i) => i.code)).toEqual(['made_for_kids_missing']);
    expect(p.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['publish_outward', 'visibility_default_private']));
    expect(p.thumbnailHint).toContain("export_project {format: 'png', frame}");
    expect(p.state).toBe('ready');
    const f = await rt.plan(OWNER, pid, { destination: 'folder', exportJobId: e.id });
    expect([f.thumbnailHint, f.state, f.terms]).toEqual([null, 'needs_folder', []]);
  });
  it('C13: the description holds the export\'s credit lines in Hebrew (as stored) and in English (rebuilt from the stored lines), after the request\'s own text, once', async () => {
    boot(standIn());
    const lines: CreditLine[] = [{ assetId: 'a1', title: 'Song', text: '"Song" by Someone, CC BY 4.0', placement: 'description', group: 'music' }];
    const he = describeCredits(lines, [], 'he');
    const e = exportJob({ licence: { lines, nonCommercial: [], onScreenMissing: [], people: [], credits: { descriptionText: he, file: null } } });
    const pHe = await rt.plan(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: { description: 'My walk.' } });
    expect(pHe.meta.description).toBe(`My walk.\n\n${he}`);
    expect(he.startsWith('קרדיטים')).toBe(true);
    const pEn = await rt.plan(OWNER, pid, { destination: 'youtube', exportJobId: e.id, lang: 'en' });
    expect(pEn.meta.description).toBe(describeCredits(lines, [], 'en'));
    expect(pEn.meta.description).toBe('Credits\n\n"Song" by Someone, CC BY 4.0');
    const again = await rt.plan(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: { description: pHe.meta.description! } });
    expect(again.meta.description).toBe(pHe.meta.description);
  });
  it('the answer stays under PUBLISH_LIMITS.toolAnswerChars characters: a long description preview is cut and the plan says so with both numbers', async () => {
    boot(standIn());
    const e = exportJob();
    const long = 'מילה '.repeat(3900);
    const p = await rt.plan(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: { description: long } }) as Awaited<ReturnType<typeof rt.plan>> & { descriptionCut?: { chars: number; shown: number } };
    expect([...JSON.stringify(p)].length).toBeLessThan(PUBLISH_LIMITS.toolAnswerChars);
    expect(p.descriptionCut).toMatchObject({ chars: [...long].length });
    expect(p.descriptionCut!.shown).toBe([...(p.meta.description ?? '')].length);
    expect(p.descriptionCut!.shown).toBeGreaterThan(1000);
    // the description issue is counted on the FULL text, not on the cut preview
    expect(p.issues.find((i) => i.code === 'description_too_long')?.numbers.bytes).toBe(new TextEncoder().encode(long).length);
  });
});

describe('start and the job (YouTube through the labelled stand-in)', () => {
  it('no visibility named: 202 answer with publish_outward and visibility_default_private; the adapter got private, the files from the job rows and a session file under <data>/publish; succeeded with its result; no op committed', async () => {
    const yt = standIn();
    boot(yt);
    const e = exportJob(), t = png();
    const rev0 = store.getProject(pid).revision;
    const a = await rt.start(AGENT, pid, { destination: 'youtube', exportJobId: e.id, meta: META, thumbnail: { exportJobId: t.id } });
    expect(a.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['publish_outward', 'visibility_default_private']));
    await rt.idle();
    expect(yt.calls).toHaveLength(1);
    const ctx = yt.calls[0]!;
    expect(ctx.meta).toMatchObject({ title: META.title, visibility: 'private', madeForKids: false });
    expect([ctx.file.path, ctx.file.bytes, ctx.thumbnail?.path, ctx.sessionFile]).toEqual([e.path, e.bytes, t.path, sessionFileOf(cfg.dataDir, a.jobId)]);
    const job = store.getJob(a.jobId);
    expect([job.type, job.actor, job.status, progressOf(job).stage]).toEqual([PUBLISH_JOB_TYPE, AGENT.actor, 'succeeded', 'done']);
    expect((job.output as PublishResult)).toMatchObject({ destination: 'youtube', remoteId: 'vid_standin', visibility: 'private', thumbnail: 'set' });
    expect(job.input.meta.visibility).toBe('private');
    expect(store.getProject(pid).revision).toBe(rev0);
  });
  it('the job row and its answers never hold the stored client or token', async () => {
    keys.write('publish.youtube.client', JSON.stringify({ clientId: 'stand-in-id-123456', clientSecret: STAND_IN_SECRET }));
    keys.write('publish.youtube.token', 'stand-in-refresh-token-xyz');
    const yt = standIn({ fail: new Error(`boom ${STAND_IN_SECRET} stand-in-refresh-token-xyz`) });
    boot(yt);
    const a = await rt.start(AGENT, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await rt.idle();
    const row = JSON.stringify(store.getJob(a.jobId));
    expect(store.getJob(a.jobId).status).toBe('failed');
    expect(row).not.toContain(STAND_IN_SECRET);
    expect(row).not.toContain('stand-in-refresh-token-xyz');
    expect(JSON.stringify(a)).not.toContain(STAND_IN_SECRET);
  });
  it('an adapter failure is the PublishJobError row {code, message, hint}', async () => {
    boot(standIn({ fail: new PublishJobError('quota') }));
    const a = await rt.start(OWNER, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await rt.idle();
    expect(store.getJob(a.jobId).error).toMatchObject({ code: 'destination_quota', hint: expect.stringContaining('Pacific') });
  });
  it('P8 the same idempotencyKey twice: one job, one upload', async () => {
    const yt = standIn();
    boot(yt);
    const e = exportJob();
    const b = { destination: 'youtube' as const, exportJobId: e.id, meta: META, idempotencyKey: 'k-1' };
    const first = await rt.start(AGENT, pid, b);
    await rt.idle();
    const second = await rt.start(AGENT, pid, b);
    await rt.idle();
    expect(second).toEqual(first);
    expect(yt.calls).toHaveLength(1);
    expect(store.openJobs(PUBLISH_JOB_TYPE)).toHaveLength(0);
  });
  it('issues are 422 publish_invalid with their numbers and start nothing; a destination not ready is 409 destination_not_connected', async () => {
    const yt = standIn({ ready: false });
    boot(yt);
    const e = exportJob();
    const bad = await errOf(rt.start(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: { title: 'x'.repeat(101), visibility: 'public', publishAt: '2027-01-01T10:00:00Z' } }));
    expect(bad.code).toBe(PUBLISH_API.invalid.code);
    expect((bad.details.issues as { code: string }[]).map((i) => i.code).sort()).toEqual(['made_for_kids_missing', 'publish_at_needs_private', 'title_too_long']);
    expect((await errOf(rt.start(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: META }))).code).toBe(PUBLISH_API.notConnected.code);
    expect((await errOf(rt.start(OWNER, pid, { destination: 'folder', exportJobId: e.id, meta: META }))).code).toBe(PUBLISH_API.notConnected.code);
    expect(yt.calls).toHaveLength(0);
    expect(store.openJobs(PUBLISH_JOB_TYPE)).toHaveLength(0);
  });
  it('the export file gone between start and run: the job fails export_file_gone', async () => {
    const yt = standIn();
    boot(yt);
    const e = exportJob();
    // a queued row whose file went away before it ran (the run resolves the file again from the export's job row)
    const a = { jobId: store.createJob(pid, PUBLISH_JOB_TYPE, OWNER.actor, { destination: 'youtube', exportJobId: e.id, meta: { ...META, visibility: 'private' }, warnings: [] }).id };
    fs.rmSync(e.path);
    rt.recover();
    await rt.idle();
    expect([store.getJob(a.jobId).status, store.getJob(a.jobId).error?.code]).toEqual(['failed', 'export_file_gone']);
    expect(yt.calls).toHaveLength(0);
  });
});

describe('cancel', () => {
  it('another agent is refused not_your_job with a next step; the starter stops a running upload; an id YouTube already took is named in the row', async () => {
    const yt = standIn({ hold: true, remoteIdBeforeHold: 'vid_taken' });
    boot(yt);
    const a = await rt.start(AGENT, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await new Promise((r) => setTimeout(r, 20));
    const refused = await errOf(() => rt.cancel(OTHER, a.jobId));
    expect([refused.status, refused.code, !!refused.hint]).toEqual([403, 'not_your_job', true]);
    const r = rt.cancel(AGENT, a.jobId);
    expect(r).toMatchObject({ status: 'cancel-requested', outcome: 'stopping', remoteId: 'vid_taken' });
    await rt.idle();
    const job = store.getJob(a.jobId);
    expect([job.status, job.error?.code, job.error?.details?.remoteId]).toEqual(['canceled', 'canceled', 'vid_taken']);
    expect(rt.cancel(OWNER, a.jobId).outcome).toBe('already-finished');
  });
  it('the owner (acts as the owner) cancels any publish; a job of another type is 409', async () => {
    boot(standIn({ hold: true }));
    const a = await rt.start(AGENT, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await new Promise((r) => setTimeout(r, 20));
    expect(rt.cancel(OWNER, a.jobId).status).toBe('cancel-requested');
    await rt.idle();
    expect(store.getJob(a.jobId).status).toBe('canceled');
    expect((await errOf(() => rt.cancel(OWNER, exportJob().id))).status).toBe(409);
  });
});

describe('recovery and shutdown', () => {
  it('shutdown leaves a running upload\'s row running; recover hands the stored progress to the adapter (session file: bytes kept)', async () => {
    const yt1 = standIn({ hold: true });
    boot(yt1);
    const e = exportJob();
    const a = await rt.start(OWNER, pid, { destination: 'youtube', exportJobId: e.id, meta: META });
    await new Promise((r) => setTimeout(r, 20));
    await rt.stop();
    expect(store.getJob(a.jobId).status).toBe('running');
    fs.writeFileSync(sessionFileOf(cfg.dataDir, a.jobId), 'stand-in session', { mode: 0o600 });
    const yt2 = standIn();
    boot(yt2);
    expect(rt.recover()).toBe(1);
    await rt.idle();
    expect(yt2.calls[0]!.progress).toMatchObject({ bytes: e.bytes, remoteId: null });
    expect(store.getJob(a.jobId).status).toBe('succeeded');
  });
  it('the session file: kept on shutdown (a restart asks YouTube where it stands); removed by a user\'s cancel and by any finished row', async () => {
    const yt1 = standIn({ hold: true });
    boot(yt1);
    const a = await rt.start(OWNER, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await new Promise((r) => setTimeout(r, 20));
    const session = sessionFileOf(cfg.dataDir, a.jobId);
    fs.writeFileSync(session, 'stand-in session', { mode: 0o600 }); // what W2 writes while the upload runs
    await rt.stop();
    expect([store.getJob(a.jobId).status, fs.existsSync(session)]).toEqual(['running', true]);
    const yt2 = standIn({ hold: true });
    boot(yt2);
    rt.recover();
    await new Promise((r) => setTimeout(r, 20));
    expect(rt.cancel(OWNER, a.jobId).status).toBe('cancel-requested');
    await rt.idle();
    expect([store.getJob(a.jobId).status, fs.existsSync(session)]).toEqual(['canceled', false]);
    // a failed row too (it never resumes)
    boot({ ...standIn(), async upload(ctx) { fs.writeFileSync(ctx.sessionFile, 'stand-in session', { mode: 0o600 }); throw new PublishJobError('quota'); } });
    const b = await rt.start(OWNER, pid, { destination: 'youtube', exportJobId: exportJob().id, meta: META });
    await rt.idle();
    expect([store.getJob(b.jobId).status, fs.existsSync(sessionFileOf(cfg.dataDir, b.jobId))]).toEqual(['failed', false]);
  });
  it('without a session file and no remoteId the upload starts from 0; a cancel asked before the restart ends canceled', async () => {
    boot(standIn());
    const e = exportJob();
    const j = store.createJob(pid, PUBLISH_JOB_TYPE, 'user:local', { destination: 'youtube', exportJobId: e.id, meta: { ...META, visibility: 'private' }, warnings: [] });
    store.updateJob(j.id, { status: 'running', stage: JSON.stringify({ stage: 'uploading', bytes: 999, total: e.bytes, remoteId: null }) });
    const c = store.createJob(pid, PUBLISH_JOB_TYPE, 'user:local', { destination: 'youtube', exportJobId: e.id, meta: { ...META, visibility: 'private' }, warnings: [] });
    store.updateJob(c.id, { status: 'cancel-requested' });
    const yt = standIn();
    boot(yt);
    expect(rt.recover()).toBe(2);
    await rt.idle();
    expect(yt.calls.map((x) => [x.jobId, x.progress.bytes])).toEqual([[j.id, 0]]);
    expect(store.getJob(c.id).status).toBe('canceled');
  });
  it('a folder publish cut off restarts into a NEW folder and removes the half-written one (only its own files)', async () => {
    boot(standIn());
    rt.setSettings(OWNER, out);
    const e = exportJob();
    const half = `A walk by the sea 2026-12-01`;
    fs.mkdirSync(path.join(out, half));
    fs.writeFileSync(path.join(out, half, 'A walk by the sea.mp4'), 'half');
    const j = store.createJob(pid, PUBLISH_JOB_TYPE, 'user:local', { destination: 'folder', exportJobId: e.id, meta: { ...META, visibility: 'private' }, warnings: [], folder: out });
    store.updateJob(j.id, { status: 'running', stage: JSON.stringify({ stage: 'copying', bytes: 3, total: e.bytes, remoteId: null, folderName: half }) });
    rt.recover();
    await rt.idle();
    const job = store.getJob(j.id);
    expect(job.status).toBe('succeeded');
    expect(job.output.folderName).toBe(`${half} (2)`);
    expect(fs.readdirSync(out)).toEqual([`${half} (2)`]);
  });
});

describe('index.ts wiring', () => {
  it('startServer carries one publish runtime for REST and MCP with W2\'s adapter wired (YouTube needs_client on a fresh data folder); an open folder job continues after a restart', async () => {
    const { startServer } = await import('../index.ts');
    const data = path.join(dir, 'served');
    const s1 = await startServer({ port: 0, dataDir: data, backupDir: null });
    let jobId = '';
    try {
      expect(s1.publish.destinations(OWNER).map((d) => [d.destination, d.state])).toEqual([['youtube', 'needs_client'], ['folder', 'needs_folder']]);
      const r = await fetch(`${s1.url}/api/v1/publish/destinations`, { headers: { authorization: `Bearer ${s1.auth.tokens.agent}` } });
      expect(((await r.json()) as { state: string }[]).map((d) => d.state)).toEqual(['needs_client', 'needs_folder']);
      s1.publish.setSettings(OWNER, out);
      const p = s1.store.createProject({ name: 'Restart' }).doc.id;
      const j = s1.store.createJob(p, 'export', 'user:local', {});
      fs.writeFileSync(path.join(s1.store.outDir, `${j.id}.mp4`), Buffer.alloc(100, 1));
      s1.store.updateJob(j.id, { status: 'succeeded', output: { file: `${j.id}.mp4`, bytes: 100, mimeType: 'video/mp4', options: { format: 'mp4-h264-aac' } } });
      // a row left running by a crash (no runner holds it)
      jobId = s1.store.createJob(p, PUBLISH_JOB_TYPE, 'user:local', { destination: 'folder', exportJobId: j.id, meta: { title: 'After restart', visibility: 'private' }, warnings: [], folder: out }).id;
      s1.store.updateJob(jobId, { status: 'running' });
    } finally { await s1.close(); }
    const s2 = await startServer({ port: 0, dataDir: data, backupDir: null });
    try {
      for (let i = 0; i < 200 && s2.store.getJob(jobId).status !== 'succeeded'; i++) await new Promise((r) => setTimeout(r, 10));
      expect(s2.store.getJob(jobId).status).toBe('succeeded');
    } finally { await s2.close(); }
  }, 60_000);
});
