/**
 * The generator catalog (wave 8 `generate`; decisions «generate»: ONE cloud adapter in version 1). LEAD-OWNED data, every price and
 * term with its source and read date. Nothing here was tried against the service: `wireStatus: 'documented-unverified'` (C13). W2
 * reads the provider's own documentation at build time and may correct `apiHosts`, `auth.keyHeader`, `sizes` and `candidates.native`
 * here, with the URL and read date in a comment, and says so in its report (the lead re-reads the row).
 *
 * Prices are code; the owner can override a row's price (W1: `generate-prices.json`, backed up, like agent-models.json — verify
 * "Minor"), and every card prints the read date with the 30-day stale line (core priceStale).
 */
import type { GeneratorDescriptor, GenTermRow } from './descriptor.ts';

const RADAR = 'docs/design/TOOL_RADAR_AI_2026-11-26.md §3 (ai.google.dev pricing, read 2026-11-26)';
const TERMS_PAGE = 'https://ai.google.dev/gemini-api/terms (providers-research.md §4.7, read 2026-11-26)';

export const GEMINI_TERMS: readonly GenTermRow[] = [
  { id: 'gemini.paid_no_training', verify: false, source: TERMS_PAGE, readAt: '2026-11-26', text: 'When you use Paid Services, including, for example, the paid quota of the Gemini API, Google doesn\'t use your prompts (including associated system instructions, cached content, and files such as images, videos, or documents) or responses to improve our products' },
  { id: 'gemini.free_trains', verify: false, source: TERMS_PAGE, readAt: '2026-11-26', text: 'When you use Unpaid Services, including, for example, Google AI Studio and the unpaid quota on Gemini API, Google uses the content you submit to the Services and any generated responses to provide, improve, and develop Google products ... human reviewers may read, annotate, and process your API input and output.' },
  { id: 'gemini.synthid', verify: false, source: RADAR, readAt: '2026-11-26', text: 'SynthID on Google output' },
  { id: 'gemini.output_ownership', verify: true, source: 'not read in the repository', readAt: '2026-12-02', text: 'Who owns a generated picture' },
  { id: 'gemini.recognisable_people', verify: true, source: 'not read in the repository', readAt: '2026-12-02', text: 'Whether pictures of recognisable people are refused for an edit' },
  { id: 'youtube.ai_disclosure', verify: false, source: 'https://support.google.com/youtube/answer/14328491 (TOOL_RADAR_AI §3)', readAt: '2026-11-26', text: 'YouTube asks creators to disclose realistic content made or altered with AI' },
];

export const GEMINI_GENERATOR: GeneratorDescriptor = {
  id: 'gemini', version: 1,
  name: { he: 'Google Gemini', en: 'Google Gemini' }, home: 'https://ai.google.dev/',
  where: 'cloud',
  // keyHeader `x-goog-api-key` and apiHosts: from documentation, not verified — providers-research.md §4.2/§4.3
  // (https://ai.google.dev/gemini-api/docs/function-calling.md.txt, read 2026-11-26; W2 re-read the record 2026-12-02, unchanged).
  // sizes and candidates.native below: unchanged by W2 (the repository records no image-generation page; laptop row G1)
  auth: { kind: 'key', keyHeader: 'x-goog-api-key', signupUrl: 'https://aistudio.google.com/apikey', sharesAgentKey: 'gemini' },
  apiHosts: ['generativelanguage.googleapis.com'],
  // Gemini returns its pictures inline (inlineData, gemini.ts parse): no output is fetched by URL
  outputHosts: [],
  models: [
    {
      id: 'gemini-3.1-flash-image', label: 'Nano Banana 2 (gemini-3.1-flash-image)', tasks: ['image', 'image-edit'],
      price: {
        '2K': { unit: 'image', usd: 0.0504, readAt: '2026-11-26', source: RADAR, confirmed: false, note: 'about USD 0.0504 at 2K' },
        '4K': { unit: 'image', usd: 0.113, readAt: '2026-11-26', source: RADAR, confirmed: false, note: 'about USD 0.113 at 4K' },
      },
      // to verify (W2): the sizes the model takes and how many candidates one request can return
      sizes: ['2048x2048', '2048x1152', '1152x2048'],
      limits: { maxPromptChars: 4000, candidates: { max: 4, native: false }, inputImage: true },
      watermark: 'synthid',
    },
  ],
  cancel: 'abort-request', billingOnCancel: 'unknown',
  terms: [...GEMINI_TERMS],
  wireStatus: 'documented-unverified',
};
/** Version 1: one cloud service. */
export const GENERATORS: readonly GeneratorDescriptor[] = [GEMINI_GENERATOR];
export const generatorById = (id: string): GeneratorDescriptor | null => GENERATORS.find((g) => g.id === id) ?? null;
/** The price variant of a size: 4K for a long side above 2048, else 2K (the radar's two figures); null when the row has no such variant. */
export function priceVariantFor(size: string): '2K' | '4K' {
  const [w, h] = size.split('x').map(Number);
  return Math.max(w ?? 0, h ?? 0) > 2048 ? '4K' : '2K';
}
