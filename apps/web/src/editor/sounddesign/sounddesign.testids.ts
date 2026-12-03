/**
 * Fixed data-testids of «הצעות סאונד» (wave 8 sounddesign), shared by the interface (W3) and the proof (sounddesign-proof.ts D13 and
 * the a11y states the lead adds at integration). Lead contract: W3 puts exactly these on the elements named here.
 */
export const SOUND_DESIGN_TESTIDS = {
  /** the card: the first <Section id="sound-design"> of SoundPanel (mounted only once SOUND_DESIGN_UI_BUILT); its found-count line and the method line */
  card: 'sounddesign-card', found: 'sounddesign-found', method: 'sounddesign-method', notBuilt: 'sounddesign-not-built',
  /** «עשרת הצלילים»: the strip, one tile per sound (`sounddesign-tile-<sfxId>`) with ▶, «טוב», «לא טוב»; the link «לתא הבדיקה» */
  strip: 'sounddesign-strip', tile: (sfxId: string) => `sounddesign-tile-${sfxId}`, tilePlay: (sfxId: string) => `sounddesign-tile-play-${sfxId}`,
  tileGood: (sfxId: string) => `sounddesign-tile-good-${sfxId}`, tileBad: (sfxId: string) => `sounddesign-tile-bad-${sfxId}`, toBooth: 'sounddesign-to-booth',
  /** the list: one row per suggestion (`sounddesign-row-<key>`, data-key, data-default) with its checkbox, ▶ listen in place, «החליפו», the −6 dB step, «לא כאן» */
  list: 'sounddesign-list', row: (key: string) => `sounddesign-row-${key}`, rowTick: (key: string) => `sounddesign-tick-${key}`, rowListen: (key: string) => `sounddesign-listen-${key}`,
  rowReplace: (key: string) => `sounddesign-replace-${key}`, rowLevel: (key: string) => `sounddesign-level-${key}`, rowNotHere: (key: string) => `sounddesign-nothere-${key}`,
  /** «הוסרו ביד (n)» with «הציעו שוב», the kept rows (edited / cue-gone) and «בחרו את כל אלה» */
  removed: 'sounddesign-removed', offerAgain: (key: string) => `sounddesign-offer-again-${key}`, kept: 'sounddesign-kept', selectCueGone: 'sounddesign-select-cue-gone',
  /** the footer: «קבלו הכול (n)», the not-heard-in-film line, the no-limiter line with its jump, the speech lines, the open-mode unheard line */
  acceptAll: 'sounddesign-accept-all', notHeardInFilm: 'sounddesign-not-heard-in-film', limiterMissing: 'sounddesign-limiter-missing', toLimiter: 'sounddesign-to-limiter',
  speech: 'sounddesign-speech', unheardLine: 'sounddesign-unheard-line', error: 'sounddesign-error',
  /** the timeline lane beside RenderCacheLane (only if W3 has room; SoundSuggestionLane returns null otherwise) and its chips */
  lane: 'sounddesign-lane', chip: (key: string) => `sounddesign-chip-${key}`,
} as const;
