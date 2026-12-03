/**
 * «שמירת הסרט כתבנית» on the server (wave 8 owntemplate; ownTemplates.ts, templates.ts) through the real app, without opening a port:
 * preview (read-only), save (captured again; 409 stale_revision, C6), the store file (atomic, 0600, no timestamps, already_saved,
 * too_many_templates), refusals (too_many_operations, privacy_scan_failed with the path only), the gallery per reader (C2h: words
 * only for a reader acting as the owner), plan / apply by an agent in edit mode without the words, an entry failing the re-scan,
 * DELETE (films keep working, undo works, regenerate answers the C10 404), and open mode (ADR-0036: an editing agent may save).
 *
 * Since integration every row runs on the REAL core (capture, scan, schematic, the planner's own branch). ONE labelled stand-in
 * remains, for a fault the real capture cannot produce (its whitelist never writes a field the scan refuses): while `fault.scan` is
 * set, scanOwnTemplate reports a finding at `name.he`, so the save route's privacy_scan_failed answer can be checked. It is off in
 * every other row. Synthetic films made here and deleted; nothing is rendered or looked at.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import type { Asset, TemplateDef } from '@pulseframe/core';

const fault = vi.hoisted(() => ({ scan: false }));
vi.mock('@pulseframe/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@pulseframe/core')>();
  /** LABELLED STAND-IN (test only): the real scan, plus a finding at name.he while fault.scan is set (a fault the real capture cannot make). */
  const scanOwnTemplate: typeof core.scanOwnTemplate = (def, o, doc) => {
    const real = core.scanOwnTemplate(def, o, doc);
    return fault.scan ? { ...real, ok: false, findings: [{ path: 'name.he', rule: 'not_allowed' as const }, ...real.findings] } : real;
  };
  return { ...core, scanOwnTemplate };
});

const { MAX_TEMPLATE_OPS, OWN_TEMPLATE_REFUSALS, OWN_TEMPLATE_STORE, ownSummaryForReader } = await import('@pulseframe/core');
const { Auth } = await import('./auth.ts');
const { Capabilities } = await import('./capabilities.ts');
const { loadConfig } = await import('./config.ts');
const { Derivatives } = await import('./derive.ts');
const { Exporter } = await import('./export.ts');
const { Governance } = await import('./governance.ts');
const { catalog, createApp } = await import('./http.ts');
const { createMcp } = await import('./mcp.ts');
const { Presence } = await import('./presence.ts');
const { Speech } = await import('./speech.ts');
const { Store } = await import('./store.ts');
const { templateCatalog, templateOfRun, ownLookupFor } = await import('./templates.ts');
const { ownTemplatesPath, readOwnEntries } = await import('./ownTemplates.ts');
const { prepareMusicFit } = await import('./musicfit/plan.ts');
type Principal = import('./governance.ts').Principal;

const R = { num: 30, den: 1 };
const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const hash = (n: number) => `sha256:${n.toString(16).padStart(64, '0')}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-17T00:00:00.000Z', importedBy: 'test' };
let nh = 1;
const video = (name: string): Omit<Asset, 'id'> => ({ kind: 'video', name, contentHash: hash(nh++), byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(60, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: null }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });

let dir: string, store: InstanceType<typeof Store>, auth: InstanceType<typeof Auth>, gov: InstanceType<typeof Governance>, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>;
let speech: InstanceType<typeof Speech>, capabilities: InstanceType<typeof Capabilities>, derivatives: InstanceType<typeof Derivatives>;
let port = 0, ownerCookie = '', otherProjectGrant = '', proposeGrant = '';
const base = () => `http://127.0.0.1:${port}`;
type Who = () => Record<string, string>;
const owner: Who = () => ({ host: `127.0.0.1:${port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const bearer = (token: () => string): Who => () => ({ host: `127.0.0.1:${port}`, authorization: `Bearer ${token()}`, 'content-type': 'application/json' });
const agent = bearer(() => auth.tokens.agent), observer = bearer(() => auth.tokens.observer), otherGrant = bearer(() => otherProjectGrant), proposer = bearer(() => proposeGrant);
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}/api/v1${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
/** One MCP tool call through the app (JSON-RPC over the streamable HTTP route), as the given bearer credential. */
const mcpTool = async (token: string, name: string, args: Record<string, unknown>) => {
  const r = await app.fetch(new Request(`${base()}/mcp`, { method: 'POST', headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }));
  const text = await r.text();
  const msg = JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
  if (msg.error) throw new Error(`MCP protocol error: ${JSON.stringify(msg.error)}`);
  let parsed: any; try { parsed = JSON.parse(msg.result.content[0].text); } catch { parsed = { error: { code: 'mcp_text', message: msg.result.content[0].text } }; }
  return { isError: msg.result.isError === true, body: parsed, text: msg.result.content[0].text as string };
};
const WORDS = 'Party at the lake';
/** A film: three picture clips of 1, 2 and 1.5 s (times `scale`) on the main picture track and one title holding WORDS. */
function film(name: string, scale = 1) {
  const pid = store.createProject({ name, width: 640, height: 360, frameRate: R }).doc.id;
  const r = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: ['a.mp4', 'b.mp4', 'c.mp4'].map((n) => ({ op: 'import_asset', args: { asset: video(n) } })) });
  const ids = r.results.map((x) => x.output!.assetId as string);
  const lens = [T.rt(scale, 1), T.rt(2 * scale, 1), T.rt(3 * scale, 2)];
  let at = T.ZERO;
  const ops: unknown[] = [];
  ids.forEach((assetId, i) => { ops.push({ op: 'add_clip', args: { assetId, start: at, duration: lens[i], withLinkedAudio: false } }); at = T.add(at, lens[i]!); });
  ops.push({ op: 'add_text', args: { text: WORDS, start: T.ZERO, duration: T.rt(1, 1) } });
  store.commit({ projectId: pid, actor: 'user:local', ops: ops as never });
  return { pid, media: ids };
}
const rev = (pid: string) => store.getProject(pid).revision;
const body = (pid: string, extra: Record<string, unknown> = {}) => ({ lang: 'en', keepWords: false, name: 'My rhythm', genre: 'montage', expectedRevision: rev(pid), ...extra });

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-owntpl-'));
  const cfg = { ...loadConfig({}), dataDir: dir, port: 0, speechPython: null, voicePython: null, backupDir: null, libraryDir: null, speechModelsDir: path.join(dir, 'speech-models') };
  port = cfg.port;
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  speech = new Speech(store, cfg);
  mcp = createMcp(store, auth, exporter, capabilities, new Presence(), gov, speech);
  derivatives = new Derivatives(store);
  app = createApp(cfg, store, auth, exporter, capabilities, derivatives, new Presence(), mcp, gov, undefined, speech);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  const elsewhere = store.createProject({ name: 'elsewhere', width: 640, height: 360, frameRate: R }).doc.id;
  otherProjectGrant = gov.createGrant({ name: 'other project', mode: 'edit', projectIds: [elsewhere] }, OWNER).token;
  proposeGrant = gov.createGrant({ name: 'proposer', mode: 'propose' }, OWNER).token;
});
afterAll(async () => {
  await derivatives.stop();
  await mcp.close();
  await speech.stop();
  await capabilities.stop();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const resetStore = () => fs.rmSync(ownTemplatesPath(dir), { force: true });

describe('preview and save', () => {
  it('preview answers revision, summary (own + schematic), report (every clip once), scan and nameWarnings; nothing is written', async () => {
    resetStore();
    const f = film('Lake day');
    const r = await rest(owner, 'POST', `/projects/${f.pid}/own-templates/preview`, { lang: 'en', expectedRevision: rev(f.pid), name: 'Lake day rhythm' });
    expect(r.status).toBe(200);
    expect(r.body.revision).toBe(rev(f.pid));
    expect(r.body.summary.id).toMatch(/^tpl\.own-[0-9a-f]{12}$/);
    expect(r.body.summary.own).toMatchObject({ madeFrom: 'own-film', axis: 'frames', keptWords: false });
    expect(r.body.summary.own.schematic.slots.map((s: { len: number }) => s.len)).toEqual([30, 60, 45]);
    const ids = store.getProject(f.pid).doc.sequences[store.getProject(f.pid).doc.mainSequenceId]!.tracks.flatMap((t) => t.clips.map((c) => c.id));
    expect(r.body.report.clips.map((c: { clipId: string }) => c.clipId).sort()).toEqual([...ids].sort());
    expect(r.body.scan).toEqual({ ok: true, findings: [] });
    // the real deny check: words of the film in the typed name are warnings (lower-cased), never a refusal
    expect(r.body.nameWarnings).toContain('lake day');
    expect(fs.existsSync(ownTemplatesPath(dir))).toBe(false);
  });
  it('a bad body is 400 after the owner check; an unknown project is 404', async () => {
    const bad = await rest(owner, 'POST', '/projects/prj_none/own-templates/preview', { lang: 'xx' });
    expect(bad.status).toBe(400);
    const none = await rest(owner, 'POST', '/projects/prj_none/own-templates/preview', { lang: 'en', expectedRevision: 0 });
    expect(none.status).toBe(404);
    const empty = store.createProject({ name: 'empty', width: 640, height: 360, frameRate: R }).doc.id;
    const nothing = await rest(owner, 'POST', `/projects/${empty}/own-templates`, body(empty));
    expect(nothing.status).toBe(409);
    expect(nothing.body.error.code).toBe('nothing_to_save');
  });
  it('save behind ONLY by background commits: saved when the capture at expectedRevision equals the capture now (an unrelated import); still 409 stale_revision when a background commit changed what would be saved', async () => {
    resetStore();
    const f = film('behind-bg');
    const seen = rev(f.pid);
    store.commit({ projectId: f.pid, actor: 'user:local', allowInternal: true, kind: 'background', ops: [{ op: 'import_asset', args: { asset: video('arrived-later.mp4') } }] });
    const ok = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { expectedRevision: seen }));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.revision).toBe(seen + 1);
    const g = film('behind-bg-changed');
    const seenG = rev(g.pid);
    // a background commit that changes what the capture holds (here a title; in use: a beats analysis of the music clip)
    store.commit({ projectId: g.pid, actor: 'user:local', allowInternal: true, kind: 'background', ops: [{ op: 'add_text', args: { text: 'later', start: T.rt(1, 1), duration: T.rt(1, 1) } }] });
    const r = await rest(owner, 'POST', `/projects/${g.pid}/own-templates`, body(g.pid, { expectedRevision: seenG, name: 'Other rhythm' }));
    expect([r.status, r.body.error?.code]).toEqual([409, 'stale_revision']);
  });
  it('save captures again and answers 409 stale_revision when the project moved since expectedRevision (C6); the lists are made anew', async () => {
    resetStore();
    const f = film('stale');
    const before = rev(f.pid);
    store.commit({ projectId: f.pid, actor: 'user:local', ops: [{ op: 'add_text', args: { text: 'later', start: T.rt(1, 1), duration: T.rt(1, 1) } }] });
    const r = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { expectedRevision: before }));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('stale_revision');
    expect(r.body.error.message).toBe(OWN_TEMPLATE_REFUSALS.staleRevision.message(before, rev(f.pid)));
    expect(r.body.error.details.preview.revision).toBe(rev(f.pid));
    expect(r.body.error.details.preview.summary.texts).toHaveLength(2);
    expect(fs.existsSync(ownTemplatesPath(dir))).toBe(false);
  });
  it('save writes own-templates.json atomically (0600, no tmp left), no timestamps; the same content twice is 409 already_saved naming the card; the 51st is 409 too_many_templates', async () => {
    resetStore();
    const f = film('first');
    const r = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    expect(r.status).toBe(200);
    expect(r.body.templateId).toBe(r.body.summary.id);
    expect(r.body.revision).toBe(rev(f.pid));
    const file = ownTemplatesPath(dir);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(dir).filter((x) => x.includes('own-templates') && x !== 'own-templates.json')).toEqual([]);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const stored = JSON.parse(text);
    expect(stored.version).toBe(1);
    expect(stored.templates.map((t: { def: TemplateDef }) => t.def.id)).toEqual([r.body.templateId]);
    // the same film again (another name: the id is the content without the name)
    const again = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { name: 'Another name' }));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('already_saved');
    expect(again.body.error.message).toBe(OWN_TEMPLATE_REFUSALS.alreadySaved.message('My rhythm'));
    expect(again.body.error.details.templateId).toBe(r.body.templateId);
    // fill the file to the limit with copies of other ids, then one more save
    const def = stored.templates[0].def as TemplateDef;
    const filled = Array.from({ length: OWN_TEMPLATE_STORE.templates }, (_, i) => ({ def: { ...def, id: `tpl.own-${i.toString(16).padStart(12, '0')}` } }));
    fs.writeFileSync(file, JSON.stringify({ version: 1, templates: filled }));
    const other = film('second');
    store.commit({ projectId: other.pid, actor: 'user:local', ops: [{ op: 'add_text', args: { text: 'x', start: T.rt(2, 1), duration: T.rt(1, 1) } }] });
    const full = await rest(owner, 'POST', `/projects/${other.pid}/own-templates`, body(other.pid));
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('too_many_templates');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).templates).toHaveLength(OWN_TEMPLATE_STORE.templates);
  });
  it('save refuses too_many_operations with the numbers (C8): a real film of 120 shots with 16 effects each', async () => {
    resetStore();
    const pid = store.createProject({ name: 'many effects', width: 640, height: 360, frameRate: R }).doc.id;
    const assetId = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: video('many.mp4') } }] }).results[0]!.output!.assetId as string;
    const added = store.commit({ projectId: pid, actor: 'user:local', ops: Array.from({ length: 120 }, (_, i) => ({ op: 'add_clip', args: { assetId, start: T.frameTime(i * 12, R), duration: T.frameTime(12, R), withLinkedAudio: false } })) as never });
    const clipIds = added.results.map((x) => x.output!.clipId as string);
    store.commit({ projectId: pid, actor: 'user:local', ops: clipIds.flatMap((clipId) => Array.from({ length: 16 }, () => ({ op: 'add_effect', args: { clipId, type: 'color.sepia' } }))) as never });
    const r = await rest(owner, 'POST', `/projects/${pid}/own-templates`, body(pid));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('too_many_operations');
    // core ownTemplateOpCount: 1 picture track + 120 × (1 clip + 16 effects) + 2 music steps
    expect(r.body.error.message).toBe(OWN_TEMPLATE_REFUSALS.tooManyOperations.message(1 + 120 * 17 + 2, MAX_TEMPLATE_OPS));
    expect(fs.existsSync(ownTemplatesPath(dir))).toBe(false);
  }, 60_000);
  it('save refuses privacy_scan_failed with the path only (the labelled scan fault; nothing written)', async () => {
    resetStore();
    const f = film('scan');
    fault.scan = true;
    try {
      const s = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { name: 'secret-name.mp4' }));
      expect(s.status).toBe(500);
      expect(s.body.error.code).toBe('privacy_scan_failed');
      expect(s.body.error.details.paths).toContain('name.he');
      expect(JSON.stringify(s.body)).not.toContain('secret-name.mp4');
    } finally { fault.scan = false; }
    expect(fs.existsSync(ownTemplatesPath(dir))).toBe(false);
  });
});

describe('the gallery per reader (C2h) and planning by agents', () => {
  let templateId = '', f: ReturnType<typeof film>;
  beforeAll(async () => {
    resetStore();
    f = film('words');
    const r = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { keepWords: true, name: 'Lake rhythm' }));
    expect(r.status).toBe(200);
    templateId = r.body.templateId;
  });
  it('GET /api/v1/templates lists own templates after the built-ins and before the gated ones; agent, observer and a grant of another project read the role words, the owner the words; the name stays', async () => {
    const mine = await rest(owner, 'GET', '/templates');
    const ids = mine.body.templates.map((t: { id: string }) => t.id);
    const at = ids.indexOf(templateId);
    expect(at).toBeGreaterThan(0);
    expect(mine.body.templates.slice(at + 1).every((t: { needs: { model: unknown } }) => t.needs.model !== null)).toBe(true);
    expect(mine.body.templates.slice(0, at).every((t: { id: string }) => !t.id.startsWith('tpl.own-'))).toBe(true);
    expect(mine.body.templates[at].texts[0].default).toEqual({ he: WORDS, en: WORDS });
    for (const who of [agent, observer, otherGrant]) {
      const r = await rest(who, 'GET', '/templates');
      expect(r.status).toBe(200);
      const t = r.body.templates.find((x: { id: string }) => x.id === templateId);
      expect(t.name).toEqual({ he: 'Lake rhythm', en: 'Lake rhythm' });
      expect(t.texts[0].default).toEqual({ he: 'כותרת 1', en: 'Title 1' });
      expect(JSON.stringify(r.body)).not.toContain(WORDS);
    }
  });
  it('templateCatalog with a reader lists them the same way; without a reader it lists none', () => {
    const agentP = auth.authenticate(new Request(`${base()}/x`, { headers: agent() }));
    expect(JSON.stringify(templateCatalog({ dataDir: dir, principal: OWNER }))).toContain(WORDS);
    const forAgent = templateCatalog({ dataDir: dir, principal: agentP as Principal });
    expect(forAgent.some((t) => t.id === templateId)).toBe(true);
    expect(JSON.stringify(forAgent)).not.toContain(WORDS);
    expect(templateCatalog().some((t) => t.id.startsWith('tpl.own-'))).toBe(false);
  });
  it('catalog().templates holds them for its reader: GET /api/v1/catalog, MCP list_catalog and the pulseframe://catalog resource (integration: catalog() took no reader, so they were missing)', async () => {
    expect(catalog().templates.some((t) => t.id === templateId)).toBe(false);
    const mine = await rest(owner, 'GET', '/catalog');
    const t = mine.body.templates.find((x: { id: string }) => x.id === templateId);
    expect(t.texts[0].default).toEqual({ he: WORDS, en: WORDS });
    for (const who of [agent, observer, otherGrant]) {
      const r = await rest(who, 'GET', '/catalog');
      expect(r.body.templates.some((x: { id: string }) => x.id === templateId)).toBe(true);
      expect(JSON.stringify(r.body.templates)).not.toContain(WORDS);
    }
    const listed = await mcpTool(auth.tokens.agent, 'list_catalog', {});
    expect(listed.isError).toBe(false);
    expect(listed.body.templates.some((x: { id: string }) => x.id === templateId)).toBe(true);
    expect(listed.text).not.toContain(WORDS);
    const res = await app.fetch(new Request(`${base()}/mcp`, { method: 'POST', headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${auth.tokens.agent}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'pulseframe://catalog' } }) }));
    const raw = await res.text();
    const msg = JSON.parse((res.headers.get('content-type') ?? '').includes('text/event-stream') ? raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : raw);
    const resource = JSON.parse(msg.result.contents[0].text);
    expect(resource.templates.some((x: { id: string }) => x.id === templateId)).toBe(true);
    expect(msg.result.contents[0].text).not.toContain(WORDS);
  });
  it('an agent plans and applies it through MCP (plan_template, apply_template) without the words', async () => {
    const target = film('mcp target');
    const plan = await mcpTool(auth.tokens.agent, 'plan_template', { projectId: target.pid, templateId, params: { media: target.media, lang: 'en' } });
    expect(plan.isError).toBe(false);
    expect(plan.body.templateId).toBe(templateId);
    const before = rev(target.pid);
    const applied = await mcpTool(auth.tokens.agent, 'apply_template', { projectId: target.pid, templateId, params: { media: target.media, lang: 'en' }, expectedRevision: before });
    expect(applied.isError).toBe(false);
    expect(rev(target.pid)).toBe(before + 1);
    // the target film holds WORDS itself (film() adds that title): only what the template made is compared
    const doc = store.getProject(target.pid).doc;
    const made = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c) => applied.body.createdIds.includes(c.id));
    expect(made.some((c) => c.type === 'text' && c.text === 'Title 1')).toBe(true);
    expect(JSON.stringify(made)).not.toContain(WORDS);
    expect(plan.text + applied.text).not.toContain(WORDS);
  });
  it('an agent in edit mode plans and applies it without ever receiving the kept words; the owner\'s plan holds them; propose mode is 403', async () => {
    const target = film('target');
    const params = { media: target.media, lang: 'en' };
    // the owner's own apply makes the title with the kept words (the plan view carries no op arguments, so apply is compared)
    const mineTarget = film('owner target');
    const mine = await rest(owner, 'POST', `/projects/${mineTarget.pid}/templates/${templateId}/apply`, { params: { media: mineTarget.media, lang: 'en' } });
    expect(mine.status).toBe(200);
    const mineDoc = store.getProject(mineTarget.pid).doc;
    expect(mineDoc.sequences[mineDoc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c) => mine.body.createdIds.includes(c.id) && c.type === 'text').map((c) => (c.type === 'text' ? c.text : ''))).toEqual([WORDS]);
    const agentPlan = await rest(agent, 'POST', `/projects/${target.pid}/templates/${templateId}/plan`, { params });
    expect(agentPlan.status).toBe(200);
    expect(agentPlan.body.templateId).toBe(templateId);
    expect(JSON.stringify(agentPlan.body)).not.toContain(WORDS);
    const before = rev(target.pid);
    const applied = await rest(agent, 'POST', `/projects/${target.pid}/templates/${templateId}/apply`, { params });
    expect(applied.status).toBe(200);
    expect(rev(target.pid)).toBe(before + 1);
    const doc = store.getProject(target.pid).doc;
    const made = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c) => applied.body.createdIds.includes(c.id));
    expect(made.some((c: { type: string; text?: string }) => c.type === 'text' && c.text === 'Title 1')).toBe(true);
    expect(JSON.stringify(made)).not.toContain(WORDS);
    const proposed = await rest(proposer, 'POST', `/projects/${target.pid}/templates/${templateId}/apply`, { params });
    expect(proposed.status).toBe(403);
    expect(proposed.body.error.code).toBe('insufficient_scope');
  });
  it('core ownSummaryForReader: the owner\'s session reads the words; any other reader the role words; a template without kept words is unchanged', async () => {
    const t = (await rest(owner, 'GET', '/templates')).body.templates.find((x: { id: string }) => x.id === templateId);
    expect(ownSummaryForReader(t, { ownerSession: true })).toBe(t);
    const stripped = ownSummaryForReader(t, { ownerSession: false });
    expect(stripped.name).toEqual(t.name);
    expect(stripped.texts.map((x) => x.default)).toEqual(t.texts.map((x: { role: unknown }) => x.role));
    const plain = { ...t, own: { ...t.own, keptWords: false } };
    expect(ownSummaryForReader(plain, { ownerSession: false })).toBe(plain);
  });
});

describe('an entry that fails the re-scan on read', () => {
  it('is listed unavailable (privacy_scan_failed, the path only) and never planned', async () => {
    resetStore();
    const f = film('rescan');
    const saved = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    expect(saved.status).toBe(200);
    const file = ownTemplatesPath(dir);
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    stored.templates[0].def.hint.en = 'secret-name.mp4'; // changed outside the editor
    fs.writeFileSync(file, JSON.stringify(stored));
    expect(readOwnEntries(dir)[0]).toMatchObject({ ok: false, reason: 'privacy_scan_failed', paths: ['hint.en'] });
    const listed = (await rest(owner, 'GET', '/templates')).body.templates.find((x: { id: string }) => x.id === saved.body.templateId);
    expect(listed.available).toBe(false);
    expect(listed.unavailableReason).toContain('hint.en');
    const plan = await rest(owner, 'POST', `/projects/${f.pid}/templates/${saved.body.templateId}/plan`, { params: { media: f.media } });
    expect(plan.status).toBe(500);
    expect(plan.body.error.code).toBe('privacy_scan_failed');
    expect(JSON.stringify(plan.body)).not.toContain('secret-name.mp4');
    // a file that is not an own-templates file is never overwritten
    fs.writeFileSync(file, '{not json');
    const r = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    expect(r.status).toBe(500);
    expect(r.body.error.code).toBe('own_templates_unreadable');
    expect(fs.readFileSync(file, 'utf8')).toBe('{not json');
  });
});

describe('DELETE (C10)', () => {
  it('removes it; the film made from it does not change; undo of its apply still works; regenerate and templateOfRun answer the C10 404', async () => {
    resetStore();
    const f = film('to delete');
    const saved = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    const target = film('made from it');
    const applied = await rest(owner, 'POST', `/projects/${target.pid}/templates/${saved.body.templateId}/apply`, { params: { media: target.media, lang: 'en' } });
    expect(applied.status).toBe(200);
    const docAfterApply = JSON.stringify(store.getProject(target.pid).doc);
    const del = await rest(owner, 'DELETE', `/own-templates/${saved.body.templateId}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ templateId: saved.body.templateId, deleted: true });
    expect(JSON.parse(fs.readFileSync(ownTemplatesPath(dir), 'utf8')).templates).toEqual([]);
    expect((await rest(owner, 'DELETE', `/own-templates/${saved.body.templateId}`)).status).toBe(404);
    expect(JSON.stringify(store.getProject(target.pid).doc)).toBe(docAfterApply);
    const message = OWN_TEMPLATE_REFUSALS.notOnThisComputer.message(saved.body.templateId);
    const regen = await rest(owner, 'POST', `/projects/${target.pid}/template-runs/${applied.body.runId}/regenerate`, { params: { seed: 2 } });
    expect(regen.status).toBe(404);
    expect(regen.body.error.message).toBe(message);
    const run = store.getProject(target.pid).doc.recipeRuns[applied.body.runId]!;
    expect(() => templateOfRun(run, ownLookupFor(store, OWNER))).toThrow(message);
    expect(() => templateOfRun(run)).toThrow(message);
    const before = rev(target.pid);
    const undo = await rest(owner, 'POST', `/projects/${target.pid}/undo`, {});
    expect(undo.status).toBe(200);
    expect(rev(target.pid)).toBe(before + 1);
    expect(store.getProject(target.pid).doc.recipeRuns[applied.body.runId]).toBeUndefined();
  });
  it('regenerate of an own run that is still saved works (templateOfRun finds it with the lookup)', async () => {
    resetStore();
    const f = film('kept');
    const saved = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    const target = film('regen');
    const applied = await rest(owner, 'POST', `/projects/${target.pid}/templates/${saved.body.templateId}/apply`, { params: { media: target.media, lang: 'en' } });
    const regen = await rest(owner, 'POST', `/projects/${target.pid}/template-runs/${applied.body.runId}/regenerate`, { params: { seed: 2 } });
    expect(regen.status).toBe(200);
    expect(regen.body.runId).toBe(applied.body.runId);
  });
});

describe('music fit on a run made from an own template', () => {
  it('plans with the own template looked up on this computer (integration: templateOfRun(run) had no lookup and answered the C10 404)', async () => {
    resetStore();
    const f = film('fit source', 4);
    const saved = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid));
    expect(saved.status).toBe(200);
    const target = film('fit target');
    const applied = await rest(owner, 'POST', `/projects/${target.pid}/templates/${saved.body.templateId}/apply`, { params: { media: target.media, lang: 'en' } });
    expect(applied.status).toBe(200);
    const p = store.getProject(target.pid);
    const prepared = await prepareMusicFit(store, target.pid, p.doc, p.revision, { target: { runId: applied.body.runId }, music: { builtin: { styleId: 'music.cinematic', seed: 2 } }, tailor: true });
    expect(prepared.plan.target).toEqual({ kind: 'template', clipId: null, runId: applied.body.runId });
    // deleted: the same run answers the C10 404 (never "does not exist")
    await rest(owner, 'DELETE', `/own-templates/${saved.body.templateId}`);
    let err: unknown;
    try { await prepareMusicFit(store, target.pid, p.doc, p.revision, { target: { runId: applied.body.runId }, music: { builtin: { styleId: 'music.cinematic', seed: 2 } }, tailor: true }); } catch (e) { err = e; }
    expect((err as { message: string }).message).toBe(OWN_TEMPLATE_REFUSALS.notOnThisComputer.message(saved.body.templateId));
  });
});

describe('music fit for a reader that does not act as the owner', () => {
  it('an agent\'s music fit of a run it made from a template with kept words never brings the words in (the definition is read as the requester may read it)', async () => {
    resetStore();
    const f = film('fit words', 4);
    const saved = await rest(owner, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { keepWords: true }));
    expect(saved.status).toBe(200);
    const pid = store.createProject({ name: 'agent target', width: 640, height: 360, frameRate: R }).doc.id;
    const media = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: ['x.mp4', 'y.mp4', 'z.mp4'].map((n) => ({ op: 'import_asset', args: { asset: video(n) } })) }).results.map((x) => x.output!.assetId as string);
    const applied = await rest(agent, 'POST', `/projects/${pid}/templates/${saved.body.templateId}/apply`, { params: { media, lang: 'en' } });
    expect(applied.status).toBe(200);
    const p = store.getProject(pid);
    expect(JSON.stringify(p.doc)).not.toContain(WORDS);
    const req = { target: { runId: applied.body.runId }, music: { builtin: { styleId: 'music.cinematic', seed: 2 } }, tailor: true } as const;
    // the regeneration the fit would commit (its op and the document after it)
    const forAgent = await (await prepareMusicFit(store, pid, p.doc, p.revision, req, undefined, { ownerSession: false })).edit(p.doc, '');
    expect(JSON.stringify(forAgent.ops)).not.toContain(WORDS);
    expect(JSON.stringify(forAgent.after)).not.toContain(WORDS);
    // the owner's own music fit reads the saved words (the owner's file, the owner's session)
    const forOwner = await (await prepareMusicFit(store, pid, p.doc, p.revision, req, undefined, { ownerSession: true })).edit(p.doc, '');
    expect(JSON.stringify(forOwner.ops)).toContain(WORDS);
  });
});

describe('who may save (autonomy, ADR-0036)', () => {
  it('guarded: agent, observer and propose credentials get 403 owner_required on every route', async () => {
    const f = film('guarded');
    for (const who of [agent, observer, proposer]) {
      expect((await rest(who, 'POST', `/projects/${f.pid}/own-templates/preview`, body(f.pid))).body.error.code).toBe('owner_required');
      expect((await rest(who, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid))).body.error.code).toBe('owner_required');
      expect((await rest(who, 'DELETE', '/own-templates/tpl.own-0123456789ab')).body.error.code).toBe('owner_required');
    }
  });
  it('open: an editing agent saves and reads the words (OPEN_GATES A17); the observer and propose credentials stay refused', async () => {
    resetStore();
    const was = auth.serverMode;
    auth.serverMode = () => 'open';
    try {
      const f = film('open');
      const r = await rest(agent, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid, { keepWords: true }));
      expect(r.status).toBe(200);
      const listed = (await rest(agent, 'GET', '/templates')).body.templates.find((x: { id: string }) => x.id === r.body.templateId);
      expect(listed.texts[0].default).toEqual({ he: WORDS, en: WORDS });
      expect(JSON.stringify((await rest(observer, 'GET', '/templates')).body)).not.toContain(WORDS);
      for (const who of [observer, proposer]) expect((await rest(who, 'POST', `/projects/${f.pid}/own-templates`, body(f.pid))).status).toBe(403);
    } finally { auth.serverMode = was; }
  });
});
