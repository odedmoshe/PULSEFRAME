/**
 * Autonomy first, open by default (owner decision, docs/BLOCKERS.md "Owner decisions recorded on 2026-11-26"; ADR draft
 * `.artifacts/wave8/autonomy-adr-draft.md`). ONE server mode:
 *  - `open` (the default): an agent credential that may edit (the built-in agent token, a grant in mode edit/autopilot) is
 *    stamped `open: true` where credentials are resolved (Auth.authenticate), and every POLICY gate lets it do what the owner's
 *    own window may do. Read-only credentials (the observer token, observe/propose grants) stay what the owner made them.
 *  - `guarded`: today's behaviour, byte for byte (no principal is stamped, so every gate reads what it read before).
 *
 * Two predicates, never mixed (verifier C1):
 *  - `actsAsOwner(p)`  — the POLICY predicate. Every policy site reads it (or `actsAsOwnerFor`), nothing else.
 *  - `isOwnerFloor(p)` — the FLOOR predicate. It never reads `open`. Only the sites in FLOOR_SITES read it: grant creation and
 *    revocation, the mode switch itself, the language assistant's key and endpoint, the phone codes. Host/Origin/SameSite, the
 *    render worker's token and "asset ids only, never a path" are floors that read no owner predicate at all (auth.ts,
 *    browser-export.ts, capabilities.ts) and stay as they are in both modes.
 * Owner switches that stay the owner's in both modes by decision (pause, proposal and approval decisions) read `ownerKeeps`.
 * autonomy.test.ts walks the source: a floor site reading the policy predicate, or a policy site still reading a raw owner
 * check, fails it.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { ASSISTANT_ACTOR } from '@pulseframe/core';
import { writePrivateFile } from './assistant/credential.ts';
import type { Principal } from './governance.ts';
import { ApiError } from './store.ts';
import { AUTONOMY_EN, AUTONOMY_HE } from '../../../packages/i18n/src/autonomy.ts';

import { parseMode, type ServerMode } from './autonomy-mode.ts';
export { DEFAULT_SERVER_MODE, openWarning, OPEN_WARNING_CODES, parseMode, SERVER_MODES, warnsOpen, type OpenWarning, type OpenWarningCode, type ServerMode } from './autonomy-mode.ts';

/** THE policy predicate: the owner's own session, or an agent the open server stamped. Never used at a floor site. */
/** The owner's own browser session is the one user principal auth.ts issues (`user:local`); a phone's import principal or a
 *  hand-made `user:*` principal is not it (the stricter of the two checks the sites read before, so guarded refuses no less). */
export const actsAsOwner = (p: Pick<Principal, 'kind' | 'actor'> & { open?: true }): boolean => p.open === true || (p.kind === 'user' && p.actor === 'user:local');
/** The FLOOR predicate: the owner's own session only, in both modes. It never reads `open`; only FLOOR_SITES call it. */
export const isOwnerFloor = (p: Pick<Principal, 'kind'>): boolean => p.kind === 'user';
/** Owner switches kept in both modes by decision (A6 pause, B2 proposal decide, B3 approval decide): the owner's brake. */
export const ownerKeeps = (p: Pick<Principal, 'kind'>): boolean => p.kind === 'user';

/**
 * The stamp (verifier: one stamp where credentials are resolved). Only an agent credential that may already edit is stamped;
 * the in-memory command-bar assistant (propose-only, ADR-0027) and every read-only credential are left as they are.
 * The built-in agent token has no mode of its own: in open mode it acts in autopilot (C13), so paid work reserves.
 */
export function stampOpen(p: Principal, mode: ServerMode): Principal {
  if (mode !== 'open' || p.kind !== 'agent' || p.open || !p.scopes.includes('edit') || p.actor === ASSISTANT_ACTOR) return p;
  if (p.mode === 'observe' || p.mode === 'propose') return p;
  return { ...p, open: true, mode: p.mode ?? 'autopilot' };
}

/** The ledger row group open agents spend from when they have no budget of their own (C13). */
export const OPEN_AGENTS_LEDGER = 'open-agents';

export const AUTONOMY_FILE = 'autonomy.json';
export interface AutonomyStored { mode: ServerMode; agentBudgetCents: number | null; changedAt: string; changedBy: string }
export type ModeSource = 'env' | 'stored' | 'default';

/**
 * The server's mode, readable on every request (Auth reads `mode` per authentication, so a switch reaches the very next REST
 * or MCP call). Start-up: PF_MODE when set (config.ts `mode` with `modeFromEnv`), else what the owner stored, else `open`.
 * A switch is stored (0600, backed up with the data directory) and emitted as 'mode' once, so open event streams close (C4).
 */
export class AutonomySettings extends EventEmitter {
  private current: AutonomyStored;
  private source: ModeSource;
  constructor(private dataDir: string, cfg: { mode: ServerMode; modeFromEnv?: boolean }) {
    super();
    const stored = this.read();
    if (cfg.modeFromEnv) { this.current = { mode: cfg.mode, agentBudgetCents: stored?.agentBudgetCents ?? null, changedAt: stored?.changedAt ?? '', changedBy: stored?.changedBy ?? '' }; this.source = 'env'; }
    else if (stored) { this.current = stored; this.source = 'stored'; }
    else { this.current = { mode: cfg.mode, agentBudgetCents: null, changedAt: '', changedBy: '' }; this.source = 'default'; }
  }
  private get file() { return path.join(this.dataDir, AUTONOMY_FILE); }
  private read(): AutonomyStored | null {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<AutonomyStored>;
      const mode = parseMode(raw.mode);
      if (!mode) return null;
      return { mode, agentBudgetCents: Number.isInteger(raw.agentBudgetCents) && (raw.agentBudgetCents as number) >= 0 ? raw.agentBudgetCents as number : null, changedAt: String(raw.changedAt ?? ''), changedBy: String(raw.changedBy ?? '') };
    } catch { return null; }
  }
  get mode(): ServerMode { return this.current.mode; }
  get agentBudgetCents(): number | null { return this.current.agentBudgetCents; }
  state() { return { mode: this.current.mode, source: this.source, agentBudgetCents: this.current.agentBudgetCents, changedAt: this.current.changedAt || null, changedBy: this.current.changedBy || null }; }
  /** The owner's switch (FLOOR: `PUT /api/v1/autonomy`). */
  set(by: Principal, body: unknown) {
    if (!isOwnerFloor(by)) throw new ApiError(403, 'owner_required', 'only the owner switches between open and guarded mode, from their own editor window', {}, 'The owner switches it in Settings › Access.');
    const b = (body ?? {}) as { mode?: unknown; agentBudgetCents?: unknown };
    const mode = b.mode === undefined ? this.current.mode : parseMode(b.mode);
    if (!mode) throw new ApiError(400, 'invalid_request', 'mode is "open" or "guarded"', { mode: b.mode }, 'Send {"mode":"open"} or {"mode":"guarded"}.');
    let budget = this.current.agentBudgetCents;
    if (b.agentBudgetCents !== undefined) {
      if (b.agentBudgetCents !== null && !(Number.isInteger(b.agentBudgetCents) && (b.agentBudgetCents as number) >= 0)) throw new ApiError(400, 'invalid_request', 'agentBudgetCents is a whole number of cents, or null for no limit', { agentBudgetCents: b.agentBudgetCents }, 'Send a whole number of cents, or null.');
      budget = b.agentBudgetCents as number | null;
    }
    const before = this.current.mode;
    this.current = { mode, agentBudgetCents: budget, changedAt: new Date().toISOString(), changedBy: by.actor };
    this.source = 'stored';
    fs.mkdirSync(this.dataDir, { recursive: true });
    writePrivateFile(this.file, `${JSON.stringify(this.current, null, 2)}\n`);
    if (before !== mode) this.emit('mode', { mode, before });
    return this.state();
  }
}

/**
 * The exact floor list (C1). `file` relative to apps/server/src; `needle` is a fragment of the guarded line. The source test
 * checks each needle reads `isOwnerFloor` and that `isOwnerFloor(` appears nowhere else.
 */
export const FLOOR_SITES: readonly { id: string; file: string; needle: string; why: string }[] = [
  { id: 'A5', file: 'governance.ts', needle: "only the project owner can create agent grants", why: 'an agent minting itself a credential' },
  { id: 'A5', file: 'governance.ts', needle: "only the project owner can revoke grants", why: 'an agent revoking the owner\'s credentials' },
  { id: 'A5', file: 'http.ts', needle: "const floorOwner = ", why: 'POST /grants and /grants/:id/revoke (the REST door of A5)' },
  { id: 'mode', file: 'autonomy.ts', needle: "only the owner switches between open and guarded mode", why: 'an agent switching the mode it is judged by' },
  { id: 'C9', file: 'assistant/routes.ts', needle: "if (!isOwnerFloor(p)) throw new ApiError(403, 'owner_required', 'the language assistant", why: 'the provider key and base URL (a readable key spends the owner\'s money elsewhere)' },
  { id: 'C9b', file: 'agent/routes.ts', needle: "if (!isOwnerFloor(p)) throw new ApiError(AGENT_REFUSAL_CODES.ownerRequired.status", why: 'the in-editor agent\'s provider keys and base URLs (a readable key spends the owner\'s money elsewhere)' },
  { id: 'C9c', file: 'sources/routes.ts', needle: "if (!isOwnerFloor(p)) throw sourcesError('ownerRequired')", why: 'a source connector\'s key or contact line (typed by the owner; a readable key is used elsewhere in the owner\'s name)' },
  { id: 'C9d', file: 'publish/routes.ts', needle: "if (!isOwnerFloor(p)) throw publishError('ownerRequired')", why: 'the owner\'s Google client and YouTube sign-in (wave 8 publish): a readable client or refresh token uploads to the owner\'s channel from anywhere' },
  { id: 'C9e', file: 'generate/routes.ts', needle: "if (!isOwnerFloor(p)) throw generateError('ownerRequired'); // C9e: storing the key", why: 'the owner\'s key of a picture-generating service (wave 8 generate): a readable key spends the owner\'s money elsewhere' },
  { id: 'C9e', file: 'generate/routes.ts', needle: "if (!isOwnerFloor(p)) throw generateError('ownerRequired'); // C9e: forgetting the key", why: 'the owner\'s key of a picture-generating service (wave 8 generate): removing it stops the owner\'s requests' },
  { id: 'A23', file: 'drop.ts', needle: "only the owner can open uploading from a phone", why: 'a door for another device on the home network' },
  { id: 'A23', file: 'importRoutes.ts', needle: "only the owner can issue, see or close a code for a phone", why: 'a door for another device on the home network' },
  { id: 'A23', file: 'pickupContracts.ts', needle: "if (!isOwnerFloor(p)) throw pickupError('ownerOnly')", why: 'the phone pickup door (ADR-0035): opening, seeing or closing a link that lets a phone on the home network fetch an export' },
  { id: 'A23', file: 'http.ts', needle: "if (isOwnerFloor(listener)) extras.pickup?.events.on('pickup'", why: 'the phone pickup\'s live view goes to the owner\'s window only (an agent never learns that a link exists, ADR-0035 §4)' },
];

/**
 * One row per POLICY gate site (O = opens, W = warns and continues). The proof and tests walk it. A row reads `actsAsOwner`
 * (the principal), or, with `reads: 'mode'`, `warnsOpen` (the SERVER mode: rows that applied to the owner too, verifier C4).
 */
export interface OpenGate { id: string; file: string; needle: string; decision: 'O' | 'W'; reads?: 'mode' }

/** What each mode means, in words (he/en from packages/i18n/src/autonomy.ts): the Settings › Access line and what agents read. */
export function autonomyAnswer(a: AutonomySettings) {
  const st = a.state();
  const words = (d: Record<string, string>) => ({ name: d[`autonomy.mode.${st.mode}`], line: d[`autonomy.${st.mode}.line`], means: d[`autonomy.${st.mode}.means`], keeps: d['autonomy.keeps'], source: d[`autonomy.source.${st.source}`] });
  return { ...st, floor: FLOOR_SITES.map((f) => f.id).filter((id, i, all) => all.indexOf(id) === i), words: { he: words(AUTONOMY_HE), en: words(AUTONOMY_EN) } };
}

type RouteApp = { get(path: string, h: (c: any) => any): unknown; put(path: string, h: (c: any) => any): unknown };
/** GET (any credential: an agent needs to know what it may do) and PUT (FLOOR: the owner's own session) /api/v1/autonomy. */
export function registerAutonomyRoutes(app: RouteApp, deps: { autonomy: AutonomySettings; need: (c: any, scope: 'observe' | 'edit') => Principal }) {
  app.get('/api/v1/autonomy', (c) => { deps.need(c, 'observe'); return c.json(autonomyAnswer(deps.autonomy)); });
  app.put('/api/v1/autonomy', async (c) => { const p = deps.need(c, 'observe'); const body = await c.req.json().catch(() => undefined); deps.autonomy.set(p, body); return c.json(autonomyAnswer(deps.autonomy)); });
}
export const OPEN_GATES: readonly OpenGate[] = [
  { id: 'A9', file: 'governance.ts', needle: 'transactionId, ownerKeeps(p) ? undefined : this.scopeGuard(p), actsAsOwner(p));', decision: 'O' },
  { id: 'A10', file: 'http.ts', needle: 'if (actsAsOwner(p)) return; // A10/A22', decision: 'O' },
  { id: 'A11', file: 'http.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'human_approval_required\', \'only the project owner can mark a translation reviewed or not, from their own session\', { variantId },', decision: 'O' },
  { id: 'A11', file: 'http.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'human_approval_required\', \'only the project owner can mark a translation reviewed or not, from their own session\', { variantId: c.req', decision: 'O' },
  { id: 'A12', file: 'export.ts', needle: 'if (!still || actsAsOwner(p)) return;', decision: 'O' },
  { id: 'A13', file: 'lessons/guard.ts', needle: 'if (actsAsOwner(p)) return;', decision: 'O' },
  { id: 'A13', file: 'lessons/routes.ts', needle: 'if (!actsAsOwner(principal)) throw lessonApiError(\'ownerRequired\');', decision: 'O' },
  { id: 'A14', file: 'craft/versions.ts', needle: 'if (!actsAsOwner(p)) throw craftError(\'ownerOnly\');', decision: 'O' },
  { id: 'A14', file: 'craft/routes.ts', needle: 'if (!actsAsOwner(p)) throw craftError(\'ownerOnly\'); return p;', decision: 'O' },
  { id: 'A14', file: 'craft/versions.ts', needle: '    if (!actsAsOwner(p)) {', decision: 'O' },
  { id: 'A15', file: 'craft/versions.ts', needle: 'return actsAsOwner(p) || versionDigest === currentDigest;', decision: 'O' },
  { id: 'A16', file: 'booth/contract.ts', needle: 'if (!actsAsOwner(p)) throw boothError(\'ownerOnly\');', decision: 'O' },
  { id: 'A17', file: 'ownTemplates.ts', needle: 'if (!actsAsOwner(p)) throw ownTemplateApiError(', decision: 'O' },
  { id: 'A17', file: 'search/routes.ts', needle: 'if (!actsAsOwner(p)) throw searchError(\'ownerOnly\');', decision: 'O' },
  { id: 'A17', file: 'search/runtime.ts', needle: 'if (!actsAsOwner(p)) throw searchError(\'ownerOnly\');', decision: 'O' },
  { id: 'A17', file: 'picmodels/routes.ts', needle: 'pictureModelsFor(actsAsOwner(p), rows)', decision: 'O' },
  { id: 'A17', file: 'picmodels/routes.ts', needle: 'if (!actsAsOwner(p)) throw picmodelsError(\'ownerOnly\');', decision: 'O' },
  { id: 'A17', file: 'instruments/heard.ts', needle: 'if (!actsAsOwner(principal)) throw instrumentsError(\'ownerOnly\', {});', decision: 'O' },
  { id: 'A17', file: 'http.ts', needle: 'if (!actsAsOwner(p)) throw instrumentsError(\'ownerOnly\', {});', decision: 'O' },
  { id: 'A17', file: 'musicfit/routes.ts', needle: 'if (!actsAsOwner(principal)) throw musicFitApiError(\'notOwner\'', decision: 'O' },
  { id: 'A18', file: 'library/contract.ts', needle: 'if (!actsAsOwner(p)) throw libraryError(\'ownerOnly\');', decision: 'O' },
  { id: 'A18', file: 'library/routes.ts', needle: 'lib.status(actsAsOwner(p))', decision: 'O' },
  { id: 'A19', file: 'http.ts', needle: 'if (!actsAsOwner(need(c, \'observe\'))) throw new ApiError(403, \'owner_required\'', decision: 'O' },
  { id: 'A19', file: 'http.ts', needle: 'app.get(\'/api/v1/grants\', (c) => { const p = c.var.principal; if (!actsAsOwner(p))', decision: 'O' },
  { id: 'A19', file: 'http.ts', needle: '    if (!actsAsOwner(p)) throw new ApiError(403, \'owner_required\', \'this action needs the project owner\\\'s own session\');', decision: 'O' },
  { id: 'A19', file: 'lifeline.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'owner_required\'', decision: 'O' },
  { id: 'A20', file: 'storage.ts', needle: 'const ownerOnly = (p: Principal, what: string) => { if (!actsAsOwner(p))', decision: 'O' },
  { id: 'A20', file: 'renderCacheRoutes.ts', needle: 'if (!actsAsOwner(by)) throw new ApiError(403, \'owner_required\', \'only the owner can clear the render cache\');', decision: 'O' },
  { id: 'A21', file: 'speechEngine.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'owner_required\', \'the speech engine is installed only', decision: 'O' },
  { id: 'A21', file: 'http.ts', needle: 'if (job.type === SPEECH_ENGINE_JOB_TYPE && !actsAsOwner(p))', decision: 'O' },
  { id: 'A22', file: 'assistant/routes.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'owner_required\', \'the language assistant is set up and used', decision: 'O' },
  { id: 'A22', file: 'assistant/routes.ts', needle: 'cancel: (p, jobId) => { if (!actsAsOwner(p)) throw assistantCancelRefusal(jobId);', decision: 'O' },
  { id: 'A22', file: 'http.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'owner_required\', \'the language assistant is set up and used', decision: 'O' },
  { id: 'A22', file: 'http.ts', needle: '&& actsAsOwner(c.var.principal) && gov.ledgerFor(jobId) !== null;', decision: 'O' },
  { id: 'A22', file: 'assistant/visibility.ts', needle: 'if (!actsAsOwner(p)) throw budgetReleaseRefusal(jobId);', decision: 'O' },
  { id: 'A24', file: 'importContracts.ts', needle: 'if (actsAsOwner(p)) return; // A24', decision: 'O' },
  { id: 'A17', file: 'growing.ts', needle: 'if (!actsAsOwner(principal)) throw GROWING_API_ERRORS.ownerRequired();', decision: 'O' },
  { id: 'C1', file: 'peoplePrivacy.ts', needle: "if (actsAsOwner(p)) return 'full';", decision: 'O' },
  { id: 'C6', file: 'peoplePrivacy.ts', needle: "if (actsAsOwner(p)) return; // C6", decision: 'O' },
  { id: 'C1', file: 'search/answer.ts', needle: "if (!actsAsOwner(p)) {", decision: 'O' },
  { id: 'C7', file: 'assistant/visibility.ts', needle: "if (j.type !== ASSISTANT_JOB_TYPE || actsAsOwner(p)) return null;", decision: 'O' },
  { id: 'C7', file: 'assistant/visibility.ts', needle: "proposal.actor !== ASSISTANT_ACTOR || actsAsOwner(p);", decision: 'O' },
  { id: 'C7', file: 'assistant/visibility.ts', needle: "if (actsAsOwner(p)) return whole;", decision: 'O' },
  { id: 'C2', file: 'mcp.ts', needle: "...(principal.open && actsAsOwner(principal) ? { serverMode: 'open'", decision: 'O' },
  { id: 'D10', file: 'speech.ts', needle: 'if (!actsAsOwner(principal)) throw new ApiError(403, \'human_approval_required\', \'speaking in a recorded person', decision: 'O' },
  { id: 'B4', file: 'capabilities.ts', needle: "if (!actor.startsWith('user:') && !(typeof by !== 'string' && actsAsOwner(by))) throw", decision: 'O' },
  { id: 'I5', file: 'capabilities.ts', needle: "const actsOpen = (req: { open?: boolean; principal?: Principal }) => req.open === true || (!!req.principal && actsAsOwner(req.principal));", decision: 'W' },
  { id: 'B5', file: 'governance.ts', needle: "if (actsAsOwner(p) && !(p.grant && p.grant.budgetCents > 0)) return this.reserveOpen(jobId, cents);", decision: 'O' },
  { id: 'B4', file: 'http.ts', needle: 'if (!actsAsOwner(p)) throw new ApiError(403, \'human_approval_required\', \'model downloads must be started', decision: 'O' },
  // ---- warn and continue: rows that read the SERVER mode (warnsOpen), for the owner and agents alike (verifier C4) ----
  { id: 'D1', file: 'capabilities.ts', needle: "if (hosts.length && !warnsOpen(this.cfg)) return { code: 'host_not_allowed'", decision: 'W', reads: 'mode' },
  { id: 'D1', file: 'capabilities.ts', needle: 'const anyHost = warnsOpen(this.cfg); // D1 at admission', decision: 'W', reads: 'mode' },
  { id: 'D1', file: 'localtools.ts', needle: "if (hosts.length && (!warnsOpen(this.cfg) || hosts.includes('(no source)')))", decision: 'W', reads: 'mode' },
  { id: 'D5', file: 'capabilities.ts', needle: 'return warnsOpen(this.cfg) ? this.remote.adapter : null; // D5', decision: 'W', reads: 'mode' },
  { id: 'D6', file: 'assistant/credential.ts', needle: 'host: normalizeHost(body.host, this.allowedHosts, !!this.modeCfg && warnsOpen(this.modeCfg))', decision: 'W', reads: 'mode' },
  { id: 'D6', file: 'assistant/job.ts', needle: "return h && !isLocalConfig(c) && !cfg.assistantHosts.includes(h) && CHAT_HOST_PATTERN.test(h) && warnsOpen(cfg)", decision: 'W', reads: 'mode' },
  { id: 'D8', file: 'capabilities.ts', needle: 'private split<B extends Blocker>(d: CapabilityDescriptor, b: B[]) { return splitBlockers(d, this.cfg.distributionProfile, b, warnsOpen(this.cfg)); }', decision: 'W', reads: 'mode' },
  { id: 'H1', file: 'capabilities.ts', needle: 'private split<B extends Blocker>(d: CapabilityDescriptor, b: B[]) { return splitBlockers(d, this.cfg.distributionProfile, b, warnsOpen(this.cfg)); }', decision: 'W', reads: 'mode' },
  { id: 'D8', file: 'localtools.ts', needle: 'private split<B extends Blocker>(d: LocalToolDescriptor, b: B[]) { return splitBlockers(d, this.cfg.distributionProfile, b, warnsOpen(this.cfg)); }', decision: 'W', reads: 'mode' },
  { id: 'H1', file: 'localtools.ts', needle: 'private split<B extends Blocker>(d: LocalToolDescriptor, b: B[]) { return splitBlockers(d, this.cfg.distributionProfile, b, warnsOpen(this.cfg)); }', decision: 'W', reads: 'mode' },
  { id: 'H2', file: 'search/runtime.ts', needle: "const told = !LICENCES_ALLOWED.has(lic.spdx) && warnsOpen(cfg)", decision: 'W', reads: 'mode' },
  { id: 'I9', file: 'importContracts.ts', needle: "(cfg.maxUploadBytesSet || !warnsOpen(cfg) ? cfg.maxUploadBytes : Number.POSITIVE_INFINITY)", decision: 'W', reads: 'mode' },
  { id: 'I11', file: 'speech.ts', needle: "if (long && !warnsOpen(this.cfg)) throw new ApiError(422, 'script_too_long',", decision: 'W', reads: 'mode' },
  { id: 'D1', file: 'speech.ts', needle: "const opened = warnsOpen(this.cfg) ? { admittedOpen: true", decision: 'W', reads: 'mode' },
  { id: 'M1', file: 'made/routes.ts', needle: 'if (!actsAsOwner(p) && r.submittedBy !== p.actor) throw notYours(jobId);', decision: 'O' },
  { id: 'M1', file: 'made/runner.ts', needle: 'if (actsAsOwner(p) || p.actor === j.actor) return;', decision: 'O' },
  // «מנועים» (wave 8 engines; decisions «engines», verify C4): guarded mode closes engines to agents (guarded is the owner's chosen
  // "today"); open mode lets every stamped agent run, link-import and apply. The reading rule is made's M1.
  { id: 'E1', file: 'engines/routes.ts', needle: "if (!actsAsOwner(p)) throw engineError('guarded', { mode: 'guarded' });", decision: 'O' },
  { id: 'E2', file: 'engines/routes.ts', needle: "if (!actsAsOwner(p) && r.submittedBy !== p.actor) throw engineError('notYours', { jobId });", decision: 'O' },
  // «פרסום» (wave 8 publish; publish/contract.ts): guarded mode keeps publishing and setting the folder to whoever acts as the owner
  { id: 'P1', file: 'publish/routes.ts', needle: "if (!actsAsOwner(p)) throw publishError('guarded', { mode: 'guarded' });", decision: 'O' },
  // «הצעות סאונד» (wave 8 sounddesign; re-decision 2026-12-02): open mode lets every stamped agent apply and read heard/unheard; guarded
  // keeps both to the owner. Unheard sounds read the SERVER mode: placed with a warning in open mode, refused in guarded mode.
  { id: 'S1', file: 'soundDesign/routes.ts', needle: "if (!actsAsOwner(p)) throw soundDesignError('ownerRequired', { mode: 'guarded' }); // S1", decision: 'O' },
  { id: 'S2', file: 'soundDesign/routes.ts', needle: 'const ownerView = actsAsOwner(p); // S2', decision: 'O' },
  { id: 'S3', file: 'soundDesign/routes.ts', needle: 'const unheardAllowed = warnsOpen(modeCfg); // S3', decision: 'W', reads: 'mode' },
  // «מיומנויות» (wave 8 skills; skills/contract.ts): saving, importing and deleting skills — open mode every stamped editing agent, guarded the
  // owner's own session (C10). Running reads the existing A13 rule (lessons/guard.ts).
  { id: 'SK1', file: 'skills/routes.ts', needle: "const skillsOwner = (p: Principal): Principal => { if (!actsAsOwner(p)) throw skillsError('ownerRequired'); return p; };", decision: 'O' },
  // «יצירה» (wave 8 generate; decisions «generate» Open mode): open mode lets every stamped editing agent estimate, generate and apply within the
  // owner's limits (logged agent_generate in the open warnings); guarded keeps generating to the owner's session
  { id: 'G1', file: 'generate/routes.ts', needle: "if (!actsAsOwner(p)) throw generateError('guarded', { mode: 'guarded' });", decision: 'O' },
  // a request's job (its money, sent line and candidates) is read, cancelled, applied and dismissed by whoever acts as the owner or the
  // agent that made it — open mode every stamped agent acts as the owner (made's M1, engines' E2)
  { id: 'G2', file: 'generate/runtime.ts', needle: "if (!actsAsOwner(p) && j.actor !== p.actor) throw generateError('notYours', { jobId });", decision: 'O' },
];
