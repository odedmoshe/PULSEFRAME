/**
 * The built-in recipes of «מנועים» (wave 8 engines, round 1; engines-plan §3.5, decisions «engines»): a recipe is a run request with a
 * few fields, expanded by the server into an EngineRunRequest (core engineContract.ts) and recorded on the result (`provenance.engine.
 * recipe`: id, version and the values), so «עריכה ויצירה מחדש» shows the fields again. General defaults, not one niche.
 *
 * Template markers (in `script` and `args`; GET /api/v1/engines/recipes shows the templates):
 * - `{value:<key>}` a field's value, after its check (a colour `#RRGGBB` becomes FFmpeg's `0xRRGGBB`; a number is checked against its range);
 * - `{frames:<input>}` the length of a text input in whole frames of the sequence rate (the ASS recipe: the end of its last Dialogue line, rounded up);
 * - in a GRAPH script only, `{w}` `{h}` `{fps}` of `then.sequenceId ?? mainSequenceId` (the runner substitutes them in argv only, C9).
 * `{in:…}` `{out:…}` and the argv `{w}`… are left for the runner's substituteArgs.
 */
import { findFont, type EngineInput, type EngineRecipeInfo, type EngineRecipeRunRequest, type EngineRunRequest } from '@pulseframe/core';

import { assLastEndCentiseconds, framesCovering, type RecipeContext, type RecipeDef, type RecipeExpansion } from './types.ts';
import { WAVEFORM_RECIPE } from './waveform.ts';
import { ASS_RECIPE } from './ass.ts';
import { DENOISE_RECIPE } from './denoise.ts';

export { assLastEndCentiseconds, framesCovering, type RecipeContext, type RecipeExpansion };
const COLOUR_RE = /^#[0-9A-Fa-f]{6}$/;
const NUMBER_RE = /^\d{1,6}(?:\.\d{1,3})?$/;

const RECIPES: readonly RecipeDef[] = [WAVEFORM_RECIPE, ASS_RECIPE, DENOISE_RECIPE];

/** GET /api/v1/engines/recipes: each recipe with the template it expands to. */
export const ENGINE_RECIPES: EngineRecipeInfo[] = RECIPES.map(({ template, text: _t, derive: _d, ...info }) => ({ ...info, request: template }));
export const engineRecipe = (id: string) => RECIPES.find((r) => r.id === id);

/**
 * Expand a recipe request against the project. Returns null for an unknown recipe (the route answers 404 engine_unknown_recipe); every
 * other fact is a problem in words (the route answers 422 engine_bad_request with details.problems) and nothing runs.
 */
export function expandRecipe(body: EngineRecipeRunRequest, ctx: RecipeContext): RecipeExpansion | null {
  const def = engineRecipe(body.recipe.id);
  if (!def) return null;
  const problems: string[] = [];
  const values: Record<string, string> = {};
  const marks: Record<string, string> = {};
  for (const k of Object.keys(body.recipe.values)) if (!def.fields.some((f) => f.key === k)) problems.push(`the recipe ${def.id} has no field ${k}`);
  for (const f of def.fields) {
    const v = (body.recipe.values[f.key] ?? f.default).trim();
    values[f.key] = v;
    if (f.kind === 'colour') {
      if (!COLOUR_RE.test(v)) problems.push(`the field ${f.key} needs a colour as #RRGGBB, not ${JSON.stringify(v)}`);
      marks[`value:${f.key}`] = `0x${v.slice(1).toUpperCase()}`;
    } else if (f.kind === 'number') {
      const n = Number(v);
      if (!NUMBER_RE.test(v) || (f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) problems.push(`the field ${f.key} needs a number from ${f.min} to ${f.max}, not ${JSON.stringify(v)}`);
      marks[`value:${f.key}`] = f.key === 'height' ? String(Math.max(2, Math.round(n / 2) * 2)) : v;
    } else {
      if (f.key === 'font' && !findFont(v)) problems.push(`the font ${JSON.stringify(v)} is not in the catalogue (engine_unknown_input); use a family from list_catalog`);
      marks[`value:${f.key}`] = v;
    }
  }
  const given = body.inputs ?? {};
  for (const n of Object.keys(given)) if (!def.inputs.some((i) => i.name === n && i.kind !== 'text')) problems.push(`the recipe ${def.id} has no file input ${n}`);
  for (const i of def.inputs) {
    if (i.kind === 'text') continue;
    const id = given[i.name]?.assetId;
    if (id === undefined) { problems.push(`the recipe ${def.id} needs the file input ${i.name} (${i.kind})`); continue; }
    const a = ctx.asset(id);
    if (!a) problems.push(`the input ${i.name} names ${id}, which is not a file of this project (engine_unknown_input)`);
    else if (i.kind === 'audio' && !a.audio) problems.push(`the input ${i.name} needs a file with sound; ${id} has none`);
    else if (i.kind === 'video' && !a.video) problems.push(`the input ${i.name} needs a video file; ${id} is ${a.kind}`);
    marks[`input:${i.name}`] = id;
  }
  if (def.text && body.text === undefined) problems.push(`the recipe ${def.id} needs its text (the ${def.text.ext.toUpperCase()} file) in "text"`);
  if (!def.text && body.text !== undefined) problems.push(`the recipe ${def.id} takes no text`);
  Object.assign(marks, def.derive?.(body.text, ctx, problems) ?? {});
  marks['w'] = String(ctx.width); marks['h'] = String(ctx.height); marks['fps'] = `${ctx.fps.num}/${ctx.fps.den}`;

  const fill = (s: string, graph: boolean) => s.replace(/\{([a-z]+(?::[a-z0-9_]+)?)\}/g, (all, key: string) => {
    if (!graph && (key === 'w' || key === 'h' || key === 'fps')) return all;
    return Object.hasOwn(marks, key) ? marks[key]! : all;
  });
  const t = def.template;
  const graph = t.mode === 'graph';
  const inputs: Record<string, EngineInput> = {};
  for (const [n, inp] of Object.entries(t.inputs ?? {})) {
    if ('assetId' in inp) inputs[n] = { assetId: fill(inp.assetId, false) };
    else if ('text' in inp) inputs[n] = { text: body.text ?? '', ext: inp.ext };
    else inputs[n] = { font: fill(inp.font, false) };
  }
  const outputs = t.outputs.map((o) => {
    if (o.expect?.frames === undefined) return o;
    const frames = Number(marks['frames:subs'] ?? '1');
    return { ...o, expect: { ...o.expect, frames } };
  });
  const request: EngineRunRequest = {
    engine: t.engine, mode: t.mode, name: body.name ?? t.name,
    ...(t.script !== undefined ? { script: fill(t.script, graph) } : {}),
    ...(t.args !== undefined ? { args: t.args.map((a) => fill(a, false)) } : {}),
    inputs, outputs,
    recipe: { id: def.id, values },
    ...(body.seconds !== undefined ? { seconds: body.seconds } : {}),
    ...(t.primary ? { primary: t.primary } : {}),
    ...(body.then ? { then: body.then } : {}),
  };
  return { request, recipe: { id: def.id, version: def.version }, problems };
}
