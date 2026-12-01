/** engines.ass: a pasted ASS file drawn by libass on a transparent canvas (`ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts`), the catalogue font staged into fonts/ (Heebo by default; verify C9), length = the end of the last Dialogue line. */
import { assLastEndCentiseconds, framesCovering, type RecipeDef } from './types.ts';

export const ASS_RECIPE: RecipeDef = {
    id: 'engines.ass', version: 1, engine: 'ffmpeg', mode: 'graph',
    name: { he: 'כתוביות מעוצבות (ASS)', en: 'Styled captions (ASS)' },
    description: { he: 'קובץ ASS שהדבקתם הופך לקליפ שקוף שמצויר בעזרת libass, בגופן מהקטלוג', en: 'An ASS file you pasted becomes a transparent clip drawn by libass, in a font of the catalogue' },
    fields: [{ key: 'font', kind: 'text', label: { he: 'גופן (מהקטלוג)', en: 'Font (from the catalogue)' }, default: 'Heebo' }],
    inputs: [{ name: 'subs', kind: 'text', label: { he: 'קובץ ASS', en: 'ASS file' } }],
    text: { name: 'subs', ext: 'ass' },
    template: {
      engine: 'ffmpeg', mode: 'graph', name: 'כתוביות מעוצבות',
      script: 'color=c=black@0.0:s={w}x{h}:r={fps},trim=end_frame={frames:subs},format=rgba,ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts,format=yuva420p[captions]',
      inputs: { subs: { text: '{text}', ext: 'ass' }, font: { font: '{value:font}' } },
      outputs: [{ name: 'captions', kind: 'video', ext: 'webm', expect: { alpha: true, frames: 1 } }],
      primary: 'captions',
    },
    derive(text, ctx, problems) {
      const cs = text === undefined ? null : assLastEndCentiseconds(text);
      if (cs === null) { problems.push('the ASS file has no Dialogue line with a start and an end time (H:MM:SS.CC)'); return { 'frames:subs': '1' }; }
      return { 'frames:subs': String(Math.max(1, framesCovering(cs, ctx.fps))) };
    },
  };
