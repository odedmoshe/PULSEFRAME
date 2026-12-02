/**
 * The Gemini picture adapter (wave 8 `generate`). BUILDER W2 owns this file. Until W2 builds it, build and parse throw
 * GenAdapterNotBuilt (the job ends generate_not_built and NOTHING is sent: build runs before any reservation is sent).
 *
 * What W2 builds (generate-plan §3.7 as corrected by verify C4, C5, C12, C13; adapter.ts header):
 * - read Gemini's own documentation at build time for picture-from-words and still-edit (endpoint on generativelanguage.googleapis.com,
 *   the key header, the request body with the words and, for image-edit, the picture inline; the answer's picture parts, finish
 *   reasons and safety answers); write each shape with its URL and read date in this header as "from documentation, not verified";
 * - build(req): the exact body; attachments = the input picture's {assetId, what: 'picture', sha256, bytes, w, h, mimeType} (C5);
 *   `requests` = candidates when the model has no native candidate count (one ledger row per request);
 * - parse: picture parts → {inline}; a 200 with no picture → refused with the provider's code and text (never retried); 401/403 →
 *   provider_unauthorized, 429 → provider_rate_limited, quota/billing → provider_no_credit; anything else unknown → answer_unreadable.
 * The labelled double: packages/evals/src/doubles/generate/gemini.ts (W2), with the same shapes and the header line
 * "from documentation <URL, date>, not verified".
 */
import { GEMINI_GENERATOR } from './catalog.ts';
import { GenAdapterNotBuilt, type GeneratorAdapter } from './adapter.ts';

/** True once W2 has built the adapter (the runtime and the proof read it). */
export const GEMINI_ADAPTER_BUILT: boolean = false;

export function createGeminiAdapter(): GeneratorAdapter {
  return {
    descriptor: GEMINI_GENERATOR,
    ready: (keySet) => (!GEMINI_ADAPTER_BUILT ? { ok: false, state: 'not_built' } : keySet ? { ok: true } : { ok: false, state: 'not_connected' }),
    build: () => { throw new GenAdapterNotBuilt('gemini.build'); },
    parse: () => { throw new GenAdapterNotBuilt('gemini.parse'); },
  };
}
