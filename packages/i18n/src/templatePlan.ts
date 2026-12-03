/**
 * Hebrew wording of a template plan's lines (round 2 V4 of the visual audit, 2026-12-02): the planner (packages/core templatePlan.ts)
 * records each line of «מה ייעשה» and «על מה זה מבוסס» as a code with parameters, and its English sentence (templateLineEn) is what the
 * API's `steps` / `basis` carry. The editor shows these words in Hebrew, and the alternatives' labels from their parameters. Plural
 * address or impersonal, no gendered forms; numbers and names isolated.
 */
type V = string | number | boolean | null | undefined;
export interface TemplateLineLike { code: string; p: Record<string, V> }

const iso = (s: V) => `⁨${String(s)}⁩`;
const sec = (n: V) => iso(`${Number(n).toFixed(3)} שנ׳`);
const num = (n: V) => iso(String(n));
const plural = (n: V, one: string, many: string) => (Number(n) === 1 ? one : `${num(n)} ${many}`);
const tempoHe = (t: V) => (t === 'half' ? 'בחצי קצב' : t === 'double' ? 'בקצב כפול' : '');
const bpmHe = (p: Record<string, V>) => (p.bpm === null ? 'קצב לא ידוע' : `${iso(`${p.bpmDecimals ? Number(p.bpm).toFixed(1) : p.bpm} BPM`)}`);

const HE: Record<string, (p: Record<string, V>) => string> = {
  place_slots: (p) => `הצבת ${plural(p.n, 'משבצת תמונה אחת', 'משבצות תמונה')} מ־${sec(p.from)} עד ${sec(p.to)} ${p.track !== null ? `במסלול ${iso(p.track)}` : 'במסלול תמונה חדש'}, ${p.cut === 'file' ? `בחיתוכים על הפעימות של ${iso(p.music)} (${bpmHe(p)})` : p.cut === 'builtin' ? `בחיתוכים על הפעימות של המוזיקה המובנית ${iso(p.builtin)} (${bpmHe(p)}, ידוע מהמתכון שלה)` : `בחיתוכים על רשת קבועה של ${bpmHe(p)} (בלי מוזיקה)`}${tempoHe(p.tempo) ? `, ${tempoHe(p.tempo)}` : ''}, ${p.order === 'shuffle' ? `בסדר מעורבב (זרע ${num(p.seed)})` : 'בסדר שנבחר'}${p.keepAudio ? `; ${plural(p.keepAudio, 'משבצת אחת שומרת על הקול שלה', 'משבצות שומרות על הקול שלהן')}` : '; הקול של הקליפים עצמם לא נכנס (המוזיקה נושאת את הקול)'}`,
  camera_moves: (p) => `תנועת מצלמה ב־${plural(p.n, 'תמונה אחת', 'תמונות')}${p.hebrew ? ' (ימין ושמאל לפי כיוון הקריאה בעברית)' : ''}`,
  no_camera_moves: () => 'בלי תנועות מצלמה (תנועה מופחתת)',
  transitions: (p) => `הוספת ${plural(p.n, 'מעבר אחד', 'מעברים')} בין התמונות${p.hebrewReading ? ' (הכיוונים לפי כיוון הקריאה בעברית)' : ''}`,
  elements: (p) => `הוספת ${plural(p.n, 'אלמנט גרפי אחד', 'אלמנטים גרפיים')} (${iso(p.ids)}) ${p.track !== null ? `במסלול ${iso(p.track)}` : 'במסלול תמונה חדש'} מעל התמונות`,
  looks: (p) => `הוספת ${plural(p.n, 'מראה התאמה אחד', 'מראות התאמה')} מעל התמונות (${iso(p.effects)}); הכותרות${p.withElements ? ' והאלמנטים הגרפיים' : ''} נשארים נקיים`,
  elements_above_looks: () => 'העברת המסלול של האלמנטים הגרפיים מעל המראות, כך שמראה צובע את התמונות ולעולם לא את הגרפיקה (הכותרות נשארות מעל שניהם)',
  titles: (p) => `הוספת ${plural(p.n, 'כותרת אחת', 'כותרות')} ב${p.lang === 'he' ? 'עברית' : 'אנגלית'}${p.animated ? ', מונפשות' : ' בלי הנפשה (תנועה מופחתת)'}${p.live ? `; ${plural(p.live, 'אחת מהן מציגה', 'מהן מציגות')} את תאריך הצילום של התמונה שמתחתיה (שדות חיים)` : ''}`,
  sounds: (p) => `הוספת ${plural(p.n, 'אפקט קול אחד', 'אפקטי קול')} (${iso(p.ids)})`,
  music_file: (p) => `הצבת המוזיקה ${iso(p.name)} מ־${sec(p.from)} (${p.kind === 'bar' ? 'תחילת התיבה הראשונה' : p.kind === 'moment' ? 'הרגע הראשון' : 'הפעימה הראשונה'} שלה ב־${sec(p.at)} בקובץ), והיא מסתיימת על פעימה בסוף התמונות`,
  music_builtin_exact: (p) => `יצירת מוזיקה מובנית ${iso(p.name)} (${iso(p.id)}, זרע ${num(p.seed)}) באורך התמונות בדיוק: ${num(p.bars)} תיבות שלמות ב־${iso(`${p.bpm} BPM`)} וסיום משלה של ${iso(`${p.endSec} שנ׳`)}, מ־${sec(p.from)}; היא נגמרת עם התמונה האחרונה בלי דעיכה (מולחנת מחדש לאורך הזה: לא אותם צלילים כמו באורך אחר)`,
  music_builtin: (p) => `יצירת מוזיקה מובנית ${iso(p.name)} (${iso(p.id)}, זרע ${num(p.seed)}): ${num(p.bars)} תיבות ב־${iso(`${p.bpm} BPM`)}, מ־${sec(p.from)} לאורך התמונות${p.cut ? ', נחתכת בתמונה האחרונה עם דעיכה' : '; הסיום שלה נופל עם התמונה האחרונה'}`,
  music_unused_file: () => 'התבנית הזו לא משתמשת במוזיקה, ולכן המוזיקה שנבחרה לא הוצבה',
  music_unused_builtin: () => 'התבנית הזו לא משתמשת במוזיקה, ולכן לא נוצרה מוזיקה מובנית',
  own_no_music_grid: (p) => `בלי מוזיקה: רשת קבועה בקצב של הסרט שממנו נשמרה התבנית, ${iso(`${p.bpm}`)} פעימות בדקה${p.originUnmeasured ? ' (למוזיקה שלו לא נמדד קצב: המרווח החציוני בין הפעימות שנמדדו, מקופל באוקטבות לטווח 60–180)' : p.folded !== null ? ` (נספר כ־${iso(`${p.folded}`)} פעימות בדקה אחרי קיפול באוקטבות לטווח 60–180; החיתוכים שומרים על השניות שלהם)` : ''}`,
  own_beats: (p) => `נשמרה מסרט: כל חיתוך יושב במקום מדויק ביחידות של ${iso(`1/${p.ticks}`)} פעימה מתחילת תיבה; התמונה הראשונה מתחילה בעוגן${p.source === 'file' ? ', והמוזיקה נכנסת מאוחר באותה מידה (תחילת התיבה הראשונה שלה ועוד ההקדמה)' : p.source === 'builtin' && p.builtinPhase ? ', והמוזיקה המובנית נכנסת באותו מקום בתוך הפעימה הראשונה שלה (גרסה 1 שומרת את המיקום בתוך פעימה אחת, לא בתוך כל התיבה)' : ''}`,
  own_beats_fraction: () => 'בין שתי פעימות שנמדדו, חיתוך נמצא באותו חלק מהדרך ביניהן כמו בסרט שממנו נשמרה התבנית (הגדרה, לא מדידה של המוזיקה)',
  own_frames: (p) => `נשמרה מסרט בלי מוזיקה אחת שאפשר לעקוב אחריה: כל חיתוך יושב במספר הפריימים שלו בסרט (${iso(`${p.num}/${p.den}`)} פריימים בשנייה)${tempoHe(p.tempo) ? `, ${tempoHe(p.tempo)}` : ''}`,
  slot_media_mismatch: (p) => `המשבצות ${iso(p.slots)} מבקשות ${p.accept === 'video' ? 'סרטון' : p.accept === 'image' ? 'תמונה' : iso(p.accept)}; אף אחד משלושת הקבצים הבאים שנבחרו לא התאים, ולכן נלקח הבא בתור`,
  transition_left: (p) => `המעבר ${iso(p.type)} אל משבצת ${iso(p.slot)} נעשה בלי ${[p.beatLock ? 'הנעילה לפעימה שלו (הוא צריך לפחות 3 פריימים)' : '', p.velocity !== null ? `מהירות ×${iso(p.velocity)} שלו (לתמונות משני הצדדים אין תנועה למפות מחדש, או שאין מספיק חומר סביב החיתוך)` : ''].filter(Boolean).join(' ובלי ')}`,
  elements_overlapped: (p) => `האלמנטים הגרפיים ${iso(p.binds)} היו חולקים טווח במסלול עם אלמנט מאוחר יותר (נעשה שימוש בפחות משבצות משיש בתבנית, או שחיתוכים אוחדו), ולכן הם לא נכנסו`,
  look_no_tag: (p) => `המראה ${iso(p.key)}: אף משבצת שבשימוש לא מסומנת ${iso(p.tag)}, ולכן הוא לא נוסף`,
  items_clamped: (p) => `פריטים שהוצבו במשבצות ${iso(p.slots)}, שאינן בשימוש עם כמות המדיה הזו, הוצבו במשבצת האחרונה שבשימוש`,
};

/** The Hebrew sentence of a plan line; undefined for a code this table does not know (the caller shows the English line). */
export function templatePlanLineHe(l: TemplateLineLike): string | undefined { return HE[l.code]?.(l.p); }
/** The codes this table words (for the test that holds it in step with the planner's codes). */
export const TEMPLATE_PLAN_LINE_CODES_HE: readonly string[] = Object.keys(HE);

/** The Hebrew label of a plan alternative, from its parameters (the API's English label stays in `label`). */
export function templateAlternativeHe(a: { params: Record<string, unknown>; restoreRemoved?: true }, removedCount = 0): string | undefined {
  if (a.restoreRemoved) return `החזרת ${removedCount === 1 ? 'הפריט שנמחק' : `${iso(removedCount)} הפריטים שנמחקו`} ביד`;
  const q = a.params;
  if (q.tempo === 'half') return 'חצי קצב: משבצות ארוכות פי שניים';
  if (q.tempo === 'double') return 'קצב כפול: משבצות קצרות בחצי';
  if (q.tempo === 'normal') return 'קצב רגיל';
  if (q.order === 'sequence') return 'המדיה בסדר שנבחר';
  if (q.order === 'shuffle') return 'ערבוב המדיה';
  if (q.motion === 'none') return 'בלי תנועות מצלמה ובלי כותרות מונפשות (תנועה מופחתת)';
  if (q.motion === 'full') return 'עם תנועות מצלמה וכותרות מונפשות';
  return undefined;
}
