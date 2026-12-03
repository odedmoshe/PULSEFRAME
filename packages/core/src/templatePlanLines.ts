/**
 * The lines of a template plan («מה ייעשה» and «על מה זה מבוסס») as codes with parameters (round 2 V4 of the visual audit, 2026-12-02).
 * The planner (templatePlan.ts, ownTemplatePlan.ts) records each line here; its English text, which the REST and MCP answers have always
 * carried as `steps` / `basis` and which apply_template stores in the history, is made from the line by templateLineEn, so the two never
 * drift. The interface words the same line in its own language: Hebrew in @pulseframe/i18n templatePlanLineHe, as refusals are worded
 * there from the core's English (packages/i18n refusals.ts); English from templateLineEn.
 */

type V = string | number | boolean | null | undefined;
/** A plan line: a code and its parameters (seconds as numbers, names as the person wrote them). */
export interface TemplateLine { code: TemplateLineCode; p: Record<string, V> }

export type TemplateLineCode =
  // steps
  | 'place_slots' | 'camera_moves' | 'no_camera_moves' | 'transitions' | 'elements' | 'looks' | 'elements_above_looks' | 'titles' | 'sounds'
  | 'music_file' | 'music_builtin_exact' | 'music_builtin'
  // basis
  | 'music_unused_file' | 'music_unused_builtin' | 'own_no_music_grid' | 'own_beats' | 'own_beats_fraction' | 'own_frames' | 'slot_media_mismatch'
  | 'transition_left' | 'elements_overlapped' | 'look_no_tag' | 'items_clamped';

export const TEMPLATE_LINE_CODES: readonly TemplateLineCode[] = ['place_slots', 'camera_moves', 'no_camera_moves', 'transitions', 'elements', 'looks', 'elements_above_looks', 'titles', 'sounds', 'music_file', 'music_builtin_exact', 'music_builtin', 'music_unused_file', 'music_unused_builtin', 'own_no_music_grid', 'own_beats', 'own_beats_fraction', 'own_frames', 'slot_media_mismatch', 'transition_left', 'elements_overlapped', 'look_no_tag', 'items_clamped'];

const secs = (n: V) => `${Number(n).toFixed(3)} s`;
const bpm = (p: Record<string, V>) => (p.bpm === null ? 'unknown tempo' : `${p.bpmDecimals ? Number(p.bpm).toFixed(1) : p.bpm} BPM`);

/** The English sentence of a line: exactly the text the plan's `steps` / `basis` carry. */
export function templateLineEn(l: TemplateLine): string {
  const p = l.p;
  switch (l.code) {
    case 'place_slots': return `Place ${p.n} picture slot(s) from ${secs(p.from)} to ${secs(p.to)} on ${p.track !== null ? `track ${p.track}` : 'a new picture track'}, ${p.cut === 'file' ? `cut on the beats of "${p.music}" (${bpm(p)})` : p.cut === 'builtin' ? `cut on the beats of the built-in music "${p.builtin}" (${bpm(p)}, known from its recipe)` : `cut on a steady ${bpm(p)} grid (no music)`}${p.tempo !== 'normal' ? `, ${p.tempo} tempo` : ''}, media ${p.order === 'shuffle' ? `shuffled (seed ${p.seed})` : 'in order'}${p.keepAudio ? `; ${p.keepAudio} keep their own sound` : '; their own sound is left out (the music carries the sound)'}`;
    case 'camera_moves': return `Give ${p.n} picture(s) a camera move${p.hebrew ? ' (left and right follow Hebrew reading direction)' : ''}`;
    case 'no_camera_moves': return 'No camera moves (reduced motion)';
    case 'transitions': return `Add ${p.n} transition(s) between the pictures${p.hebrewReading ? ' (directions follow Hebrew reading)' : ''}`;
    case 'elements': return `Add ${p.n} graphic element(s) (${p.ids}) on ${p.track !== null ? `track ${p.track}` : 'a new picture track'} above the pictures`;
    case 'looks': return `Add ${p.n} adjustment look(s) over the pictures (${p.effects}); titles${p.withElements ? ' and graphic elements' : ''} stay clean`;
    case 'elements_above_looks': return 'Move the graphic elements\' track above the looks, so that a look colours the pictures and never the graphics (titles stay above both)';
    case 'titles': return `Add ${p.n} title(s) in ${p.lang === 'he' ? 'Hebrew' : 'English'}${p.animated ? ', animated' : ' without animation (reduced motion)'}${p.live ? `; ${p.live} show the capture date of the picture under them (live fields)` : ''}`;
    case 'sounds': return `Add ${p.n} sound effect(s) (${p.ids})`;
    case 'music_file': return `Place the music "${p.name}" from ${secs(p.from)} (its first ${p.kind === 'bar' ? 'bar start' : p.kind === 'moment' ? 'moment' : 'beat'} at ${secs(p.at)} in the file) and end it on a beat at the end of the pictures`;
    case 'music_builtin_exact': return `Make built-in music "${p.name}" (${p.id}, seed ${p.seed}) for exactly the length of the pictures: ${p.bars} whole bars at ${p.bpm} BPM and its own ending of ${p.endSec} s, placed from ${secs(p.from)}; it ends with the last picture and is not faded (composed again for this length: not the same notes as another length)`;
    case 'music_builtin': return `Make built-in music "${p.name}" (${p.id}, seed ${p.seed}): ${p.bars} bars at ${p.bpm} BPM, placed from ${secs(p.from)} for the length of the pictures${p.cut ? ', cut at the last picture with a fade-out' : '; its ending lands with the last picture'}`;
    case 'music_unused_file': return 'this template does not use music; the chosen music was not placed';
    case 'music_unused_builtin': return 'this template does not use music; no built-in music was made';
    case 'own_no_music_grid': return `no music: a steady grid at the tempo of the film it was saved from, ${p.bpm} beats a minute${p.originUnmeasured ? ' (its music had no measured tempo: the median measured beat interval, folded by octaves into 60–180)' : p.folded !== null ? ` (counted as ${p.folded} beats a minute when folded by octaves into 60–180; the cuts keep their seconds)` : ''}`;
    case 'own_beats': return `saved from a film: each cut sits at an exact position in 1/${p.ticks} beats from a bar start; the first picture starts at the anchor${p.source === 'file' ? ' and the music is entered that much later (its first bar start plus the lead)' : p.source === 'builtin' && p.builtinPhase ? ' and the built-in music is entered at the same place within its first beat (version 1 keeps the phase within one beat, not the whole bar)' : ''}`;
    case 'own_beats_fraction': return 'between two measured beats a cut lies the same fraction of the way between them as in the film it was saved from (a definition, not a measurement of the music)';
    case 'own_frames': return `saved from a film without one followable music: each cut sits at its own frame count of the film (${p.num}/${p.den} frames a second)${p.tempo !== 'normal' ? `, ${p.tempo} tempo` : ''}`;
    case 'slot_media_mismatch': return `slot(s) ${p.slots} ask for ${p.accept} media; none of the next three chosen fitted, so the next one was used`;
    case 'transition_left': return `the ${p.type} into slot ${p.slot} was made without ${[p.beatLock ? 'its beat lock (it needs at least 3 frames)' : '', p.velocity !== null ? `its velocity ×${p.velocity} (the pictures on either side have no motion to remap, or not enough source around the cut)` : ''].filter(Boolean).join(' and ')}`;
    case 'elements_overlapped': return `graphic element(s) ${p.binds} would share a track range with a later element (fewer slots are used than the template has, or cuts were merged) and were left out`;
    case 'look_no_tag': return `look ${p.key}: no used slot carries the tag "${p.tag}", so it was not added`;
    case 'items_clamped': return `item(s) placed at slot(s) ${p.slots}, which are not used with this much media, were placed on the last used slot`;
  }
}

/** Records a line and its English text side by side. */
export function pushLine(text: string[], lines: TemplateLine[], line: TemplateLine): void { lines.push(line); text.push(templateLineEn(line)); }
