/**
 * The skills routes and the one service REST and MCP share (wave 8 skills; contract.ts SKILLS_ROUTES). LEAD PRE-PASS: the checks in
 * order — scope (the caller: REST `need`, MCP `run`) → actsAsOwner for save / import / delete (OPEN_GATES SK1) → the project
 * (governance) → the lesson rule for run (lessons/guard.ts, A13) → the body (core schemas) — then the runtime, which answers 501
 * skills_not_built until W2 builds runtime.ts. W2 owns this file after the pre-pass and keeps the checks and the guard line exactly
 * (autonomy.ts OPEN_GATES SK1 names it).
 */
import { attachmentDisposition } from '../downloadName.ts';
import type { Context } from 'hono';
import { z } from 'zod';
import { LESSON_OP, SKILL_LIMITS, SkillIdSchema, SkillImportQuerySchema, SkillRunBodySchema, SkillSaveBodySchema } from '@pulseframe/core';
import { actsAsOwner } from '../autonomy.ts';
import type { Governance, Principal } from '../governance.ts';
import { assertOwnerAppliesLessons } from '../lessons/guard.ts';
import { ApiError, type Store } from '../store.ts';
import { skillsError, type SkillsApp, type SkillsEnv, type SkillsRouteDeps, type SkillsRuntime } from './contract.ts';
import { createSkillsRuntime } from './runtime.ts';

const parseWith = <S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> => {
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};
const json = async (c: Context<SkillsEnv>): Promise<unknown> => {
  try { const t = await c.req.text(); return t ? JSON.parse(t) : {}; } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
};
/** OPEN_GATES SK1: saving, importing and deleting skills — open mode every stamped editing agent, guarded the owner's own session. */
const skillsOwner = (p: Principal): Principal => { if (!actsAsOwner(p)) throw skillsError('ownerRequired'); return p; };
const skillIdOf = (raw: string): string => { if (!SkillIdSchema.safeParse(raw).success) throw skillsError('notFound', { skillId: raw.slice(0, 64) }); return raw; };

/** The checks of every skills action, shared by REST (below) and MCP (mcp.ts). Scope is the caller's (need / run). */
export function createSkillsService(store: Store, gov: Governance, runtime: SkillsRuntime = createSkillsRuntime({ store, gov })) {
  return {
    list: (p: Principal, full = false) => runtime.list(p, { full }),
    get: (p: Principal, skillId: string) => runtime.get(p, skillIdOf(skillId)),
    file: (p: Principal, skillId: string) => runtime.file(p, skillIdOf(skillId)),
    save: (p: Principal, raw: unknown) => {
      skillsOwner(p);
      const body = parseWith(SkillSaveBodySchema, raw);
      store.getProject(body.projectId); gov.assertMayAct(p, body.projectId, 'observe');
      return runtime.save(p, body);
    },
    remove: (p: Principal, skillId: string) => { skillsOwner(p); return runtime.remove(p, skillIdOf(skillId)); },
    /** `text` is the raw body: refused past SKILL_LIMITS.fileBytes before it is parsed */
    import: (p: Principal, text: string, dryRun = false) => {
      skillsOwner(p);
      const bytes = Buffer.byteLength(text, 'utf8');
      if (bytes > SKILL_LIMITS.fileBytes) throw skillsError('fileInvalid', { problems: [{ path: '', code: 'too_large', bytes, max: SKILL_LIMITS.fileBytes }] });
      let raw: unknown;
      try { raw = JSON.parse(text); } catch { throw skillsError('fileInvalid', { problems: [{ path: '', code: 'not_json' }] }); }
      return runtime.import(p, raw, { dryRun });
    },
    run: (p: Principal, projectId: string, skillId: string, raw: unknown) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'edit');
      assertOwnerAppliesLessons(p, [{ op: LESSON_OP }]); // the existing A13 rule, up front so a dry run answers as a commit does
      return runtime.run(p, projectId, skillIdOf(skillId), parseWith(SkillRunBodySchema, raw));
    },
  };
}
export type SkillsService = ReturnType<typeof createSkillsService>;

export function registerSkillsRoutes(app: SkillsApp, deps: SkillsRouteDeps): SkillsService {
  const { need } = deps;
  const svc = createSkillsService(deps.store, deps.gov, deps.runtime ?? createSkillsRuntime(deps));
  app.get('/api/v1/skills', (c) => { const p = need(c, 'observe'); return c.json(svc.list(p, ['1', 'true'].includes(c.req.query('full') ?? ''))); });
  app.post('/api/v1/skills/import', async (c) => {
    const p = need(c, 'edit');
    const q = parseWith(SkillImportQuerySchema, c.req.query());
    return c.json(svc.import(p, await c.req.text(), q.dryRun !== undefined));
  });
  app.get('/api/v1/skills/:skillId', (c) => c.json(svc.get(need(c, 'observe'), c.req.param('skillId'))));
  app.get('/api/v1/skills/:skillId/file', (c) => {
    const f = svc.file(need(c, 'observe'), c.req.param('skillId'));
    return c.json(f.body, 200, { 'content-disposition': attachmentDisposition(f.fileName) });
  });
  app.post('/api/v1/skills', async (c) => { const p = need(c, 'edit'); return c.json(svc.save(p, await json(c))); });
  app.delete('/api/v1/skills/:skillId', (c) => c.json(svc.remove(need(c, 'edit'), c.req.param('skillId'))));
  app.post('/api/v1/projects/:id/skills/:skillId/run', async (c) => { const p = need(c, 'edit'); return c.json(svc.run(p, c.req.param('id'), c.req.param('skillId'), await json(c))); });
  return svc;
}
