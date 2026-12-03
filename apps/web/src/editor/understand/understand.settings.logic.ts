/** Pure helpers of Settings › «מה יש בקליפ»: which models the describer can be, by what the agent api says. */
import type { AgentModelRowView, AgentProviderView, DescriberState, UnderstandDescriberChoice } from '@pulseframe/core';

export { setupLineKey } from './understand.logic.ts';
export const optionValue = (c: Pick<UnderstandDescriberChoice, 'providerId' | 'model'>): string => `${c.providerId}\u0000${c.model}`;
export interface DescriberOption { choice: UnderstandDescriberChoice; label: string }

/**
 * Connected providers only (a local server, or a cloud one with its key set). A cloud provider offers the model table rows that take
 * pictures; a local server offers the model named in its connection (the table has no rows for local servers). The current choice is
 * always listed, so the box shows what is really set even when it is no longer offered.
 */
export function describerOptions(providers: readonly AgentProviderView[], models: readonly AgentModelRowView[], current: UnderstandDescriberChoice | null): DescriberOption[] {
  const out: DescriberOption[] = [];
  for (const p of providers) {
    if (!p.local && !(p.needsKey ? p.keySet : true)) continue;
    if (p.local) { if (p.model) out.push({ choice: { providerId: p.id, model: p.model }, label: `${p.id} · ${p.model}` }); continue; }
    for (const m of models) if (m.providerId === p.id && m.vision) out.push({ choice: { providerId: p.id, model: m.id }, label: `${p.id} · ${m.label}` });
  }
  if (current && !out.some((o) => optionValue(o.choice) === optionValue(current))) out.push({ choice: current, label: `${current.providerId} · ${current.model}` });
  // the choice that is set keeps its own fields (seeing, frames) in the list
  return out.map((o) => (current && optionValue(o.choice) === optionValue(current) ? { ...o, choice: current } : o));
}
export type { DescriberState };
