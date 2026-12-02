/**
 * The skills runtime (wave 8 skills; contract.ts SkillsRuntime). BUILDER W2 (opus) owns this file after the pre-pass, with store.ts
 * (the file store) and any other new file in this folder except contract.ts. Until built it answers 501 skills_not_built.
 */
import { notBuiltSkillsRuntime, type SkillsDeps, type SkillsRuntime } from './contract.ts';

/** True once W2 has built the runtime and the store. */
export const SKILLS_SERVER_BUILT: boolean = false;

/** The runtime REST and MCP share (stateless over the file store: one per caller is fine). */
export function createSkillsRuntime(deps: SkillsDeps): SkillsRuntime {
  void deps;
  return notBuiltSkillsRuntime;
}
