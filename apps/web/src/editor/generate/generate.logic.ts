/**
 * Pure helpers of the «יצירה» interface (wave 8 generate, W3): which services can do a task, the request body, the reason «יצירה עכשיו»
 * is blocked, the estimate lines, the job's stage, the listbox keys, where a chosen picture is placed, and the limits form.
 * Nothing here calls a service or the server; nothing here judges a picture.
 */
import { GEN_LIMITS, type GenBilingual, type GenerateApplyBody, type GenerateEstimateAnswer, type GenerateLimitsBody, type GenerateRequestBody, type GenerationCandidateView, type GenerationJobView, type GeneratorStateView, type GenV1Task, type ProjectDocument } from '@pulseframe/core';
import { rt } from '@pulseframe/time';
import type { Lang } from '@pulseframe/i18n';
import { gs, gx } from './generate.strings.ts';

export const TASKS: readonly GenV1Task[] = ['image', 'image-edit'];
/** A still of a picture clip is placed for this long (rational, whole seconds). */
export const STILL_SECONDS = 3;
export const DEFAULT_CANDIDATES = GEN_LIMITS.candidates.default;
const OPEN_STATES = ['queued', 'sending', 'collecting'] as const;
export const isRunning = (j: Pick<GenerationJobView, 'state'> | null | undefined): boolean => !!j && (OPEN_STATES as readonly string[]).includes(j.state);
export const isFinished = (j: Pick<GenerationJobView, 'state'> | null | undefined): boolean => !!j && !isRunning(j);
export const localised = (lang: Lang, b: GenBilingual): string => b[lang];

/** Services that list a model for the task (not 'not_built'). */
export function servicesFor(list: readonly GeneratorStateView[], task: GenV1Task): GeneratorStateView[] {
  return list.filter((s) => s.state !== 'not_built' && s.models.some((m) => m.tasks.includes(task)));
}
export const modelsFor = (s: GeneratorStateView | undefined, task: GenV1Task): GeneratorStateView['models'] => (s ? s.models.filter((m) => m.tasks.includes(task)) : []);
/** The service shown first: a ready one, else the first that can do the task. */
export function defaultService(list: readonly GeneratorStateView[], task: GenV1Task): GeneratorStateView | undefined {
  const can = servicesFor(list, task);
  return can.find((s) => s.state === 'ready') ?? can[0];
}
/** The ready count shown on the tab: services that are connected, not tools. */
export const readyCount = (list: readonly GeneratorStateView[] | null): number => (list ? list.filter((s) => s.state === 'ready').length : 0);

export interface CreateForm { task: GenV1Task; prompt: string; service: string; model: string; size: string; candidates: number; inputAssetId: string }
/** The request the form means; null when it cannot be made (nothing typed, nothing chosen). */
export function requestOf(f: CreateForm, idempotencyKey?: string): GenerateRequestBody | null {
  const prompt = f.prompt.trim();
  if (!prompt || !f.service || !f.model) return null;
  if (f.task === 'image-edit' && !f.inputAssetId) return null;
  return {
    service: f.service, model: f.model, task: f.task, prompt,
    candidates: Math.min(GEN_LIMITS.candidates.max, Math.max(GEN_LIMITS.candidates.min, Math.trunc(f.candidates) || DEFAULT_CANDIDATES)),
    ...(f.size ? { size: f.size } : {}),
    ...(f.task === 'image-edit' ? { inputAssetId: f.inputAssetId } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
}

export type BlockCode = 'prompt' | 'input' | 'service' | 'not_connected' | 'estimate' | 'price_unknown' | 'over_limit' | 'busy' | 'sending';
/**
 * Why «יצירה עכשיו» does not run now, as a code and the sentence (the button says it; it is never a silent dead button). Null: it may run.
 * The estimate must be shown before any request (decisions): no estimate, no run.
 */
export function runBlock(lang: Lang, p: { form: CreateForm; service: GeneratorStateView | undefined; estimate: GenerateEstimateAnswer | null; estimating: boolean; running: boolean; sending: boolean }): { code: BlockCode; text: string } | null {
  const { form: f, service, estimate: e } = p;
  if (p.sending) return { code: 'sending', text: gs(lang, 'blockedSending') };
  if (p.running) return { code: 'busy', text: gs(lang, 'blockedBusy') };
  if (!f.prompt.trim()) return { code: 'prompt', text: gs(lang, 'blockedPrompt') };
  if (f.task === 'image-edit' && !f.inputAssetId) return { code: 'input', text: gs(lang, 'blockedInput') };
  if (!service || !f.model) return { code: 'service', text: gs(lang, 'blockedService') };
  if (service.state === 'not_connected') return { code: 'not_connected', text: gs(lang, 'notConnectedNext', { next: service.next ? service.next[lang] : '' }).replace(/:\s*$/, '') };
  if (service.state !== 'ready') return { code: 'service', text: gx(lang, 'generate.state.not_built') };
  if (p.estimating || !e) return { code: 'estimate', text: gs(lang, 'blockedEstimate') };
  if (e.cents === null) return { code: 'price_unknown', text: gx(lang, 'generate.priceUnknown') };
  if (e.overLimit) return { code: 'over_limit', text: overLimitLine(lang, e) ?? '' };
  return null;
}

/** The limit the estimate would pass, with its figure. */
export function overLimitLine(lang: Lang, e: Pick<GenerateEstimateAnswer, 'overLimit' | 'limits'>): string | null {
  if (!e.overLimit) return null;
  const limit = e.overLimit === 'per_request' ? e.limits.perRequestCents : e.limits.monthlyCents ?? 0;
  return gx(lang, `generate.overLimit.${e.overLimit}`, { limit });
}

export interface EstimateView { price: string | null; read: string | null; stale: boolean; unknown: string | null; over: string | null; sent: string; limits: string }
/** Every line the panel shows under the form, from the server's answer only (the figure is the server's; this adds words). */
export function estimateView(lang: Lang, e: GenerateEstimateAnswer): EstimateView {
  const date = e.priceReadAt ? e.priceReadAt.slice(0, 10) : null;
  return {
    price: e.cents === null ? null : gx(lang, 'generate.estimate', { cents: e.cents }),
    read: date && !e.priceStale ? gx(lang, 'generate.priceRead', { date }) : null,
    stale: e.priceStale && !!date,
    unknown: e.cents === null ? gx(lang, 'generate.priceUnknown') : null,
    over: overLimitLine(lang, e),
    sent: e.sentLine[lang],
    limits: limitsLine(lang, e.limits),
  };
}
/** «המחיר נקרא ב־…» or the stale sentence, whichever applies (null with no read date). */
export function priceReadLine(lang: Lang, e: Pick<GenerateEstimateAnswer, 'priceReadAt' | 'priceStale'>): string | null {
  if (!e.priceReadAt) return null;
  return gx(lang, e.priceStale ? 'generate.priceStale' : 'generate.priceRead', { date: e.priceReadAt.slice(0, 10) });
}
export function limitsLine(lang: Lang, l: { perRequestCents: number; monthlyCents: number | null }): string {
  return gs(lang, 'limitsLine', { per: l.perRequestCents, monthly: l.monthlyCents === null ? gs(lang, 'noMonthlyLimit') : gs(lang, 'monthlyOf', { n: l.monthlyCents }) });
}

/** The stage the job row says: by state, with the waiting-for-answer wording while a request is out. Never the raw stage text of the server. */
export function stageLabel(lang: Lang, j: Pick<GenerationJobView, 'state' | 'stage'>): string {
  switch (j.state) {
    case 'queued': return gs(lang, 'stateQueued');
    case 'sending': return gx(lang, j.stage === 'waiting' ? 'generate.stage.waiting' : 'generate.stage.sending');
    case 'collecting': return gx(lang, 'generate.stage.collecting');
    case 'held': return gx(lang, 'generate.stage.held');
    case 'canceled': return gs(lang, 'stateCanceled');
    case 'refused': return gx(lang, 'generate.refused').replace(/:\s*$/, '');
    default: return '';
  }
}
/** A failure's sentence with its next step, in the interface language (generate.fail.<code>); falls back to the server's own words. */
export function failureText(lang: Lang, f: NonNullable<GenerationJobView['failure']>): string {
  const key = `generate.fail.${f.code}` as Parameters<typeof gx>[1];
  const own = gx(lang, key);
  return own === key ? `${f.message}. ${f.hint}` : own;
}
export function costLine(lang: Lang, c: GenerationJobView['cost']): string | null {
  if (c.actualCents !== null) {
    const b = c.basis === 'provider-reported' ? 'basis_provider_reported' : c.basis === 'price-table' ? 'basis_price_table' : 'basis_unknown';
    return gs(lang, 'costActual', { cents: c.actualCents, basis: gs(lang, b) });
  }
  return c.estimatedCents === null ? null : gs(lang, 'costEstimated', { cents: c.estimatedCents });
}

/** A candidate that can still be chosen. */
export const choosable = (c: GenerationCandidateView): boolean => !c.dismissed && c.url !== null && c.appliedAssetId === null;
export const candidateState = (c: GenerationCandidateView): 'applied' | 'gone' | 'ready' => (c.appliedAssetId ? 'applied' : c.dismissed || c.url === null ? 'gone' : 'ready');

/**
 * The next active option for a key in the strip. Horizontal: the arrow toward the end of the line is the one the page direction
 * points to (in Hebrew ArrowLeft goes on). Home / End go to the ends; null for a key that is not a move.
 */
export function nextIndex(key: string, i: number, n: number, rtl: boolean): number | null {
  if (n <= 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  const fwd = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === fwd || key === 'ArrowDown') return Math.min(n - 1, i + 1);
  if (key === back || key === 'ArrowUp') return Math.max(0, i - 1);
  return null;
}

type Clip = { id: string; type: string; assetId?: string };
/** The selected picture clip a candidate may replace: a media clip whose asset is a still. */
export function replaceTarget(doc: Pick<ProjectDocument, 'assets'> | null, clip: Clip | undefined): { clipId: string; assetId: string } | null {
  if (!doc || !clip || clip.type !== 'media' || !clip.assetId) return null;
  const a = doc.assets[clip.assetId];
  return a && a.kind === 'image' ? { clipId: clip.id, assetId: a.id } : null;
}
/** The still pictures of the project (the choices for a change by words). */
export const stillsOf = (doc: Pick<ProjectDocument, 'assets'> | null): { id: string; name: string }[] => (doc ? Object.values(doc.assets).filter((a) => a.kind === 'image').map((a) => ({ id: a.id, name: a.name })) : []);

export type Placement = 'timeline' | 'replace' | 'library';
/**
 * The apply body of a choice: at the playhead on a NEW track with 3 seconds for a still (rational time, no float), in place of the
 * selected picture clip, or into the library only (no place, no replace).
 */
export function applyBody(how: Placement, candidate: number, p: { playhead: { value: string; timescale: number }; sequenceId?: string; replaceClipId?: string }): GenerateApplyBody {
  const seq = p.sequenceId ? { sequenceId: p.sequenceId } : {};
  if (how === 'library') return { candidate, ...seq };
  if (how === 'replace') {
    if (!p.replaceClipId) throw new RangeError('replace needs a selected picture clip');
    return { candidate, ...seq, replaceClipId: p.replaceClipId };
  }
  return { candidate, ...seq, place: { start: p.playhead, duration: rt(STILL_SECONDS, 1) } };
}

/** The limits form's body, or the reason it cannot be sent. Cents are whole numbers. */
export function limitsBody(lang: Lang, f: { perRequest: string; monthly: string; noMonthly: boolean }): { ok: true; body: GenerateLimitsBody } | { ok: false; text: string } {
  const bad = { ok: false as const, text: gs(lang, 'cardLimitsInvalid', { max: GEN_LIMITS.maxPerRequestCents }) };
  const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
  const per = whole(f.perRequest);
  if (per === null || per < 1 || per > GEN_LIMITS.maxPerRequestCents) return bad;
  if (f.noMonthly) return { ok: true, body: { perRequestCents: per, monthlyCents: null } };
  const mo = whole(f.monthly);
  if (mo === null) return bad;
  return { ok: true, body: { perRequestCents: per, monthlyCents: mo } };
}
/** A terms row of the card: the quote as it is, or «לבדיקה: …» when it is marked to be checked. */
export function termLine(lang: Lang, t: { text: string; verify: boolean }): string {
  return t.verify ? gx(lang, 'generate.card.verify', { text: t.text }) : t.text;
}
/** Only the wire status that says the service was not tried shows the line (until the owner's first successful request). */
export const notTried = (wire: 'documented-unverified' | 'verified-on-laptop'): boolean => wire === 'documented-unverified';
