/**
 * «שמירת הסרט כתבנית» on the server (wave 8 owntemplate; core ownTemplateContract.ts). The store, the three routes and the gallery
 * per reader. The first line of every handler is `ownTemplateOwner(need(c, 'observe'))`: in guarded mode the owner's own session
 * only (403 owner_required before the id or the body is read); in open mode (autonomy.ts, ADR-0036) an editing agent too (OPEN_GATES
 * A17). Read-only credentials (the observer token, observe and propose grants) are never stamped open and stay refused.
 *
 * The store: `<dataDir>/own-templates.json` = OwnTemplatesFileSchema ({version: 1, templates: [{def}]}, insertion order, no
 * timestamps), written atomically (tmp + rename, mode 0600, chmod ignored on Windows) as instruments/heard.ts does; read with an
 * mtime cache; each entry parsed with TemplateDefSchema (+ templateDefProblems) and re-scanned (scanOwnTemplate) on read: an entry
 * that fails is listed unavailable (privacy_scan_failed, or unreadable) and never planned. Limits OWN_TEMPLATE_STORE. It IS backed up
 * (backup.ts step 3b, C1); never in a project archive. Saving and deleting change no project: no op, exactly like marking a kit heard.
 *
 * Words (C2h): a template saved with «להשאיר את הטקסט» holds the film's own title words. Every reader that does not act as the owner
 * (actsAsOwner: the owner's own session, or an agent the open server stamped) gets each title's words replaced by its role words, in
 * the gallery (core ownSummaryForReader) AND in the definition the planner reads (ownDefForReader), so plan steps and created titles
 * never carry them either. The name stays (names only).
 */
import fs from 'node:fs';
import { replaceFileSync } from './fsMove.ts';
import path from 'node:path';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  canonical, captureOwnTemplate, isOwnTemplateId, OWN_TEMPLATE_ID, OWN_TEMPLATE_STORE, OwnTemplatePreviewBodySchema, OwnTemplateRefusal,
  ownTemplateRefusal, OwnTemplatesFileSchema, OwnTemplateSaveBodySchema, ownSchematic, ownSummaryForReader, scanOwnTemplate, summarizeTemplate,
  TemplateDefSchema, templateDefProblems, TEMPLATE_METHOD,
  type OwnTemplateDeleteAnswer, type OwnTemplatePreviewAnswer, type OwnTemplateReport, type OwnTemplateSaveAnswer, type OwnTemplateSummary,
  type ProjectDocument, type TemplateDef,
} from '@pulseframe/core';
import type { Scope } from './auth.ts';
import type { Config } from './config.ts';
import type { Governance, Principal } from './governance.ts';
import { ApiError, type Store } from './store.ts';
import { actsAsOwner } from './autonomy.ts';

/** The file name in the data directory (backup.ts copies it every time: step 3b). */
export const OWN_TEMPLATES_FILE = OWN_TEMPLATE_STORE.file;
export const ownTemplatesPath = (dataDir: string): string => path.join(dataDir, OWN_TEMPLATES_FILE);

/** A core OwnTemplateRefusal as the ApiError the routes answer (same status, code, message, hint and details). */
export const ownTemplateApiError = (e: OwnTemplateRefusal): ApiError => new ApiError(e.status, e.code, e.message, e.details, e.hint);
/** The first line of every own-template handler: the owner (or an agent the open server stamped), else 403 owner_required. */
export function ownTemplateOwner(p: Principal): Principal {
  if (!actsAsOwner(p)) throw ownTemplateApiError(ownTemplateRefusal('ownerRequired'));
  return p;
}
/** Core refusals as ApiErrors; anything else passes through. */
const asApi = <R>(fn: () => R): R => {
  try { return fn(); } catch (e) {
    if (e instanceof OwnTemplateRefusal) throw ownTemplateApiError(e);
    throw e;
  }
};

// ---------- the store ----------
type OwnDef = TemplateDef & { own: NonNullable<TemplateDef['own']> };
/** One entry of the file as read: usable, or listed unavailable (never planned) with the reason and, for a scan, the paths only. */
export type StoredOwn =
  | { id: string; ok: true; def: OwnDef }
  | { id: string; ok: false; reason: 'privacy_scan_failed' | 'unreadable'; paths: string[]; def: OwnDef | null };
interface Read { entries: StoredOwn[]; /** The file exists but is not an own-templates file: listed as nothing, and never overwritten. */ broken: boolean }
const cache = new Map<string, { mtimeMs: number; size: number; ino: number; read: Read }>();

/** Each entry checked again on every read (the whitelist was applied at save; this is the second net, C2). */
function readEntry(raw: unknown, index: number): StoredOwn {
  const rawId = (raw as { id?: unknown } | null)?.id;
  const id = typeof rawId === 'string' && OWN_TEMPLATE_ID.test(rawId) ? rawId : `tpl.own-unreadable-${index + 1}`;
  const parsed = TemplateDefSchema.safeParse(raw);
  if (!parsed.success) return { id, ok: false, reason: 'unreadable', paths: parsed.error.issues.slice(0, 5).map((i) => i.path.join('.')), def: null };
  const def = parsed.data;
  if (!def.own || !OWN_TEMPLATE_ID.test(def.id) || templateDefProblems(def).length) return { id, ok: false, reason: 'unreadable', paths: [], def: null };
  const own = def as OwnDef;
  const scan = scanOwnTemplate(own, { keepWords: own.own.keptWords });
  if (!scan.ok) return { id, ok: false, reason: 'privacy_scan_failed', paths: scan.findings.map((f) => f.path), def: own };
  return { id, ok: true, def: own };
}
function readStore(dataDir: string): Read {
  const file = ownTemplatesPath(dataDir);
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { cache.delete(file); return { entries: [], broken: false }; }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.ino === st.ino) return hit.read;
  let read: Read;
  try {
    const parsed = OwnTemplatesFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    read = parsed.success ? { entries: parsed.data.templates.map((t, i) => readEntry(t.def, i)), broken: false } : { entries: [], broken: true };
  } catch { read = { entries: [], broken: true }; }
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, ino: st.ino, read });
  return read;
}
const unreadableFile = () => new ApiError(500, 'own_templates_unreadable', `the file of saved templates (${OWN_TEMPLATES_FILE}) could not be read, so it is not changed`, {}, 'Restore it from a backup (pnpm backup keeps it), or move it out of the data directory to start a new one.');
function writeStore(dataDir: string, defs: readonly unknown[]): void {
  const file = ownTemplatesPath(dataDir), tmp = `${file}.tmp`;
  fs.mkdirSync(dataDir, { recursive: true });
  const body = { version: 1 as const, templates: defs.map((def) => ({ def })) };
  OwnTemplatesFileSchema.parse(body);
  fs.writeFileSync(tmp, `${JSON.stringify(body)}\n`, { mode: 0o600 });
  replaceFileSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* Windows */ }
  cache.delete(file);
}
/** The raw stored definitions as written (so a save or delete never drops an entry it could not read). */
function rawDefs(dataDir: string): unknown[] {
  const file = ownTemplatesPath(dataDir);
  if (!fs.existsSync(file)) return [];
  const parsed = OwnTemplatesFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) throw unreadableFile();
  return parsed.data.templates.map((t) => t.def);
}

/** Every stored entry, usable or not, in insertion order. */
export function readOwnEntries(dataDir: string): StoredOwn[] { return readStore(dataDir).entries; }
/** Every stored own definition that parses and passes the scan, in insertion order. */
export function readOwnTemplates(dataDir: string): TemplateDef[] { return readOwnEntries(dataDir).flatMap((e) => (e.ok ? [e.def] : [])); }
/** One stored entry by id (usable or not), or undefined. */
export function findOwnEntry(dataDir: string, templateId: string): StoredOwn | undefined { return readOwnEntries(dataDir).find((e) => e.id === templateId); }
/** One stored usable definition by id, or undefined (templates.ts templateOf tries this only for the tpl.own- prefix, C10). */
export function findOwnTemplate(dataDir: string, templateId: string): TemplateDef | undefined {
  const e = findOwnEntry(dataDir, templateId);
  return e?.ok ? e.def : undefined;
}
/** Append a definition (409 already_saved for the same content, too_many_templates past OWN_TEMPLATE_STORE.templates, own_template_too_large past entryBytes). */
export function saveOwnTemplate(dataDir: string, def: TemplateDef, lang: 'he' | 'en' = 'he'): void {
  if (readStore(dataDir).broken) throw unreadableFile();
  const bytes = Buffer.byteLength(canonical(def), 'utf8');
  if (bytes > OWN_TEMPLATE_STORE.entryBytes) throw ownTemplateApiError(ownTemplateRefusal('entryTooLarge', bytes, OWN_TEMPLATE_STORE.entryBytes));
  const defs = rawDefs(dataDir);
  const same = readOwnEntries(dataDir).find((e) => e.id === def.id);
  if (same) {
    const name = same.def ? same.def.name[lang] : same.id;
    const err = ownTemplateRefusal('alreadySaved', name);
    throw ownTemplateApiError(new OwnTemplateRefusal(err.status, err.code, err.message, err.hint, { ...err.details, templateId: same.id }));
  }
  if (defs.length >= OWN_TEMPLATE_STORE.templates) throw ownTemplateApiError(ownTemplateRefusal('tooManyTemplates', OWN_TEMPLATE_STORE.templates));
  writeStore(dataDir, [...defs, def]);
}
/** Remove one (404 when absent). Runs made from it keep working; only regeneration needs it (C10). */
export function deleteOwnTemplate(dataDir: string, templateId: string): void {
  if (readStore(dataDir).broken) throw unreadableFile();
  const entries = readOwnEntries(dataDir);
  const i = entries.findIndex((e) => e.id === templateId);
  if (i < 0) throw new ApiError(404, 'not_found', `there is no saved template "${templateId.slice(0, 64)}" on this computer`, { templateId: templateId.slice(0, 64) }, 'GET /api/v1/templates lists the saved templates (those with own).');
  const defs = rawDefs(dataDir);
  writeStore(dataDir, defs.filter((_, j) => j !== i));
}

// ---------- readers (C2h) ----------
/** Whether `principal` reads the kept words: the policy predicate (the owner's own session, or an agent the open server stamped). */
export const readsKeptWords = (principal: Principal): boolean => actsAsOwner(principal);
/**
 * The definition as `reader` may use it (plan, apply, regenerate): for a reader that does not act as the owner, each title's
 * default and fallback words become its role words when the template kept the words. The same rule as ownSummaryForReader.
 */
export function ownDefForReader<D extends TemplateDef>(def: D, reader: { ownerSession: boolean }): D {
  if (reader.ownerSession || !def.own?.keptWords) return def;
  return { ...def, texts: def.texts.map((t) => ({ ...t, default: { he: t.role.he, en: t.role.en }, ...(t.fallback ? { fallback: { he: t.role.he, en: t.role.en } } : {}) })) };
}
/** The gallery entry of an own definition (as the owner reads it). */
export function ownSummaryOf(def: OwnDef, elementsAvailable = true): OwnTemplateSummary {
  return { ...summarizeTemplate(def, { elementsAvailable }), own: { madeFrom: 'own-film', axis: def.own.axis, bpm: def.own.origin.bpm, schematic: ownSchematic(def), keptWords: def.own.keptWords } };
}
const EMPTY_SCHEMATIC = { unit: 'ticks' as const, meter: 4, lead: 0, slots: [], texts: [], looks: [] };
/** An entry listed unavailable: its own summary when the definition could be read, else a bare card naming the id. */
function unavailableSummary(e: Extract<StoredOwn, { ok: false }>): OwnTemplateSummary {
  const reason = e.reason === 'privacy_scan_failed'
    ? `this saved template holds a field it must not (${e.paths.slice(0, 3).join(', ') || 'unknown path'}), so it is never planned; this is our fault, not yours`
    : 'this saved template could not be read (it was changed outside the editor, or by a newer build), so it is never planned';
  if (e.def) return { ...ownSummaryOf(e.def), available: false, unavailableReason: reason };
  return {
    id: e.id, version: 1, name: { he: e.id, en: e.id }, hint: { he: '', en: '' }, genre: 'montage', designedFor: 'wide', slots: [], texts: [], seconds: 0,
    needs: { music: 'optional', elements: false, gpu: false, model: null }, available: false, unavailableReason: reason, method: TEMPLATE_METHOD,
    pack: null, fields: [], liveFields: false, builtinMusic: null,
    own: { madeFrom: 'own-film', axis: 'frames', bpm: null, schematic: { ...EMPTY_SCHEMATIC, unit: 'frames' }, keptWords: false },
  };
}
/**
 * The own templates of the gallery for `principal` (GET /api/v1/templates and catalog().templates join them after the built-ins):
 * core ownSummaryForReader strips kept words for every reader that does not act as the owner (C2h).
 */
export function ownGalleryFor(dataDir: string, principal: Principal): OwnTemplateSummary[] {
  const reader = { ownerSession: readsKeptWords(principal) };
  return readOwnEntries(dataDir).map((e) => ownSummaryForReader(e.ok ? ownSummaryOf(e.def) : unavailableSummary(e), reader));
}
/**
 * The own definition a plan / apply / regenerate request names, as `reader` may use it: undefined when it is not on this computer,
 * a 500 privacy_scan_failed (or own_templates_unreadable) ApiError when it is listed unavailable (never planned).
 */
export function ownDefFor(dataDir: string, templateId: string, reader: { ownerSession: boolean }): TemplateDef | undefined {
  if (!isOwnTemplateId(templateId)) return undefined;
  const e = findOwnEntry(dataDir, templateId);
  if (!e) return undefined;
  if (!e.ok) {
    if (e.reason === 'privacy_scan_failed') throw new ApiError(500, 'privacy_scan_failed', `the saved template "${e.id}" holds a field it must not (${e.paths.slice(0, 3).join(', ') || 'unknown path'}), so it is not planned; this is our fault, not yours`, { templateId: e.id, paths: e.paths.slice(0, 20) }, 'Nothing was changed. Delete that template from «התבניות שלכם» and save the film again; report the path shown.');
    throw new ApiError(500, 'own_template_unreadable', `the saved template "${e.id}" could not be read, so it is not planned`, { templateId: e.id }, 'Nothing was changed. Delete that template from «התבניות שלכם» and save the film again.');
  }
  return ownDefForReader(e.def, reader);
}

// ---------- routes ----------
export type OwnTemplateEnv = { Variables: { principal: Principal } };
export interface OwnTemplateRouteDeps { cfg: Config; store: Store; gov: Governance; need: (c: Context<OwnTemplateEnv>, scope: Scope) => Principal }
const DEFAULT_NAME = { he: 'תבנית מהסרט', en: 'Template from the film' } as const;
const parseBody = async <S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> => {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(400, 'invalid_request', z.prettifyError(parsed.error), { issues: parsed.error.issues });
  return parsed.data;
};
interface Captured { revision: number; doc: ProjectDocument; def: OwnDef; report: OwnTemplateReport; scan: ReturnType<typeof scanOwnTemplate> }
function captureNow(store: Store, projectId: string, b: { lang: 'he' | 'en'; keepWords: boolean; name?: string | undefined; genre?: OwnDef['genre'] | undefined }, at?: number): Captured {
  const p = at === undefined ? store.getProject(projectId) : store.replay(projectId, at);
  const { def, report } = asApi(() => captureOwnTemplate(p.doc, { name: b.name ?? DEFAULT_NAME[b.lang], genre: b.genre ?? 'montage', lang: b.lang, keepWords: b.keepWords }));
  const own = def as OwnDef;
  const scan = asApi(() => scanOwnTemplate(own, { keepWords: b.keepWords }, p.doc));
  return { revision: p.revision, doc: p.doc, def: own, report, scan };
}
const previewOf = (x: Captured): OwnTemplatePreviewAnswer => ({
  revision: x.revision, summary: ownSummaryOf(x.def), report: x.report,
  scan: { ok: x.scan.ok, findings: x.scan.findings.map((f) => ({ path: f.path, rule: f.rule })) }, nameWarnings: x.scan.nameWarnings,
});
/**
 * POST /api/v1/projects/:id/own-templates/preview  OwnTemplatePreviewBody -> OwnTemplatePreviewAnswer (read-only; nothing written)
 * POST /api/v1/projects/:id/own-templates          OwnTemplateSaveBody    -> OwnTemplateSaveAnswer (captures again; 409 stale_revision)
 * DELETE /api/v1/own-templates/:templateId                                -> OwnTemplateDeleteAnswer
 */
export function registerOwnTemplateRoutes(app: Hono<OwnTemplateEnv>, deps: OwnTemplateRouteDeps): void {
  const { need, store, gov } = deps;
  app.post('/api/v1/projects/:id/own-templates/preview', async (c) => {
    const p = ownTemplateOwner(need(c, 'observe'));
    const b = await parseBody(c, OwnTemplatePreviewBodySchema);
    const projectId = c.req.param('id');
    gov.assertMayAct(p, projectId, 'observe');
    return c.json(previewOf(captureNow(store, projectId, b)));
  });
  app.post('/api/v1/projects/:id/own-templates', async (c) => {
    const p = ownTemplateOwner(need(c, 'observe'));
    const b = await parseBody(c, OwnTemplateSaveBodySchema);
    const projectId = c.req.param('id');
    gov.assertMayAct(p, projectId, 'observe');
    // captured again, against the project as it is now (C6): what is stored is what these lists say
    const x = captureNow(store, projectId, b);
    // behind only by background commits (an import or automatic analysis that finished on its own, ADR-0043 amendment) is not stale
    // when what would be saved is exactly what the creator was shown: the capture at expectedRevision (replayed) equals the capture
    // now. A background commit CAN change the capture (a beats analysis of the music clip moves the axis to beats), so that stays 409.
    const sameAsShown = () => {
      if (!store.strictMayProceed(projectId, b.expectedRevision)) return false;
      const shown = captureNow(store, projectId, b, b.expectedRevision);
      return JSON.stringify([previewOf(shown), shown.def]) === JSON.stringify([{ ...previewOf(x), revision: b.expectedRevision }, x.def]);
    };
    if (x.revision !== b.expectedRevision && !sameAsShown()) {
      const err = ownTemplateRefusal('staleRevision', b.expectedRevision, x.revision);
      throw ownTemplateApiError(new OwnTemplateRefusal(err.status, err.code, err.message, err.hint, { ...err.details, expectedRevision: b.expectedRevision, revision: x.revision, preview: previewOf(x) }));
    }
    if (!x.scan.ok) {
      const first = x.scan.findings[0]?.path ?? 'unknown path';
      const err = ownTemplateRefusal('privacyScanFailed', first);
      throw ownTemplateApiError(new OwnTemplateRefusal(err.status, err.code, err.message, err.hint, { ...err.details, paths: x.scan.findings.map((f) => f.path).slice(0, 20) }));
    }
    saveOwnTemplate(store.dataDir, x.def, b.lang);
    const answer: OwnTemplateSaveAnswer = { revision: x.revision, templateId: x.def.id, summary: ownSummaryOf(x.def), report: x.report };
    return c.json(answer);
  });
  app.delete('/api/v1/own-templates/:templateId', (c) => {
    ownTemplateOwner(need(c, 'observe'));
    const templateId = c.req.param('templateId');
    deleteOwnTemplate(store.dataDir, templateId);
    const answer: OwnTemplateDeleteAnswer = { templateId, deleted: true };
    return c.json(answer);
  });
}
