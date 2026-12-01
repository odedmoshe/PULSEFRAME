/** Shared shapes of the built-in recipes (engines/recipes/index.ts expands them). */
import type { EngineRecipeInfo, EngineRunRequest } from '@pulseframe/core';

/** What the expansion reads from the project: the sequence's frame and rate, and the project's files. */
export interface RecipeContext {
  width: number; height: number; fps: { num: number; den: number };
  asset(id: string): { kind: string; video?: unknown; audio?: unknown } | undefined;
}
export interface RecipeExpansion { request: EngineRunRequest; recipe: { id: string; version: number }; problems: string[] }

export interface RecipeDef extends Omit<EngineRecipeInfo, 'request'> {
  template: EngineRunRequest;
  /** the text input (its name and ext), when the recipe has one */
  text?: { name: string; ext: string };
  /** derived markers of this recipe */
  derive?(text: string | undefined, ctx: RecipeContext, problems: string[]): Record<string, string>;
}

/** The end of the last `Dialogue:` line of an ASS file (H:MM:SS.CC), in centiseconds; null when it has none. */
export function assLastEndCentiseconds(text: string): number | null {
  let last: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^Dialogue:\s*[^,]*,\s*(\d+):(\d{2}):(\d{2})[.](\d{2})\s*,\s*(\d+):(\d{2}):(\d{2})[.](\d{2})\s*,/.exec(line);
    if (!m) continue;
    const end = ((Number(m[5]) * 60 + Number(m[6])) * 60 + Number(m[7])) * 100 + Number(m[8]);
    if (last === null || end > last) last = end;
  }
  return last;
}
/** Whole frames at `fps` that cover `cs` centiseconds (rounded up, exact integer arithmetic). */
export const framesCovering = (cs: number, fps: { num: number; den: number }) => Math.ceil((cs * fps.num) / (100 * fps.den));

