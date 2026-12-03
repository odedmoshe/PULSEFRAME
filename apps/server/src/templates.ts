/**
 * Templates on the server (ADR-0016), mirroring recipes.ts: plan (read-only), apply (ONE internal apply_template committed
 * through governance against the revision the plan was built from), regenerate (replace what the last run made and nobody
 * touched; keep what was edited by hand, by content fingerprint; a clip that was only moved in time is not "edited by hand" and
 * is made again on its slot). Rule-based; no model.
 * - Templates that need a model this build does not have (MODEL_GATED_TEMPLATES) are listed as unavailable and refused with
 *   409 needs_capability before anything is planned; nothing is downloaded for them.
 * - The procedural media a plan needs (sound effects, graphic elements, built-in music) are made here (makeSfx, makeElement,
 *   makeMusic) and travel inside the op's arguments, so replay never reads the template catalogue or the synthesisers. A
 *   built-in music track travels with its known beat grid (assets[].analysis, ADR-0022).
 * - Agents in propose mode are refused (403 insufficient_scope): a template is applied through an internal op, which a proposal
 *   cannot carry (governance.ts propose/decide commit without internal ops). A grant limited to tracks or a time range is
 *   refused too (403 out_of_scope): a template adds tracks, assets and run records.
 */
import * as T from '@pulseframe/time';
import {
  clipEnd, closedGapOnly, isOwnTemplateId, OwnTemplateRefusal, ownTemplateRefusal, derivedRanges, FAMILY_FILM_RUN_RECIPE_ID, GROWING_RUN_RECIPE_ID, STORY_RUN_RECIPE_ID, findClip, movedOnly, onOtherTrack, removedByHand, findGatedTemplate, findTemplate, fingerprint, gatedTemplateError, gatedTemplateSummary, MODEL_GATED_TEMPLATES, planTemplate, summarizeTemplate, TemplateError, TEMPLATE_METHOD, TEMPLATES,
  type Asset, type KnownGrid, type ProjectDocument, type RecipeRun, type RunRange, type SlotRecord, type RegenerateOptions, type TemplateApplyResult, type TemplateDef, type TemplatePlan, type TemplatePlanView, type TemplateRegenerateResult, type TemplateSummary,
} from '@pulseframe/core';
import type { Principal } from './auth.ts';
import { canRasteriseSvg, makeElement } from './elements.ts';
import type { Governance } from './governance.ts';
import { makeSfx } from './sfx.ts';
import { makeMusic } from './music.ts';
import { ApiError, type Store } from './store.ts';
import { ownDefFor, ownGalleryFor, ownTemplateApiError, readsKeptWords } from './ownTemplates.ts';

const STATUS: Record<TemplateError['code'], number> = { not_found: 404, needs_analysis: 409, needs_capability: 409, invalid_args: 400, nothing_to_do: 409 };
const CODE: Record<TemplateError['code'], string> = { not_found: 'not_found', needs_analysis: 'needs_analysis', needs_capability: 'needs_capability', invalid_args: 'invalid_request', nothing_to_do: 'nothing_to_do' };
/** A TemplateError as the API reports it. */
export const templateApiError = (e: TemplateError) => new ApiError(STATUS[e.code], CODE[e.code], e.message, {}, e.hint);
const wrap = <R>(fn: () => R): R => {
  try { return fn(); } catch (e) {
    if (e instanceof TemplateError) throw templateApiError(e);
    if (e instanceof OwnTemplateRefusal) throw ownTemplateApiError(e);
    throw e;
  }
};

// ---------- whether graphic elements can be drawn here ----------
let elementsKnown: boolean | undefined;
/** Ask (once; elements.ts remembers) whether this machine's ffmpeg can draw graphic elements, and remember the answer here too. */
export const probeElements = (): Promise<boolean> => canRasteriseSvg().then((v) => (elementsKnown = v));

// ---------- the gallery ----------
/**
 * Who reads the gallery, for the owner's own templates (wave 8 owntemplate, C2h): the data directory holding own-templates.json and
 * the reader. Without it the gallery holds the built-ins and the model-gated templates only.
 */
export interface GalleryReader { dataDir: string; principal: Principal }
const gallery = (elementsAvailable: boolean, reader?: GalleryReader): TemplateSummary[] => [
  ...TEMPLATES.map((d) => summarizeTemplate(d, { elementsAvailable })),
  ...(reader ? ownGalleryFor(reader.dataDir, reader.principal) : []),
  ...MODEL_GATED_TEMPLATES.map(gatedTemplateSummary),
];
/**
 * GET /api/v1/templates: the built-ins, then the owner's own templates (with `own`; their kept words only for a reader acting as the
 * owner, C2h), then the model-gated templates (unavailable, with their reason).
 */
export async function listTemplates(reader?: GalleryReader): Promise<TemplateSummary[]> {
  return gallery(await probeElements(), reader);
}
/**
 * The same list for catalog(), which answers without waiting. Until the one-time check of ffmpeg has answered (it is started
 * when the app is made), a template that places graphic elements says that it is being checked instead of claiming either way.
 */
export function templateCatalog(reader?: GalleryReader): TemplateSummary[] {
  if (elementsKnown !== undefined) return gallery(elementsKnown, reader);
  void probeElements();
  return gallery(true, reader).map((s) => (s.needs.elements ? { ...s, available: false, unavailableReason: 'this server is still checking whether its ffmpeg can draw graphic elements; ask again in a moment' } : s));
}

/**
 * Where an own template is looked up, and for whom (wave 8 owntemplate): the data directory of THIS server (two test servers never
 * share a store) and whether the reader reads kept words (ownTemplates.ts readsKeptWords; C2h). Without it an own id is «לא שמורה».
 */
export interface OwnLookup { dataDir: string; ownerSession: boolean }
/** The lookup for a request made by `principal` on `store`'s server. */
export const ownLookupFor = (store: Store, principal: Principal): OwnLookup => ({ dataDir: store.dataDir, ownerSession: readsKeptWords(principal) });
/** The template a request names: a model-gated one is refused (409 needs_capability) before anything else; an unknown one is 404. */
function templateOf(templateId: string, own?: OwnLookup): TemplateDef {
  const gated = findGatedTemplate(templateId);
  if (gated) throw templateApiError(gatedTemplateError(gated));
  // an own template (wave 8 owntemplate, C10): looked up only for the reserved prefix; one that is not in this machine's file is
  // «לא שמורה במחשב הזה» (an archive opened on another computer, or deleted), never "does not exist". A reader that does not act
  // as the owner gets the definition with each title's kept words replaced by its role words (ownDefFor, C2h).
  if (isOwnTemplateId(templateId)) {
    const def = own ? ownDefFor(own.dataDir, templateId, { ownerSession: own.ownerSession }) : undefined;
    if (def) return def;
    throw ownTemplateApiError(ownTemplateRefusal('notOnThisComputer', templateId.slice(0, 64)));
  }
  const def = findTemplate(templateId);
  if (!def) throw new ApiError(404, 'not_found', `template "${templateId}" does not exist`, { templateId }, `Available: ${TEMPLATES.map((t) => t.id).join(', ') || 'none in this build'} (GET /api/v1/templates).`);
  return def;
}

const NOTE = 'Nothing was changed. Apply it to make these edits as one undoable step; everything it makes stays an ordinary editable clip.';
const view = (revision: number, plan: TemplatePlan): TemplatePlanView => ({
  revision, templateId: plan.templateId, version: plan.version, params: plan.params, steps: plan.steps, basis: plan.basis, stepLines: plan.stepLines, basisLines: plan.basisLines, warnings: plan.warnings, notices: plan.notices, blocking: plan.blocking,
  alternatives: plan.alternatives, operations: plan.ops.length, predicted: plan.predicted, method: TEMPLATE_METHOD, note: plan.blocking.length ? 'Nothing was changed. This plan cannot be applied as it is: see blocking.' : NOTE,
});
const refuseBlocked = (plan: TemplatePlan) => {
  if (plan.blocking.length) throw new ApiError(409, 'template_blocked', `the template cannot apply like this: ${plan.blocking[0]!.message}`, { blocking: plan.blocking }, 'Choose longer media for that slot, another tempo, or fewer slots (see the plan).');
};

/** Read-only: what the template would do to this project now, and at which revision. */
export async function planTemplateFor(store: Store, gov: Governance, principal: Principal, projectId: string, templateId: string, params: unknown): Promise<TemplatePlanView> {
  gov.assertMayAct(principal, projectId, 'observe');
  const def = templateOf(templateId, ownLookupFor(store, principal));
  const p = store.getProject(projectId);
  const elementsAvailable = def.elements.length ? await probeElements() : true;
  return view(p.revision, wrap(() => planTemplate(p.doc, def, params, { elementsAvailable })));
}

/** The procedural media of a plan, made now (content-addressed, so the same sound or picture is stored once). */
async function makeAssets(store: Store, principal: Principal, plan: TemplatePlan): Promise<{ key: string; asset: Omit<Asset, 'id'>; analysis?: KnownGrid }[]> {
  const out: { key: string; asset: Omit<Asset, 'id'>; analysis?: KnownGrid }[] = [];
  for (const n of plan.assetsNeeded) {
    if (n.kind === 'music') {
      // built-in music, made to measure: exactly the plan's bars, with the grid known from its recipe (ADR-0022)
      // wave 7 musicfit: an exact ending (builtinMusic.ending 'exact') travels as endFrames, the track then lasts exactly the pictures
      const made = await makeMusic(store, { styleId: n.id, bars: n.bars, seed: n.seed, ...(n.endFrames !== undefined ? { endFrames: n.endFrames } : {}) }, principal.actor);
      out.push({ key: n.key, asset: made.asset, analysis: made.grid });
    } else if (n.kind === 'sfx') out.push({ key: n.key, asset: await makeSfx(store, n.id, principal.actor) });
    else out.push({ key: n.key, asset: await makeElement(store, n.id, { ...(n.color ? { color: n.color } : {}), ...(n.color2 ? { color2: n.color2 } : {}) }, principal.actor) });
  }
  return out;
}
/** Checks before a template may change a project: edit rights (propose mode refused), not paused, no track/range limit. */
function mayApply(gov: Governance, principal: Principal, projectId: string) {
  gov.assertMayAct(principal, projectId, 'observe'); // the grant covers this project at all (403 out_of_scope otherwise)
  // governance's own refusal suggests a proposal, which cannot carry a template: say what can be done instead
  if (principal.kind === 'agent' && principal.mode === 'propose') throw new ApiError(403, 'insufficient_scope', 'this credential may only propose edits, and a template cannot be proposed: it is applied through an internal step that a proposal does not carry', { mode: 'propose' }, 'Ask the project owner to apply the template, or for a grant in edit mode. plan_template still shows what it would do.');
  gov.assertMayAct(principal, projectId, 'edit');
  gov.assertUnrestricted(principal, 'apply a template (it adds tracks, media and a run record)');
}
async function elementsFor(def: TemplateDef): Promise<boolean> {
  if (!def.elements.length) return true;
  const ok = await probeElements();
  if (!ok) throw new ApiError(409, 'needs_capability', `template ${def.id} places graphic elements, which this machine cannot draw: its ffmpeg has no SVG decoder (librsvg)`, { templateId: def.id, needs: 'ffmpeg built with librsvg' }, 'Install an ffmpeg build with librsvg and restart the server, or choose a template without elements.');
  return ok;
}
type CommitOut = { revision: number; results?: { output?: { runId?: string; createdIds?: string[]; slots?: TemplateApplyResult['slots'] } }[] };

/** Apply: re-plan against the current revision and commit ONE apply_template against exactly that revision (or `expectedRevision`). */
export async function applyTemplateFor(store: Store, gov: Governance, principal: Principal, projectId: string, templateId: string, params: unknown, expectedRevision?: number): Promise<TemplateApplyResult> {
  mayApply(gov, principal, projectId);
  const def = templateOf(templateId, ownLookupFor(store, principal));
  const p = store.getProject(projectId);
  const elementsAvailable = await elementsFor(def);
  const plan = wrap(() => planTemplate(p.doc, def, params, { elementsAvailable }));
  refuseBlocked(plan);
  const assets = await makeAssets(store, principal, plan);
  // Making the media took time: the right to act is checked again before anything is written (as attachGenerated does).
  mayApply(gov, principal, projectId);
  const r = gov.commitAs(principal, {
    projectId, expectedRevision: expectedRevision ?? p.revision, allowInternal: true, label: `Template: ${def.name.en}`.slice(0, 120),
    // recordRanges: the run records where it placed each clip, so a regeneration can tell a clip that was only moved (movedOnly)
    ops: [{ op: 'apply_template', args: { templateId: def.id, templateVersion: def.version, params: plan.params, steps: plan.steps, ...(assets.length ? { assets } : {}), ops: plan.ops, slots: plan.slots, recordRanges: true } }],
  }) as CommitOut;
  const out = r.results?.[0]?.output ?? {};
  return { revision: r.revision, runId: out.runId ?? '', createdIds: out.createdIds ?? [], slots: out.slots ?? [], steps: plan.steps, warnings: plan.warnings, notices: plan.notices };
}

/**
 * The clips of a run kept on regeneration: those whose content fingerprint differs from the one the run recorded (edited by
 * hand), together with every clip of the run linked to one of them. A slot that keeps its own sound is a picture linked to its
 * sound; an edit to either keeps both, so the kept slot stays whole (still linked, its own sound under its own picture) and its
 * key is not made again.
 * `movedOnlyIds` (core movedOnly): clips whose only change is their place in time on their own track. They are not "edited by
 * hand" and do not protect their link group; one of them is still kept when a clip linked to it has another change, so a link
 * group is replaced only when no clip in it was changed otherwise.
 * `otherTrackIds` (core onOtherTrack): clips taken to another track than the run recorded. They are edited by hand whatever
 * their fingerprint says (it holds no track).
 */
export function keptByHand(doc: ProjectDocument, live: readonly string[], fingerprints: Readonly<Record<string, string>>, movedOnlyIds: readonly string[] = [], otherTrackIds: readonly string[] = []): string[] {
  const clip = (id: string) => findClip(doc, id)!.clip;
  const edited = live.filter((id) => otherTrackIds.includes(id) || (fingerprint(clip(id)) !== fingerprints[id] && !movedOnlyIds.includes(id)));
  const groups = new Set(edited.map((id) => clip(id)).flatMap((c) => (c.type === 'media' && c.linkGroupId ? [c.linkGroupId] : [])));
  return live.filter((id) => { const c = clip(id); return edited.includes(id) || (c.type === 'media' && !!c.linkGroupId && groups.has(c.linkGroupId)); });
}
/**
 * What a regeneration keeps of a run and what it puts back (templates, the family film; ADR-0016 decision 6, amendment of
 * 2026-11-24). `protectedIds`: the clips edited by hand and their link partners (keptByHand). `movedBack`: the clips whose only
 * change is their place in time on their own track and that are therefore replaced like untouched ones. The places come from
 * the run record (run.ranges); for a run that recorded none, from `derived` (core derivedRanges: the run's own plan made
 * again), each accepted only when the fingerprint agrees. A clip on another track than recorded is kept; only a run that
 * recorded tracks can tell, so a run with derived places behaves there as it always did.
 * `rule`: a template takes every pure move in time ('any-move'): its slots are timed to the music, so a moved clip could never
 * be honoured where it lies and nothing is lost. The family film takes only a move that a delete which closed the gap explains
 * ('closed-gap', core closedGapOnly): there a clip dragged to another place is the person's arrangement and stays kept.
 */
export function runHandEdits(doc: ProjectDocument, run: RecipeRun, live: readonly string[], derived?: Readonly<Record<string, RunRange>>, rule: 'any-move' | 'closed-gap' = 'any-move'): { protectedIds: string[]; movedBack: string[] } {
  const ranges = run.ranges ?? derived;
  const placed = { fingerprints: run.fingerprints ?? {}, ranges, createdIds: run.createdIds };
  const moved = !ranges ? [] : rule === 'closed-gap' ? closedGapOnly(doc, placed, live) : movedOnly(doc, placed, live);
  const protectedIds = keptByHand(doc, live, run.fingerprints ?? {}, moved, onOtherTrack(doc, run, live));
  return { protectedIds, movedBack: moved.filter((id) => !protectedIds.includes(id)) };
}
/** A copy of the document without the given clips (what a plan is made against). */
export function withoutClips(doc: ProjectDocument, ids: readonly string[]): ProjectDocument {
  const copy = structuredClone(doc);
  for (const id of ids) { const f = findClip(copy, id); if (f) f.track.clips.splice(f.index, 1); }
  return copy;
}
/**
 * The places of a template run that recorded none: its own plan made again (the run's stored parameters, the catalogue's
 * template, the document without the run's clips). `why` instead when that plan cannot be made as it was: the template's
 * version changed since, or the planner refuses now (a medium or the music is gone or changed).
 */
function templateRunPlaces(doc: ProjectDocument, run: RecipeRun, def: TemplateDef, live: readonly string[], elementsAvailable: boolean): { ranges?: Record<string, RunRange>; why?: string } {
  const { templateVersion, ...own } = run.params;
  if (templateVersion !== def.version) return { why: `the template has changed since (the run is of version ${String(templateVersion)}, the template is version ${def.version} now)` };
  try { return { ranges: derivedRanges(doc, planTemplate(withoutClips(doc, live), def, own, { elementsAvailable }), run) }; } catch (e) {
    if (e instanceof TemplateError) return { why: e.message };
    throw e;
  }
}
/**
 * A picture slot kept by hand stays where it is, so it must lie exactly on the range the new plan gives that slot: otherwise
 * (another tempo re-times the slots, or the clip was trimmed, or edited and moved) the new pictures would leave frames without a
 * picture and could cover the kept one from a higher track. Refused with 409 template_blocked, naming each such slot. A picture
 * that was only moved in time is not kept (core movedOnly), so it never arrives here.
 */
function refuseMovedKeptPictures(doc: ProjectDocument, plan: TemplatePlan, keepSlots: readonly SlotRecord[], runParams: Readonly<Record<string, unknown>>, restoreRemoved: boolean, placesUnknown?: string) {
  const rate = doc.settings.frameRate;
  const moved = keepSlots.filter((s) => s.kind === 'picture').flatMap((s) => {
    const c = findClip(doc, s.clipId)!.clip;
    const startFrame = T.nearestFrameIndex(c.start, rate), frames = T.nearestFrameIndex(clipEnd(c), rate) - startFrame;
    const planned = plan.predicted.slots.find((x) => x.key === s.key);
    const fits = planned && T.eq(c.start, T.frameTime(planned.startFrame, rate)) && T.eq(clipEnd(c), T.frameTime(planned.startFrame + planned.frames, rate));
    return fits ? [] : [{ key: s.key, clipId: s.clipId, startFrame, frames, plannedStartFrame: planned?.startFrame ?? null, plannedFrames: planned?.frames ?? null }];
  });
  if (!moved.length) return;
  const keys = moved.map((m) => m.key).join(', ');
  const tempo = typeof runParams.tempo === 'string' ? runParams.tempo : 'normal';
  // The next step never repeats the request that was just refused: the run's tempo is offered only to a request that asked for
  // another one; a request that already asked to restore is told to delete that clip as well first (then the restore makes it too).
  const steps = [
    ...(plan.params.tempo !== tempo ? [`regenerate with the run's tempo (${tempo})`] : []),
    `undo the hand edit that moved or trimmed slot(s) ${keys}`,
    restoreRemoved ? 'delete that clip as well and regenerate with restoreRemoved: true again so the template makes it again too' : 'delete that clip and regenerate with restoreRemoved: true so the template fills the slot again',
  ];
  const hint = `${steps.slice(0, -1).join(', ')}, or ${steps.at(-1)}.`;
  // an older run whose places could not be worked out: a clip that was only moved cannot be told from an edited one, and the hint says so
  const older = placesUnknown ? ` This run was made before places were recorded, and where it placed its clips cannot be worked out again: ${placesUnknown}. So a clip that was only moved counts as edited.` : '';
  throw new ApiError(409, 'template_blocked', `the template cannot regenerate like this: slot(s) ${keys} were edited by hand and are kept where they are, but no longer lie exactly on the range this plan gives them, so the new pictures would leave frames without a picture`, { kept: moved, ...(placesUnknown ? { placesUnknown } : {}) },
    hint[0]!.toUpperCase() + hint.slice(1) + older);
}
/**
 * The slot keys that name the clips made again because they had only been moved: a clip's own slot, or, for a clip without one
 * (a slot's own sound), the slot of a clip linked to it. Each once; the planner names those it makes again (notice moved_back).
 */
function movedBackKeys(doc: ProjectDocument, slots: readonly SlotRecord[], ids: readonly string[]): string[] {
  const groupOf = (id: string) => { const c = findClip(doc, id)?.clip; return c?.type === 'media' ? c.linkGroupId : null; };
  const groups = new Set(ids.filter((id) => !slots.some((s) => s.clipId === id)).map(groupOf).filter((g): g is string => !!g));
  return [...new Set(slots.filter((s) => ids.includes(s.clipId) || groups.has(groupOf(s.clipId) ?? '')).map((s) => s.key))];
}

/**
 * Regenerate a template run, optionally with changed parameters (shuffle, another tempo): clips the run made that nobody
 * changed are replaced; clips edited by hand since (their content fingerprint differs), and the clips linked to them, are kept
 * exactly as they are, with their slot records, and the planner does not make those items again. A kept picture that would no
 * longer lie on its slot (another tempo, or the clip was trimmed, or edited and moved) is refused with 409 template_blocked.
 * A clip whose ONLY change is its place in time on its own track (core movedOnly: a ripple delete before it closed the gap, or it
 * was dragged along the track) is not edited by hand: it is replaced like an untouched clip and made again on its slot, and the
 * answer names it (notice moved_back, `movedBack`). Nothing a person authored in it is lost, and it could never be honoured where
 * it lies: template slots are timed to the music.
 * Items deleted by hand since (removedByHand: the slot record names a clip no longer in the document) are not made again either:
 * their slot records travel on as keepSlots, so the new run record remembers them, and the plan says so (notice removed_by_hand).
 * `restoreRemoved` is the explicit choice to make them again. Nothing new is stored: undo the delete and the item is live again.
 */
export async function regenerateTemplateFor(store: Store, gov: Governance, principal: Principal, projectId: string, runId: string, newParams?: unknown, expectedRevision?: number, options: RegenerateOptions = {}): Promise<TemplateRegenerateResult> {
  // «גדלים מול העיניים» (wave 8): its own checks come first (owner's own session only, 403 owner_required), before the edit rights
  gov.assertMayAct(principal, projectId, 'observe');
  const peek = store.getProject(projectId).doc.recipeRuns;
  if (peek && Object.hasOwn(peek, runId) && peek[runId]!.recipeId === GROWING_RUN_RECIPE_ID) {
    const { regenerateGrowingFor } = await import('./growing.ts');
    return await regenerateGrowingFor(store, gov, principal, projectId, runId, newParams, expectedRevision, options) as unknown as TemplateRegenerateResult;
  }
  mayApply(gov, principal, projectId);
  const p = store.getProject(projectId);
  const run = Object.hasOwn(p.doc.recipeRuns, runId) ? p.doc.recipeRuns[runId] : undefined;
  if (!run || !run.recipeId.startsWith('template:')) throw new ApiError(404, 'not_found', `template run ${runId} not found`, { runId }, 'A template run id is returned by apply (runId).');
  // a family film (ADR-0026) is recorded as a template run, but it is planned by the film planner, not from the catalogue
  if (run.recipeId === FAMILY_FILM_RUN_RECIPE_ID) {
    const { regenerateFamilyFilmFor } = await import('./familyFilm.ts');
    // the answer is the film's own (FamilyFilmRegenerateResult: its warnings are film warnings, with picks and exclusions)
    return await regenerateFamilyFilmFor(store, gov, principal, projectId, runId, newParams, expectedRevision, options) as unknown as TemplateRegenerateResult;
  }
  // a story (wave 7 story track) is recorded as a template run too, planned by the story planner
  if (run.recipeId === STORY_RUN_RECIPE_ID) {
    const { regenerateStoryFor } = await import('./story.ts');
    return await regenerateStoryFor(store, gov, principal, projectId, runId, newParams, expectedRevision, options) as unknown as TemplateRegenerateResult;
  }
  if (newParams !== undefined && (typeof newParams !== 'object' || newParams === null || Array.isArray(newParams))) throw new ApiError(400, 'invalid_request', 'params must be an object of template parameters to change');
  const def = templateOf(run.recipeId.slice('template:'.length), ownLookupFor(store, principal));
  const elementsAvailable = await elementsFor(def);
  const { plan, removable, protectedIds, keepSlots, removedSlots } = templateRegeneration(p.doc, run, def, newParams as Record<string, unknown> | undefined, options, elementsAvailable);
  const assets = await makeAssets(store, principal, plan);
  mayApply(gov, principal, projectId);
  const r = gov.commitAs(principal, {
    projectId, expectedRevision: expectedRevision ?? p.revision, allowInternal: true, label: `Regenerate template: ${def.name.en}`.slice(0, 120),
    ops: [templateRegenerationOp(runId, def, plan, assets, removable, protectedIds, keepSlots)],
  }) as CommitOut;
  const out = r.results?.[0]?.output ?? {};
  const movedBack = plan.notices.find((x) => x.code === 'moved_back')?.details.keys;
  return { revision: r.revision, runId, createdIds: out.createdIds ?? [], slots: out.slots ?? [], steps: plan.steps, warnings: plan.warnings, notices: plan.notices, replaced: removable.length, protected: protectedIds, removed: removedSlots.map((s) => s.key), movedBack: Array.isArray(movedBack) ? movedBack as string[] : [], alternatives: plan.alternatives };
}
/**
 * The template of a run (404 when the catalogue has no such template; 409 needs_capability for a model-gated one). Exported for music
 * fit. An own template is found only with `own` (ownLookupFor); without it an own run answers the C10 404.
 */
export const templateOfRun = (run: RecipeRun, own?: OwnLookup): TemplateDef => templateOf(run.recipeId.slice('template:'.length), own);
/** Whether this machine can draw the template's graphic elements (409 needs_capability when it needs them and cannot). */
export const templateElements = elementsFor;
/** The procedural media of a plan, made now (music fit makes the music of a template regeneration through it). */
export const makeTemplateAssets = makeAssets;
/** The ONE apply_template step of a regeneration. */
export function templateRegenerationOp(runId: string, def: TemplateDef, plan: TemplatePlan, assets: { key: string; asset: Omit<Asset, 'id'>; analysis?: KnownGrid }[], removable: readonly string[], protectedIds: readonly string[], keepSlots: readonly SlotRecord[]) {
  return { op: 'apply_template', args: { runId, templateId: def.id, templateVersion: def.version, params: plan.params, steps: plan.steps, ...(assets.length ? { assets } : {}), removeClipIds: removable, keepIds: protectedIds, keepSlots, ops: plan.ops, slots: plan.slots, recordRanges: true } };
}
/**
 * What a regeneration of a template run would do, without making or committing anything (regenerateTemplateFor's planning, and the
 * music fit's): the plan against the document without the untouched clips, what is kept and removed. Throws ApiError as
 * regenerateTemplateFor does (template_blocked for a kept picture off its slot, or a blocked plan).
 */
export function templateRegeneration(doc: ProjectDocument, run: RecipeRun, def: TemplateDef, newParams: Record<string, unknown> | undefined, options: RegenerateOptions, elementsAvailable: boolean) {
  const p = { doc };
  const live = run.createdIds.filter((id) => !!findClip(p.doc, id));
  // a run that recorded no places (made before run.ranges): they are worked out from its own plan, when that can still be made
  const older = run.ranges ? {} : templateRunPlaces(p.doc, run, def, live, elementsAvailable);
  const { protectedIds, movedBack: movedIds } = runHandEdits(p.doc, run, live, older.ranges);
  const removable = live.filter((id) => !protectedIds.includes(id));
  const movedKeys = movedBackKeys(p.doc, run.slots ?? [], movedIds);
  const keptSlots = (run.slots ?? []).filter((s) => protectedIds.includes(s.clipId));
  const removedSlots = options.restoreRemoved ? [] : removedByHand(p.doc, run.slots ?? []);
  const keepSlots = [...keptSlots, ...removedSlots];
  // Plan against the document as it will be once the untouched clips are gone; `at` and the other parameters come from the run.
  const without = withoutClips(p.doc, removable);
  const { templateVersion: _v, ...previous } = run.params;
  const params = { ...previous, ...(newParams as Record<string, unknown> | undefined) };
  const plan = wrap(() => planTemplate(without, def, params, { keepKeys: keptSlots.map((s) => s.key), removedKeys: removedSlots.map((s) => s.key), movedKeys, elementsAvailable }));
  refuseMovedKeptPictures(p.doc, plan, keptSlots, run.params, options.restoreRemoved === true, older.why);
  refuseBlocked(plan);
  return { plan, removable, protectedIds, keepSlots, removedSlots };
}
