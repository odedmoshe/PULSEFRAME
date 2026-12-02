/**
 * The loop's tool view (wave 8 autonomy Part 2; plan §2.2 corrected by the verifier). LEAD PRE-PASS, complete as data: which MCP
 * tools the model sees by default (the `planner` set), and the loop's OWN tools (update_plan, wait_for_job, finish), which are
 * answered by the loop itself and are never MCP tools. W1 owns this file after the pre-pass (it may add planner names that exist).
 *
 * The planner set is read against the tools the MCP server actually registers (tools/list through serveAs): a name that is not
 * registered in this build (Part 1's planned tools before they land) is simply left out, never faked. `apply_transaction` carries
 * every public op; `describe_ops` gives their schemas on demand; the system prompt lists the ops one line each (listOps()).
 * Text from media, transcripts and file names is data, not instructions (the MCP server's own instruction, repeated in the prompt).
 */
import { z } from 'zod';
import { AGENT_LIMITS, AgentPlanSchema } from '@pulseframe/core';

/** The planner tools that only read (lead decision 4: a run READS any project its credential may read; it EDITS only its own). */
export const READING_TOOLS = [
  'get_summary', 'get_timeline', 'list_sequences', 'describe_moment', 'render_contact_sheet', 'render_frame', 'get_transcript',
  'find_text', 'find_in_footage', 'find_silences', 'find_filler_words', 'find_short_candidates', 'get_analysis', 'preflight',
  'measure_loudness', 'list_catalog', 'list_capabilities', 'estimate_capability', 'get_job', 'get_speech_status', 'get_controls', 'plan_export',
] as const;
export const PLANNER_TOOLS = [
  ...READING_TOOLS,
  // acting
  'apply_transaction', 'describe_ops', 'undo', 'plan_shorts', 'make_shorts', 'plan_template', 'apply_template', 'plan_recipe', 'apply_recipe',
  'transcribe_asset', 'translate_captions', 'analyze_asset', 'run_capability', 'export_project', 'export_batch', 'cancel_job',
  // Part 1 (verifier C3): present once wt/auto-p1 lands; left out until registered
  'start_model_download', 'install_speech_engine', 'list_versions', 'save_version', 'restore_version',
] as const;

/**
 * May this call name another project than the run's? Reading tools (the list above, or any tool the editor marks readOnlyHint)
 * may: the editor's own read checks for the run's credential apply as for any agent. Acting tools may not: «ביטול הכול» covers
 * one project (a fact, not a policy), so the run edits only its own (lead decision 4).
 */
export function mayNameOtherProject(name: string, annotations: unknown): boolean {
  if ((READING_TOOLS as readonly string[]).includes(name)) return true;
  return !!annotations && typeof annotations === 'object' && (annotations as { readOnlyHint?: unknown }).readOnlyHint === true;
}

/**
 * The CORE list the model is given by default (owner's report of 2026-12-01, row 1: every tool's definition was sent on every
 * step). Every other registered tool stays available: `find_tools` names and describes them, `call_tool` runs one by name. The
 * list is fixed for a run, so the cached prefix (tools render first) never changes mid-run. Music and sound are core (row 9).
 */
export const CORE_TOOLS = [
  'get_summary', 'get_timeline', 'describe_ops', 'apply_transaction', 'undo', 'render_contact_sheet', 'render_frame', 'get_transcript',
  'list_catalog', 'add_builtin_music', 'add_sound_effect', 'export_project', 'get_job',
] as const;
/** Pictures: the core tools a model without vision is not given (it is told why in the prompt). */
export const PICTURE_TOOLS = ['render_frame', 'render_contact_sheet'] as const;
/** MCP tools a run never calls (a run starting runs, or undoing other actors through the run surface). */
export const NOT_FOR_RUNS = ['start_agent_run', 'get_agent_run', 'undo_actor_since'] as const;

/** render_frame arguments the loop adds when the model leaves them out (C11; smaller since 2026-12-01: ≈180 picture tokens at 1920 wide). */
export function defaultFrameScale(outputWidth: number): 1 | 0.5 | 0.25 { return outputWidth > 1280 ? AGENT_LIMITS.frameScaleOver1280 : outputWidth > 640 ? 0.5 : 1; }

// ---------- the loop's own tools ----------
export const UpdatePlanInput = z.object({ steps: AgentPlanSchema.describe('The whole plan, in order; send it again whenever a step changes status') }).strict();
export const WaitForJobInput = z.object({ projectId: z.string(), jobId: z.string(), timeoutSeconds: z.number().int().min(1).max(AGENT_LIMITS.waitForJobMaxSeconds).optional() }).strict();
export const FinishInput = z.object({ summary: z.string().min(1).max(AGENT_LIMITS.finishSummaryChars).describe('What was done, what was not and why, in the language of the goal'), outcome: z.enum(['done', 'partial', 'blocked']) }).strict();
export const FindToolsInput = z.object({
  query: z.string().max(200).optional().describe('Words for what you want to do (for example "music", "captions", "stock sound", "shorts"); empty lists every tool by name'),
  names: z.array(z.string().max(128)).max(8).optional().describe('Tool names to describe in full (their input schema), before call_tool'),
}).strict();
export const CallToolInput = z.object({ name: z.string().min(1).max(128).describe('A tool name from find_tools'), arguments: z.record(z.string(), z.unknown()).default({}).describe('Its arguments as find_tools described them (projectId is filled in)') }).strict();
export const ReadMoreInput = z.object({
  callId: z.string().min(1).max(128).describe('The id of the call whose answer was shortened'),
  path: z.string().max(200).optional().describe('A dot path into a JSON answer, for example "music" or "effects.3"'),
  offset: z.number().int().min(0).optional().describe('Characters to skip (the shortened line says where it stopped)'),
}).strict();
export const LOOP_TOOLS = {
  find_tools: { description: 'Find editor tools that are not in your list: by words (name and first line of each match) or by names (the full description and input schema). Run one with call_tool. Does not count as a step of its own.', input: FindToolsInput },
  call_tool: { description: 'Run any editor tool by name (one find_tools found), with its arguments. It acts exactly as if the tool were in your list.', input: CallToolInput },
  read_more: { description: `Read more of a tool answer that was shortened (answers are cut at ${AGENT_LIMITS.toolAnswerChars} characters and older answers to a line): a slice from offset, or one part of a JSON answer by path.`, input: ReadMoreInput },
  update_plan: { description: 'Write or rewrite your plan: a numbered list the owner sees as «תוכנית». Call it before your first acting step and whenever a step starts, finishes or fails.', input: UpdatePlanInput },
  wait_for_job: { description: `Wait until a job (export, transcription, analysis, capability, download) finishes or ${AGENT_LIMITS.waitForJobMaxSeconds} s pass; returns its status, stage and result like get_job. Does not count as a step.`, input: WaitForJobInput },
  finish: { description: 'End the run with a summary for the owner. Call it when the goal is done, or when it cannot be done here (say what is missing and the next step).', input: FinishInput },
} as const;
export type LoopToolName = keyof typeof LOOP_TOOLS;
export const LOOP_TOOL_NAMES = Object.keys(LOOP_TOOLS) as LoopToolName[];

/** The loop's tools as the adapters take them (JSON Schema). */
export function loopToolSpecs(): { name: string; description: string; inputSchema: Record<string, unknown> }[] {
  return LOOP_TOOL_NAMES.map((name) => ({ name, description: LOOP_TOOLS[name].description, inputSchema: z.toJSONSchema(LOOP_TOOLS[name].input) as Record<string, unknown> }));
}
/** The planner set narrowed to what this build registers (names from MCP tools/list), in PLANNER_TOOLS order, then the loop's own. */
export function plannerToolNames(registered: Iterable<string>): string[] {
  const have = new Set(registered);
  return [...PLANNER_TOOLS.filter((t) => have.has(t)), ...LOOP_TOOL_NAMES];
}
/**
 * The core list a run's model is given (registered tools only, CORE_TOOLS order; no picture tools without vision), then `extra` (the
 * loop passes ['run_skill'] when ≥ 1 saved skill is available at loop() start, wave 8 skills C5; none: the list is as before), then
 * the loop's own.
 */
export function coreToolNames(registered: Iterable<string>, vision: boolean, extra: readonly string[] = []): string[] {
  const have = new Set(registered);
  const core = CORE_TOOLS.filter((t) => have.has(t) && (vision || !(PICTURE_TOOLS as readonly string[]).includes(t)));
  return [...core, ...extra.filter((t) => have.has(t) && !(core as string[]).includes(t)), ...LOOP_TOOL_NAMES];
}
