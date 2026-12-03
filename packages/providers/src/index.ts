import { BUILTIN_CAPABILITIES } from './builtin.ts';
import type { CapabilityDescriptor } from './descriptor.ts';
import { LOCAL_TOOLS } from './local-registry.ts';

export * from './descriptor.ts';
export * from './import.ts';
export * from './contract.ts';
export * from './comfy.ts';
export * from './builtin.ts';
export * from './aiPins.ts';
// the command bar's language-model path (ADR-0027): provider-neutral types and the chat descriptor, outside DescriptorSchema
export * from './chat.ts';
export { LOCAL_TOOLS } from './local-registry.ts';
/** One registry (ADR-0017): ComfyUI descriptors and local tools, dispatched by `provider`. */
export const ALL_CAPABILITIES: CapabilityDescriptor[] = [...BUILTIN_CAPABILITIES, ...LOCAL_TOOLS];
// the LOCAL language assistant (wave 7 assistant track): loopback-only model path, its own descriptor and prompt pin
export * from './localChat.ts';
// the in-editor agent «סוכן» (wave 8 autonomy Part 2): adapter interface, the two wire families, presets, the model table (data), the labelled scripted double
export * from './agentModel.ts';
export * from './agentModels.ts';
export * from './agentScripted.ts';
export * from './agentCost.ts';
export * from './agentOutput.ts';
// stock sources «מאגר» (wave 8 sources): descriptors as data, the User-Agent rule, and the pure mappings of the services' answers (W2)
export * from './connectors/sources.ts';
export * from './connectors/map.ts';
export * from './connectors/destinations.ts';
// «מנועים» (wave 8 engines): the engine registry (lead pre-pass)
export * from './engines.ts';
// «יצירה» (wave 8 generate): generator descriptors as data, the adapter interface, the Gemini adapter (W2)
export * from './generate/index.ts';
