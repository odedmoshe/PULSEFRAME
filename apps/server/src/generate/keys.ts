/**
 * Keys of «יצירה» (wave 8 generate; verify C4; decisions «generate» Keys, verify decision 6). LEAD PRE-PASS, COMPLETE.
 *
 * - The key of a service: the owner's stored `generate.<id>` (ConnectorKeyStore, connectors/keys.ts, never backed up) wins; else,
 *   when the descriptor says `sharesAgentKey`, the in-editor agent's stored key of that provider (agent/keys.ts readKey), read-through
 *   and said on the card («משתמש במפתח של הסוכן»). Read per call, never kept, never in a job row.
 * - generateRedactor: every stored connector value ∪ the agent's shared key ∪ the key used for this call, each as typed and URL-encoded
 *   (assistant/credential.ts redact). Every provider text, error, log line and MCP answer passes it before it is stored or answered.
 */
import { generatorKeyId, type GeneratorDescriptor } from '@pulseframe/providers';
import { redact } from '../assistant/credential.ts';
import type { ConnectorKeyId, ConnectorKeyStore } from '../connectors/keys.ts';

export interface AgentKeyReader { readKey(providerId: string): string | null; keyState?(providerId: string): { keySet: boolean; keyAddedAt: string | null } }

export interface GenerateKey { key: string; source: 'generate' | 'agent' }
/** The key a call uses, or null (not connected). */
export function generateKeyFor(d: GeneratorDescriptor, connectors: ConnectorKeyStore, agentKeys: AgentKeyReader | null): GenerateKey | null {
  if (d.auth.kind !== 'key') return null;
  const own = connectors.read(generatorKeyId(d.id) as ConnectorKeyId);
  if (own) return { key: own, source: 'generate' };
  if (d.auth.sharesAgentKey && agentKeys) {
    let shared: string | null = null;
    try { shared = agentKeys.readKey(d.auth.sharesAgentKey); } catch { shared = null; }
    if (shared) return { key: shared, source: 'agent' };
  }
  return null;
}
/** The redactor every provider text passes (C4). `extra` = the key of this call (it may come from neither store, e.g. a test). */
export function generateRedactor(connectors: ConnectorKeyStore, agentKeys: AgentKeyReader | null, sharedProviderIds: readonly string[], extra: readonly (string | null)[] = []): (text: string) => string {
  const base = connectors.redactor();
  const shared = sharedProviderIds.map((id) => { try { return agentKeys?.readKey(id) ?? null; } catch { return null; } });
  const fns = [...shared, ...extra].map((k) => redact(k));
  return (t) => fns.reduce((s, f) => f(s), base(t));
}
