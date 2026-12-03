/**
 * Generator descriptors as DATA (wave 8 `generate`, plan §3.2 with verify C7c, C12, C13; decisions «generate»). No Node API: the server
 * answers them to the web (GET /api/v1/generate). LEAD-OWNED: a change of a row is a lead decision.
 *
 * Adding a service (C12, made nearly true): ONE adapter file (GeneratorAdapter, adapter.ts) + ONE descriptor row (catalog.ts, with its
 * names, terms and prices) + ONE labelled double; the key id is derived (`generate.<id>`, generatorKeyId) and must be listed in the
 * server's CONNECTOR_KEY_IDS (a path segment is never built from free text); `service` in the record is a plain string (core
 * GenerationRecordSchema), so the document schema does not change.
 */
/** Task kinds; equal to core GEN_TASKS (this package does not import core; apps/server/src/generateContracts.test.ts checks it). */
export const GEN_TASK_IDS = ['image', 'image-edit', 'video', 'speech', 'sound'] as const;
export type GenTask = (typeof GEN_TASK_IDS)[number];
/** One byte array of the owner's media a request carries (C5); the same shape as core GenAttachment. */
export interface GenAttachment { assetId: string; at?: { value: string; timescale: number }; what: 'picture' | 'frame' | 'sound'; sha256: string; bytes: number; w?: number; h?: number; mimeType: string }

export interface GenPrice {
  unit: 'image' | 'second' | 'kchar' | 'request';
  /** null = «מחיר לא ידוע»: the request is refused (generate_price_unknown), never invented */ usd: number | null;
  readAt: string; source: string; confirmed: boolean; note?: string;
}
export interface GenModelRow {
  id: string; label: string; tasks: GenTask[];
  /** price per variant (a size, a quality); the key 'default' when there is one price */ price: Record<string, GenPrice>;
  /** picture sizes the request may name ('1024x1024'); the first is the default */ sizes: string[];
  limits: { maxPromptChars: number; candidates: { max: number; native: boolean }; inputImage: boolean };
  watermark: 'synthid' | 'engine' | 'none' | 'unknown';
}
/** One terms line: verbatim with its source and read date, or a `verify` row the card prints as «לבדיקה: …». */
export interface GenTermRow { id: string; text: string; source: string; readAt: string; verify: boolean }
export interface GeneratorDescriptor {
  id: string; version: number; name: { he: string; en: string }; home: string;
  where: 'cloud' | 'this-computer';
  auth:
    | { kind: 'key'; /** the header the key travels in (never in a query string); stripped on a cross-host redirect (C4) */ keyHeader: string; signupUrl: string; /** read-through: the agent's stored key of this provider is used when no generate key is stored (decision 6) */ sharesAgentKey?: string }
    | { kind: 'none' };
  /** exact hosts of the service's API calls (allowHosts of every call, C4) */
  apiHosts: string[];
  /**
   * exact hosts an output given as a URL may be fetched from (allowHosts of every hop, on top of the address floor); any other host is
   * refused before connecting. Empty = the service returns its files inline and a URL output is refused (lead clean-up 2026-12-02).
   */
  outputHosts: string[];
  models: GenModelRow[];
  /** what «ביטול» can do, said on the button */ cancel: 'abort-request' | 'provider-cancel' | 'stop-polling';
  /** may a canceled request still be billed? drives the ledger state on cancel */ billingOnCancel: 'none' | 'unknown';
  terms: GenTermRow[];
  /** honest per adapter (C13): every shape is from documentation until the owner's first successful request on the laptop */
  wireStatus: 'documented-unverified' | 'verified-on-laptop';
}
/** The connector key id of a service (apps/server connectors/keys.ts CONNECTOR_KEY_IDS lists each). */
export const generatorKeyId = (id: string): `generate.${string}` => `generate.${id}`;
