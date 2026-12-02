/**
 * The settings of «מה יש בקליפ» (wave 8 understand, W2): <dataDir>/understand.json (core UNDERSTAND_SETTINGS_FILE; backup.ts copies it
 * every time; no secret in it). Read per call, never cached, so a change reaches the next job pass. Written 0600 through a temporary
 * file and a rename. A missing or unreadable file reads as DEFAULT_UNDERSTAND_SETTINGS (auto ON, decision 4).
 *
 * The describer's state comes from the agent providers (decision 1, C1): `providers.resolve(providerId, model)` must succeed
 * (else not_connected), and the model must take pictures: a model table row with `vision: true`, or a LOCAL preset the owner marked
 * `seeing` (the table has no rows for local servers). Frames per span: the choice's, else 1 local / 3 cloud (decision 2).
 * Choosing among CONNECTED providers is a setting (edit scope); connecting one (key, address) stays the agent track's floor.
 */
import fs from 'node:fs';
import { replaceFileSync } from '../fsMove.ts';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULT_UNDERSTAND_SETTINGS, DESCRIBE_SYSTEM, describeUserText, UNDERSTAND_LIMITS, type DescribeEstimate, UNDERSTAND_SETTINGS_FILE, UnderstandSettingsSchema, type UnderstandDescriberChoice, type UnderstandDescriberView, type UnderstandSettings, type UnderstandSettingsBody } from '@pulseframe/core';
import { costCents } from '@pulseframe/providers';
import type { ResolvedProvider } from '../agent/contract.ts';
import { ApiError } from '../store.ts';
import { understandError, type UnderstandDeps } from './contract.ts';

export const SETTINGS_FILE_MODE = 0o600;

export class UnderstandSettingsFile {
  readonly file: string;
  constructor(dataDir: string) { this.file = path.join(dataDir, UNDERSTAND_SETTINGS_FILE); }
  /** The stored settings, or the defaults when there is no file or it does not parse (never thrown: the editor keeps working). */
  read(): UnderstandSettings {
    let raw: string;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch { return { ...DEFAULT_UNDERSTAND_SETTINGS }; }
    try {
      const r = UnderstandSettingsSchema.safeParse(JSON.parse(raw));
      return r.success ? r.data : { ...DEFAULT_UNDERSTAND_SETTINGS };
    } catch { return { ...DEFAULT_UNDERSTAND_SETTINGS }; }
  }
  write(s: UnderstandSettings): UnderstandSettings {
    const parsed = UnderstandSettingsSchema.parse(s);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(parsed, null, 1) + '\n', { mode: SETTINGS_FILE_MODE });
    replaceFileSync(tmp, this.file);
    return parsed;
  }
}

/** What the describer choice resolves to now: the provider (with its key for this call only) or why it is not ready. */
export type DescriberResolution =
  | { state: 'ready'; choice: UnderstandDescriberChoice; resolved: ResolvedProvider; local: boolean; framesPerSpan: number }
  | { state: 'none'; suggestion: string }
  | { state: 'not_connected' | 'no_vision'; choice: UnderstandDescriberChoice; local: boolean | null; framesPerSpan: number; detail: string };

export const framesPerSpanOf = (choice: UnderstandDescriberChoice, local: boolean): number =>
  choice.framesPerSpan ?? (local ? UNDERSTAND_LIMITS.framesPerSpan.local : UNDERSTAND_LIMITS.framesPerSpan.cloud);

const NOT_CONNECTED_DETAIL = 'Connect the provider in the «סוכן» tab (address, model and, where it needs one, a key), then choose it again as the describer.';
const NO_VISION_DETAIL = 'This model\'s table row does not say it takes pictures: choose a model whose row says it does, or mark a local model as seeing.';

/**
 * The cheapest model that takes pictures of a provider (default: the connected default provider), by its table prices (input +
 * output per million tokens): what the describer suggests (owner, 2026-12-01: the cheapest capable model by default). null = none known.
 */
export function cheapestVisionModel(providers: UnderstandDeps['providers'], providerId?: string | null): { providerId: string; model: string } | null {
  const id = providerId ?? (() => { try { return providers.view().defaultProviderId; } catch { return null; } })();
  if (!id) return null;
  const rows = (providers.models?.().rows ?? []).filter((r) => r.providerId === id && r.vision && r.priceInPerMTok !== null && r.priceOutPerMTok !== null);
  rows.sort((a, b) => (a.priceInPerMTok! + a.priceOutPerMTok!) - (b.priceInPerMTok! + b.priceOutPerMTok!));
  return rows[0] ? { providerId: id, model: rows[0].id } : null;
}
const suggestion = (providers: UnderstandDeps['providers'], providerId?: string | null): string => {
  const c = cheapestVisionModel(providers, providerId);
  return c ? ` The cheapest model of ${c.providerId} that takes pictures by the model table is ${c.model}.` : '';
};

/** Resolve a describer choice through the agent providers (no network: resolve only reads files). */
export function resolveDescriber(providers: UnderstandDeps['providers'], choice: UnderstandDescriberChoice | null): DescriberResolution {
  if (!choice) return { state: 'none', suggestion: suggestion(providers) };
  let resolved: ResolvedProvider;
  try { resolved = providers.resolve(choice.providerId, choice.model); }
  catch (e) {
    if (e instanceof ApiError) return { state: 'not_connected', choice, local: null, framesPerSpan: framesPerSpanOf(choice, false), detail: `${e.message}. ${NOT_CONNECTED_DETAIL}` };
    throw e;
  }
  const local = resolved.preset.local;
  const framesPerSpan = framesPerSpanOf(choice, local);
  // the row of the merged table (resolve found it), or the service's table when the caller passed a bare AgentProviders
  const row = resolved.row ?? providers.models?.().rows.find((r) => r.providerId === resolved.endpoint.providerId && r.id === resolved.endpoint.model) ?? null;
  const sees = row?.vision === true || (local && choice.seeing === true);
  if (!sees) return { state: 'no_vision', choice, local, framesPerSpan, detail: NO_VISION_DETAIL + suggestion(providers, resolved.endpoint.providerId) };
  return { state: 'ready', choice, resolved, local, framesPerSpan };
}

/** Key frames' long side: a cloud describer pays per picture token, so its frames are smaller; 768 is the upper bound (C4). */
export const DESCRIBE_LONG_SIDE = { cloud: 512, local: UNDERSTAND_LIMITS.longSide } as const;
/** Default spend limit of one describe job, in US cents (owner, 2026-12-01: 0.25 USD). */
export const DESCRIBE_JOB_SPEND_LIMIT_CENTS = 25;

/** The labelled estimate of describing with a ready describer (DescribeEstimate's rule). */
export function describeEstimate(row: ResolvedProvider['row'], local: boolean, framesPerSpan: number, density: number): DescribeEstimate {
  const longSide = local ? DESCRIBE_LONG_SIDE.local : DESCRIBE_LONG_SIDE.cloud, short = Math.round((longSide * 9) / 16);
  const labels = Array.from({ length: framesPerSpan }, () => ({ label: '00:00.0' }));
  const inputTokens = Math.ceil((DESCRIBE_SYSTEM.length + describeUserText(labels).length) / 4) + framesPerSpan * Math.ceil(longSide / 28) * Math.ceil(short / 28);
  const outputTokens = UNDERSTAND_LIMITS.replyMaxTokens;
  const c = costCents(row, { inputTokens, outputTokens });
  const spans = Math.ceil(60 / density);
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  return { heuristic: true, longSide, framesPerSpan, perSpan: { inputTokens, outputTokens, cents: c === null ? null : r4(c) }, perMinute: { spans, cents: c === null ? null : r4(c * spans) },
    basis: 'An estimate: a picture ≈ one token per 28×28 pixel patch of a 16:9 key frame, text ≈ characters / 4, the reply at its 800-token limit, at the model table\'s prices; the ledger records what the provider reports.' };
}

/** The describer as GET …/understand and GET /understand/settings show it (never a key). */
export function describerView(r: DescriberResolution, density: number = UNDERSTAND_LIMITS.defaultDensity): UnderstandDescriberView {
  return { ...describerViewBase(r), estimate: r.state === 'ready' ? describeEstimate(r.resolved.row, r.local, r.framesPerSpan, density) : null, spendLimitCents: DESCRIBE_JOB_SPEND_LIMIT_CENTS };
}
function describerViewBase(r: DescriberResolution): UnderstandDescriberView {
  if (r.state === 'none') return { state: 'none', providerId: null, model: null, local: null, framesPerSpan: 0, sends: 'nothing', detail: 'No describing model is chosen: shots are measured without a model; choose a connected model that takes pictures to describe the footage.' + r.suggestion };
  if (r.state === 'ready') return { state: 'ready', providerId: r.resolved.endpoint.providerId, model: r.resolved.endpoint.model, local: r.local, framesPerSpan: r.framesPerSpan, sends: r.local ? 'nothing' : 'frames', detail: null };
  return { state: r.state, providerId: r.choice.providerId, model: r.choice.model, local: r.local, framesPerSpan: r.framesPerSpan, sends: 'nothing', detail: r.detail };
}

/** PUT /understand/settings: merge, check a new describer choice (409 describer_not_connected / describer_no_vision), write. */
export function applySettings(file: UnderstandSettingsFile, providers: UnderstandDeps['providers'], body: UnderstandSettingsBody): { settings: UnderstandSettings; describer: UnderstandDescriberView } {
  const cur = file.read();
  const next: UnderstandSettings = { ...cur, ...(body.auto !== undefined ? { auto: body.auto } : {}), ...(body.density !== undefined ? { density: body.density } : {}), ...(body.describer !== undefined ? { describer: body.describer } : {}) };
  if (body.describer) {
    const r = resolveDescriber(providers, body.describer);
    if (r.state === 'not_connected') throw understandError('providerNotConnected', { providerId: body.describer.providerId, model: body.describer.model, detail: r.detail });
    if (r.state === 'no_vision') throw understandError('noVision', { providerId: body.describer.providerId, model: body.describer.model });
  }
  const settings = file.write(next);
  return { settings, describer: describerView(resolveDescriber(providers, settings.describer), settings.density) };
}
