/** engines.denoise: an argv hqdn3d copy of a chosen video, its sound copied as it is (`-c:a copy`); the caller sends then.replaceClipId for «החלפה בציר». */
import type { RecipeDef } from './types.ts';

export const DENOISE_RECIPE: RecipeDef = {
    id: 'engines.denoise', version: 1, engine: 'ffmpeg', mode: 'argv',
    name: { he: 'ניקוי רעש בתמונה', en: 'Picture noise clean-up' },
    description: { he: 'עותק מעובד (hqdn3d) של הקליפ שבחרתם, עם הצליל שלו כמו שהוא; מחליף אותו בציר', en: 'A processed copy (hqdn3d) of the clip you chose, with its sound as it is; it replaces the clip on the timeline' },
    fields: [{ key: 'strength', kind: 'number', label: { he: 'עוצמה', en: 'Strength' }, default: '4', min: 1, max: 20 }],
    inputs: [{ name: 'clip', kind: 'video', label: { he: 'הקליפ שבחרתם', en: 'The clip you chose' } }],
    template: {
      engine: 'ffmpeg', mode: 'argv', name: 'ניקוי רעש',
      args: ['-hide_banner', '-nostdin', '-i', '{in:clip}', '-map', '0:v:0', '-map', '0:a?', '-vf', 'hqdn3d={value:strength}', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'copy', '{out:clean}'],
      inputs: { clip: { assetId: '{input:clip}' } },
      outputs: [{ name: 'clean', kind: 'video', ext: 'mp4', expect: { sameLengthAs: 'clip' } }],
      primary: 'clean',
    },
  };
