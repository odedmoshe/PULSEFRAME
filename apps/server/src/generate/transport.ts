/**
 * The network edge of «יצירה» (wave 8 generate; contract.ts GenerateTransport). BUILDER W2 owns this file. Until W2 builds it, send and
 * fetchOutput refuse with generate_not_built BEFORE opening any connection (nothing is sent; the job releases its rows).
 *
 * What W2 builds (verify C4, C6; contract.ts GenerateTransport header): safeOpen(built.url, { method: 'POST', headers: { ...built.headers,
 * [d.auth.keyHeader]: key }, body, allowHosts: d.apiHosts, secretHeaders: [d.auth.keyHeader], signal, policy, userAgent:
 * 'PULSEFRAME-Studio' }), readCapped(body, GEN_LIMITS.maxAnswerBytes); the FetchRefusal codes mapped to sent / lost exactly as the header
 * says (listen for the request's 'finish' to know a body was written); fetchOutput through the floor only. Never a key in a URL.
 */
import { generateError, type GenerateTransport } from './contract.ts';

/** True once W2 has built the transport. */
export const GENERATE_TRANSPORT_BUILT: boolean = false;

export function createGenerateTransport(): GenerateTransport {
  return {
    send: async () => { throw generateError('notBuilt'); },
    fetchOutput: async () => { throw generateError('notBuilt'); },
  };
}
