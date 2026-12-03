/**
 * Names of clip and title properties in Hebrew and English (round 2 V5 of the visual audit, 2026-12-02), shared by the teach dialog (the
 * detail of a learned part: «מיקום וגודל · גודל 1.25», never "scale 1.25"), the paste-attributes dialog (what each group carries) and any
 * other surface that shows a property by its key. A key without a name is not shown (propertyPair answers null); teach.logic.test.ts
 * holds the table in step with every key a lesson can record.
 */
export type PropLang = 'he' | 'en';

export const PROPERTY_NAMES: Readonly<Record<string, { he: string; en: string }>> = {
  // place and size
  x: { he: 'מיקום X', en: 'Position X' }, y: { he: 'מיקום Y', en: 'Position Y' }, scale: { he: 'גודל', en: 'Size' }, rotation: { he: 'סיבוב', en: 'Rotation' },
  opacity: { he: 'שקיפות', en: 'Opacity' }, transform: { he: 'מיקום וגודל', en: 'Position and size' },
  // time and speed
  edge: { he: 'קצה', en: 'Edge' }, frames: { he: 'פריימים', en: 'Frames' }, seconds: { he: 'שניות', en: 'Seconds' }, speed: { he: 'מהירות', en: 'Speed' },
  keepPitch: { he: 'שמירה על גובה הצליל', en: 'Keep pitch' }, reverse: { he: 'ניגון לאחור', en: 'Reverse' }, by: { he: 'בכמה', en: 'By' },
  in: { he: 'כניסה', en: 'In' }, out: { he: 'יציאה', en: 'Out' }, inFrames: { he: 'פריימים בכניסה', en: 'Frames in' }, outFrames: { he: 'פריימים ביציאה', en: 'Frames out' },
  loop: { he: 'לולאה', en: 'Loop' }, animation: { he: 'הנפשה', en: 'Animation' }, dropKeyframes: { he: 'הסרת נקודות מפתח', en: 'Drop keyframes' },
  // sound
  gain: { he: 'עוצמה', en: 'Volume' }, fadeIn: { he: 'פייד פנימה', en: 'Fade in' }, fadeOut: { he: 'פייד החוצה', en: 'Fade out' }, includeLinked: { he: 'גם הקול המקושר', en: 'Linked sound too' },
  // look, effects, transitions
  type: { he: 'סוג', en: 'Type' }, enabled: { he: 'פעיל', en: 'On' }, amount: { he: 'עוצמה', en: 'Amount' }, mode: { he: 'מצב מיזוג', en: 'Blend mode' },
  lookId: { he: 'מראה', en: 'Look' }, presetId: { he: 'סגנון מוכן', en: 'Preset' }, effectId: { he: 'אפקט', en: 'Effect' }, param: { he: 'פרמטר', en: 'Parameter' }, index: { he: 'מקום ברשימה', en: 'Position in the list' },
  exposure: { he: 'חשיפה', en: 'Exposure' }, contrast: { he: 'ניגודיות', en: 'Contrast' }, saturation: { he: 'רוויה', en: 'Saturation' }, temperature: { he: 'חום הצבע', en: 'Temperature' },
  tint: { he: 'גוון', en: 'Tint' }, highlights: { he: 'אזורים בהירים', en: 'Highlights' }, shadows: { he: 'צללים', en: 'Shadows' }, fade: { he: 'דהייה', en: 'Fade' },
  sync: { he: 'נעילה לפעימה', en: 'Beat lock' }, makeRoom: { he: 'פינוי מקום למעבר', en: 'Make room for the transition' }, velocity: { he: 'האצה במעבר', en: 'Velocity' }, seed: { he: 'וריאציה', en: 'Variation' },
  decay: { he: 'דעיכה', en: 'Decay' }, depth: { he: 'עומק', en: 'Depth' }, every: { he: 'כל כמה פעימות', en: 'Every' },
  strength: { he: 'עוצמת הייצוב', en: 'Stabilising strength' }, maxCrop: { he: 'חיתוך מרבי', en: 'Largest crop' }, zoomPm: { he: 'הגדלה', en: 'Zoom' }, off: { he: 'כבוי', en: 'Off' },
  // title style
  text: { he: 'טקסט', en: 'Text' }, color: { he: 'צבע', en: 'Colour' }, align: { he: 'יישור', en: 'Alignment' }, background: { he: 'רקע', en: 'Background' }, direction: { he: 'כיוון', en: 'Direction' },
  extrude: { he: 'תלת־ממד', en: 'Extrude' }, fontFamily: { he: 'גופן', en: 'Font' }, fontWeight: { he: 'עובי הגופן', en: 'Weight' }, glow: { he: 'זוהר', en: 'Glow' }, gradient: { he: 'מעבר צבע', en: 'Gradient' },
  lineHeight: { he: 'מרווח שורות', en: 'Line height' }, longShadow: { he: 'צל ארוך', en: 'Long shadow' }, sizeFrac: { he: 'גודל הכתב', en: 'Text size' }, stroke: { he: 'קו מתאר', en: 'Outline' },
  stroke2: { he: 'קו מתאר שני', en: 'Second outline' }, strokeFrac: { he: 'עובי קו המתאר', en: 'Outline width' }, tracking: { he: 'ריווח אותיות', en: 'Letter spacing' },
};

const VALUE_WORDS: Readonly<Record<string, { he: string; en: string }>> = {
  start: { he: 'התחלה', en: 'start' }, end: { he: 'סוף', en: 'end' }, true: { he: 'כן', en: 'yes' }, false: { he: 'לא', en: 'no' },
  beat: { he: 'פעימה', en: 'beat' }, left: { he: 'שמאל', en: 'left' }, right: { he: 'ימין', en: 'right' }, center: { he: 'מרכז', en: 'centre' },
};

/** The name of a property, or null for a key the table does not know (the caller leaves it out). */
export const propertyName = (lang: PropLang, key: string): string | null => PROPERTY_NAMES[key]?.[lang] ?? null;

/** «שם ערך» of one property, the value isolated (numbers, colours and ids read left to right); null when the key has no name. */
export function propertyPair(lang: PropLang, key: string, value: string | number | boolean | null): string | null {
  const name = propertyName(lang, key);
  if (name === null || value === null || value === '') return null;
  const word = VALUE_WORDS[String(value)]?.[lang];
  return `${name} ${word ?? `⁨${typeof value === 'number' ? String(+value.toFixed(3)) : String(value)}⁩`}`;
}

/** The properties each paste-attributes group carries (packages/core pasteAttributes.ts), named for the dialog's hint. */
export const ATTRIBUTE_GROUP_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  animation: ['x', 'y', 'scale', 'rotation', 'opacity'],
  transform: ['x', 'y', 'scale', 'rotation', 'opacity'], sound: ['gain', 'fadeIn', 'fadeOut'], titleStyle: ['fontFamily', 'sizeFrac', 'color', 'stroke', 'background'],
};
export const groupProperties = (lang: PropLang, group: string): string => (ATTRIBUTE_GROUP_PROPERTIES[group] ?? []).map((k) => propertyName(lang, k)).filter(Boolean).join(', ');
