/**
 * Which block the speech-engine card shows under its title (TranscriptPanel AutoTranscribe). Journey audit 2026-12-02: with an
 * imported subtitle file (sentence times only) and no speech engine, the card offered to add word timing ("align") but showed only
 * «מנוע דיבור · לא זמין כאן», with no reason and no next step, while the panel above said to click words that were not there.
 * Now the not-configured case of the align card says why word timing matters and how to get the engine, as the first-run card does.
 */
export type AsrBlock = 'job' | 'run' | 'download' | 'broken' | 'notConfigured' | 'alignNotConfigured' | null;
export function asrBlock(o: { job: boolean; ready: boolean; reason: string | null | undefined; hasModel: boolean; overwrite?: boolean; align?: boolean }): AsrBlock {
  if (o.job) return 'job';
  if (o.ready) return 'run';
  if (o.reason === 'model_missing' && o.hasModel) return 'download';
  if (o.reason === 'engine_not_working') return 'broken';
  if (o.align) return 'alignNotConfigured';
  if (!o.overwrite) return 'notConfigured';
  return null;
}

/** The «תמלול» header's hint: clicking words when the phrases have words, else a line about sentence timing (an imported SRT/VTT). */
export function transcriptHint(segments: readonly { words: readonly unknown[] }[]): 'words' | 'sentences' {
  return segments.some((s) => s.words.length > 0) ? 'words' : 'sentences';
}
