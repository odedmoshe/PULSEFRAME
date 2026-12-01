/** engines.waveform: a transparent waveform (showwaves) over a chosen sound input, VP9 yuva420p WebM, as wide as the sequence; colour and height fields. */
import type { RecipeDef } from './types.ts';

export const WAVEFORM_RECIPE: RecipeDef = {
    id: 'engines.waveform', version: 1, engine: 'ffmpeg', mode: 'graph',
    name: { he: 'גל קול מונפש', en: 'Animated waveform' },
    description: { he: 'גל קול שקוף שזז עם הצליל של קליפ שבחרתם, ברוחב הסרטון', en: 'A transparent waveform that moves with the sound of a clip you chose, as wide as the video' },
    fields: [
      { key: 'colour', kind: 'colour', label: { he: 'צבע', en: 'Colour' }, default: '#FFFFFF' },
      { key: 'height', kind: 'number', label: { he: 'גובה (פיקסלים)', en: 'Height (pixels)' }, default: '240', min: 16, max: 2160 },
    ],
    inputs: [{ name: 'sound', kind: 'audio', label: { he: 'קליפ עם צליל', en: 'A clip with sound' } }],
    template: {
      engine: 'ffmpeg', mode: 'graph', name: 'גל קול מונפש',
      script: '[0:a]aformat=channel_layouts=mono,showwaves=s={w}x{value:height}:mode=cline:rate={fps}:colors={value:colour},format=yuva420p[wave]',
      inputs: { sound: { assetId: '{input:sound}' } },
      outputs: [{ name: 'wave', kind: 'video', ext: 'webm', expect: { alpha: true, sameLengthAs: 'sound' } }],
      primary: 'wave',
    },
  };
