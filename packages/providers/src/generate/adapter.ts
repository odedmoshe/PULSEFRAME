/**
 * The generator adapter interface (wave 8 `generate`, plan §3.7 with verify C4, C5, C6, C12, C13). LEAD PRE-PASS, frozen. Not the
 * ComfyUI-shaped ProviderAdapter (contract.ts: graph, stage, node readiness), correctly not reused.
 *
 * - build(req) is PURE and makes no call: it returns the exact request (method, url on one of the descriptor's apiHosts, headers
 *   WITHOUT the key, body) and the attachments list — every byte array of the owner's media the body carries, with its sha256 (C5).
 *   The job stores the attachments after build and before send; «מה נשלח», the open-warnings row and the record are rendered from them.
 * - The key is added by the server's transport in the descriptor's `auth.keyHeader` (never `?key=`), passed per call, never kept in
 *   the adapter, never in a job row; the transport strips that header on a cross-host redirect (SafeOpenOptions.secretHeaders, C4).
 * - parse(answer) reads the service's answer NARROWLY: an unknown field shape is `answer_unreadable` (labelled), never a guess; a 200
 *   with no picture (finish reason / safety) is `refused` with the provider's own code and text, never retried (C13).
 * - outputs are `{inline}` (base64 in the JSON body, to verify for Gemini) or `{url}` (a file to fetch through the address floor), with
 *   per-task byte caps (core GEN_LIMITS.maxOutputBytes) through readCapped.
 * - The send/answer split (C6) is the server's: link_address_refused / host_not_allowed / link_not_http → nothing sent (released);
 *   header_timeout / stalled / canceled after writing / network → answer_unknown (the amount stays 'unknown'). No automatic retry.
 */
import type { GenAttachment, GeneratorDescriptor, GenTask } from './descriptor.ts';

/** What the job hands the adapter: the owner's words and, for image-edit, the picture's bytes (read by the server from the blob). */
export interface GenRequest {
  task: GenTask; model: string; prompt: string; candidates: number; size: string | null;
  input: { assetId: string; bytes: Uint8Array; mimeType: string; w: number; h: number; sha256: string } | null;
  /** the server's idempotency id of this request (stored before send); sent only where the service documents one */ clientRequestId: string;
}
export interface GenBuiltRequest {
  method: 'POST'; url: string; headers: Record<string, string>; body: string | Uint8Array;
  /** C5: what of the owner's media the body carries; [] for words only */ attachments: GenAttachment[];
  /** how many provider requests this is (a service without native candidates is called once per candidate: n ledger rows) */ requests: number;
}
export type GenRemoteOutput =
  | { kind: 'inline'; mimeType: string; base64: string }
  | { kind: 'url'; mimeType: string | null; url: string };
export interface GenUsage { /** the service's own count in the price unit, when it reports one */ units: number | null; providerRequestId: string | null }
export type GenParsed =
  | { state: 'done'; outputs: GenRemoteOutput[]; usage: GenUsage }
  | { state: 'refused'; providerCode: string; providerText: string }
  | { state: 'failed'; code: 'provider_unauthorized' | 'provider_no_credit' | 'provider_rate_limited' | 'provider_unavailable' | 'bad_request' | 'answer_unreadable'; providerText?: string };

export interface GeneratorAdapter {
  readonly descriptor: GeneratorDescriptor;
  /** no network call: is a key there (the server passes keySet), is the model one of the descriptor's? */
  ready(keySet: boolean): { ok: true } | { ok: false; state: 'not_connected' | 'not_built' };
  build(req: GenRequest): GenBuiltRequest;
  /** the HTTP status and the body of the answer (read capped by the server) → the outcome */
  parse(status: number, body: Uint8Array, headers: Record<string, string | string[] | undefined>): GenParsed;
}

/** Thrown by an adapter function W2 has not written yet (the job ends generate_not_built; nothing is sent). */
export class GenAdapterNotBuilt extends Error {
  constructor(readonly fn: string) { super(`${fn} is not built in this version yet`); }
}
