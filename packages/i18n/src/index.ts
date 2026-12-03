/** Bilingual UI strings (SPEC §3, §29). Hebrew is the default. Keys are stable ids. */
import { VISUAL_WAVE_EN, VISUAL_WAVE_HE } from './visualWave.ts';
import { TEMPLATES_EN, TEMPLATES_HE } from './templates.ts';
import { TREND_PACK_EN, TREND_PACK_HE } from './trendPack.ts';
import { CLEANUP_WAVE_EN, CLEANUP_WAVE_HE } from './cleanupWave.ts';
import { LIFELINE_EN, LIFELINE_HE } from './lifeline.ts';
import { PACKS_EN, PACKS_HE } from './packs.ts';
import { PEOPLE_EN, PEOPLE_HE } from './people.ts';
import { PHONE_DROP_EN, PHONE_DROP_HE } from './phoneDrop.ts';
import { RENDER_CACHE_EN, RENDER_CACHE_HE } from './renderCache.ts';
import { FAMILY_FILM_EN, FAMILY_FILM_HE } from './familyFilm.ts';
import { SHORTS_EN, SHORTS_HE } from './shorts.ts';
import { KEYFRAMES_WAVE_EN, KEYFRAMES_WAVE_HE } from './keyframesWave.ts';
import { MULTICAM_EN, MULTICAM_HE } from './multicam.ts';
import { PERFORM_EN, PERFORM_HE } from './perform.ts';
import { SEND_EN, SEND_HE } from './send.ts';
import { COMMAND_BAR_EN, COMMAND_BAR_HE } from './commandBar.ts';
import { LIBRARY_EN, LIBRARY_HE } from './library.ts';
import { CRAFT_EN, CRAFT_HE } from './craft.ts';
import { STABILISE_EN, STABILISE_HE } from './stabilise.ts';
import { DRAWN_EN, DRAWN_HE } from './drawn.ts';
import { TRIPMAP_EN, TRIPMAP_HE } from './tripMap.ts';
import { INK_EN, INK_HE } from './ink.ts';
import { PEARLS_EN, PEARLS_HE } from './pearls.ts';
import { STORY_EN, STORY_HE } from './story.ts';
import { GROWING_EN, GROWING_HE } from './growing.ts';
import { TEACH_EN, TEACH_HE } from './teach.ts';
import { AUTONOMY_EN, AUTONOMY_HE } from './autonomy.ts';
import { BEHIND_EN, BEHIND_HE } from './behind.ts';
import { MUSICFIT_EN, MUSICFIT_HE } from './musicFit.ts';
import { AUDIENCES_EN, AUDIENCES_HE } from './audiences.ts';
import { LIVING_EN, LIVING_HE } from './living.ts';
import { MADE_EN, MADE_HE } from './made.ts';
import { ENGINES_EN, ENGINES_HE } from './engines.ts';
import { SOURCES_EN, SOURCES_HE } from './sources.ts';
import { UNDERSTAND_EN, UNDERSTAND_HE } from './understand.ts';
import { GRADE_EN, GRADE_HE } from './grade.ts';
import { INSTRUMENTS_EN, INSTRUMENTS_HE } from './instruments.ts';
import { COVER_EN, COVER_HE } from './cover.ts';
import { OWNTEMPLATE_EN, OWNTEMPLATE_HE } from './owntemplate.ts';
import { AGENT_EN, AGENT_HE } from './agent.ts';
import { FOOTAGE_EN, FOOTAGE_HE } from './footageSearch.ts';
import { PICMODELS_EN, PICMODELS_HE } from './picmodels.ts';
import { BOOTH_EN, BOOTH_HE } from './booth.ts';
import { QC_EN, QC_HE } from './qc.ts';
import { PICKUP_EN, PICKUP_HE } from './pickup.ts';
import { PUBLISH_EN, PUBLISH_HE } from './publish.ts';
import { SOUND_DESIGN_EN, SOUND_DESIGN_HE } from './soundDesign.ts';
import { SKILLS_EN, SKILLS_HE } from './skills.ts';
import { CAPTURE_EN, CAPTURE_HE } from './capture.ts';
import { INTERCHANGE_EN, INTERCHANGE_HE } from './interchange.ts';
import { SUBJECT_EN, SUBJECT_HE } from './subject.ts';
import { GENERATE_EN, GENERATE_HE } from './generate.ts';
export type Lang = 'he' | 'en';
export const he = {
  'app.loading': 'טוען…', 'lang.toggle': 'EN', 'lang.label': 'שפת ממשק',
  'save.saved': 'נשמר', 'save.saving': 'שומר…', 'save.offline': 'לא מקוון', 'save.conflict': 'התנגשות — נטען מחדש',
  // photosensitivity check of an export (ADR-0009)
  'flash.pass': 'בדיקת הבהובים: לא נמצאו', 'flash.passTitle': 'הסרטון נבדק: אין בו קטע שמהבהב יותר משלוש פעמים בשנייה על שטח גדול', 'flash.fail': 'נמצאו הבהובים מסוכנים', 'flash.failIntro': 'בקטעים האלה התמונה מהבהבת יותר משלוש פעמים בשנייה על שטח גדול. זה עלול לגרום להתקפים אצל צופים רגישים. הייצוא לא שונה; אפשר לתקן ולייצא שוב.', 'flash.general': 'הבהוב', 'flash.red': 'הבהוב אדום', 'flash.perSecond': 'בשנייה', 'flash.perSecondArea': 'בשנייה על השטח המהבהב', 'flash.area': 'מהמסך', 'flash.jump': 'מעבר לקטע', 'flash.method': 'הבדיקה מקורבת (WCAG 2.3.1) ואינה אישור רשמי.',
  'revision': 'גרסה', 'export': 'ייצוא', 'export.running': 'מייצא…', 'export.done': 'הורדת הסרטון שוב', 'export.finished': 'הייצוא הסתיים והקובץ נשמר בהורדות', 'export.failed': 'הייצוא נכשל',
  'media': 'מדיה', 'media.import': 'ייבוא קובץ', 'media.uploading': 'מעלה…', 'media.empty': 'אין עדיין מדיה. ייבאו קובץ וידאו או אודיו.', 'media.add': 'הוספה לציר הזמן', 'media.dragHint': 'אפשר גם לגרור את הקובץ אל ציר הזמן', 'media.unsupported': 'הקובץ אינו נתמך',
  'text': 'טקסט', 'text.add': 'הוספת טקסט', 'text.default': 'טקסט חדש', 'text.content': 'תוכן', 'text.size': 'גודל', 'text.y': 'מיקום אנכי',
  'inspector': 'מאפיינים', 'inspector.tab.clip': 'קליפ', 'inspector.tab.speech': 'דיבור', 'inspector.tab.captions': 'כתוביות', 'inspector.tab.review': 'סקירה', 'inspector.tab.all': 'הצגת הכול', 'inspector.tab.review.badge': 'הצעות פתוחות', 'inspector.none': 'בחרו קליפ בציר הזמן', 'clip.start': 'התחלה', 'clip.duration': 'משך',
  'split': 'פיצול', 'delete': 'מחיקה', 'trim.start': 'חיתוך התחלה לסמן', 'trim.end': 'חיתוך סוף לסמן',
  'play': 'ניגון', 'pause': 'השהיה', 'frame.prev': 'פריים קודם', 'frame.next': 'פריים הבא', 'preview': 'תצוגה מקדימה',
  'timeline': 'ציר זמן', 'activity': 'פעילות', 'activity.empty': 'אין פעילות עדיין', 'actor.user': 'אתם', 'actor.agent': 'סוכן', 'actor.otherTab': 'בלשונית אחרת', 'session.lost': 'החיבור של הלשונית הזאת כבר לא תקף: המפתח של העורך הוחלף, תוקף החיבור פג, או שנטען גיבוי. כדי להמשיך, פתחו שוב את קישור העורך (הקישור שהעורך מדפיס או פותח כשמפעילים אותו). מה שנשמר לא אבד.',
  'error.generic': 'הפעולה נכשלה', 'error.code.lease_lost': 'השרת הופעל מחדש בזמן שלשונית של הדפדפן ייצאה את הסרטון, והייצוא לא הושלם. אפשר להתחיל שוב.', 'error.code.incompatible': 'הפעולה אינה מתאימה לפריט הזה', 'error.code.speech_not_ready': 'זיהוי הדיבור אינו מוכן', 'error.code.voice_not_ready': 'הקריינות אינה מוכנה', 'error.code.would_replace_transcript': 'כבר קיים תמלול לקובץ הזה', 'error.code.consent_required': 'נדרשת הצהרה שבעלי הקול הסכימו', 'error.code.human_approval_required': 'הפעולה הזאת שמורה לבעלי הפרויקט', 'error.code.reference_too_short': 'ההקלטה קצרה מדי לשמש כקול ייחוס', 'error.code.script_too_long': 'התסריט ארוך מדי לבקשה אחת', 'error.code.no_transcript': 'אין תמלול לקובץ הזה', 'error.code.already_timed': 'לכל המילים כבר יש זמנים', 'error.code.not_found': 'הפריט לא נמצא', 'error.code.invalid_args': 'ערך לא תקין', 'error.code.out_of_bounds': 'מחוץ לטווח המותר', 'error.code.track_locked': 'הרצועה נעולה', 'error.code.overlap': 'אין מקום פנוי ברצועה', 'error.code.stale_revision': 'הפרויקט השתנה בינתיים', 'error.code.render_blocked': 'אי אפשר לייצא כרגע', 'error.code.missing_media': 'קובץ המדיה חסר', 'error.code.storage_quota_exceeded': 'אין מספיק מקום אחסון', 'error.code.upload_too_large': 'הקובץ גדול מדי', 'error.code.request_too_large': 'הבקשה גדולה מדי: שלחו אותה בכמה בקשות קטנות יותר', 'error.code.empty_upload': 'הקובץ ריק', 'error.code.renderer_unavailable': 'מנוע הייצוא אינו זמין', 'error.code.insufficient_scope': 'אין הרשאה לפעולה הזו', 'error.code.owner_required': 'הפעולה שמורה לבעלים', 'error.code.unauthenticated': 'נדרשת כניסה מחדש', 'error.code.analysis_unavailable': 'הניתוח אינו זמין', 'error.code.analysis_failed': 'הניתוח נכשל', 'error.code.no_audio': 'אין קול בקובץ', 'error.code.rate_limited': 'יותר מדי בקשות, נסו שוב בעוד רגע', 'error.code.export_quota_exceeded': 'מכסת הייצוא היומית נוצלה', 'track.video': 'וידאו', 'track.audio': 'אודיו', 'track.text': 'טקסט',
  'phase0.badge': 'שלב 0 — הוכחת היתכנות',
  'text.formatOnly.hint': 'שינוי הטקסט או הגודל כאן יחול רק על הפורמט הזה.', 'text.formatOnly.set': 'לפורמט הזה יש טקסט או גודל משלו.', 'text.formatOnly.reset': 'חזרה לטקסט הראשי',
  'approvals': 'בקשות שמחכות לאישורך', 'approval.modelDownload': 'הורדת קובצי מודל', 'approval.size': 'גודל ההורדה', 'approval.expires': 'הבקשה תפוג ב', 'approval.approve': 'אשר והתחל הורדה',
  'source.open': 'צפייה ובחירת קטע', 'source.title': 'צפייה במקור', 'source.picture': 'תמונת המקור', 'source.position': 'מיקום בקובץ', 'source.markIn': 'נקודת התחלה', 'source.markOut': 'נקודת סיום', 'source.clear': 'כל הקובץ', 'source.range': 'הקטע שיתווסף', 'source.frames': 'פריימים', 'source.add': 'הוספת הקטע לסוף ציר הזמן', 'source.insert': 'הכנסה בסמן הניגון (דוחף את ההמשך)', 'source.overwrite': 'החלפה בסמן הניגון (דורס את מה שמתחת)', 'source.target.picture': 'רצועת יעד לתמונה', 'source.target.sound': 'רצועת יעד לקול', 'source.target.auto': 'אוטומטי (הרצועה הפנויה הראשונה)',
  'cmd.slipLater': 'החלקת התוכן: פריים מאוחר יותר', 'cmd.slipEarlier': 'החלקת התוכן: פריים מוקדם יותר', 'cmd.slipLater10': 'החלקת התוכן: 10 פריימים מאוחר יותר', 'cmd.slipEarlier10': 'החלקת התוכן: 10 פריימים מוקדם יותר',
  'cue.text': 'טקסט הכתובית', 'cue.formatOnly.hint': 'שינוי הטקסט כאן יחול רק על הפורמט הזה.', 'cue.formatOnly.set': 'לכתובית הזו יש נוסח משלה בפורמט הזה.',
  'cmd.closeGaps': 'סגירת רווחים ריקים בציר הזמן',
  'workspace': 'סביבת עבודה', 'workspace.pro': 'מלאה', 'workspace.quick': 'מהירה', 'workspace.custom': 'מותאמת', 'workspace.custom.choose': 'הפאנלים בסביבה המותאמת', 'scopes.title': 'מדי תמונה', 'scopes.histogram': 'היסטוגרמה (אדום, ירוק, כחול)', 'scopes.waveform': 'צורת גל של בהירות (משמאל לימין כמו בתמונה)', 'scopes.range': 'טווח בהירות', 'scopes.mean': 'בהירות ממוצעת', 'scopes.crushed': 'שחור חתוך', 'scopes.clipped': 'לבן חתוך', 'scopes.vectorscope': 'וקטורסקופ (גוון = כיוון, רוויה = מרחק מהמרכז)', 'scopes.saturation': 'רוויה ממוצעת', 'scopes.note': 'נמדד מהפריים שמוצג בתצוגה המקדימה, בערכי 0–255.', 'workspace.motion': 'תנועה', 'workspace.color': 'צבע', 'workspace.motion.note': 'סביבת תנועה: מיקום, גודל, קיפריימים, מהירות וכניסות.', 'workspace.color.note': 'סביבת צבע ומראה: אפקטים, מיזוג, מסכה ומעבר.', 'workspace.color.none': 'בחרו קליפ תמונה או כותרת אחד כדי לערוך את המראה שלו.', 'workspace.captions': 'כתוביות', 'workspace.sound': 'קול', 'workspace.deliver': 'מסירה',
  'reverse.label': 'ניגון לאחור', 'reverse.note': 'הקליפ מתנגן מהסוף להתחלה, באותו מקום ובאותו אורך.', 'reverse.note.linked': 'התמונה והקול המקושר אליה מתהפכים יחד.',
  'unlink.label': 'ניתוק תמונה מקול', 'unlink.hint': 'אחרי הניתוק אפשר להזיז, לקצץ ולמחוק כל אחד בנפרד.',
  'track.lock': 'נעילת הרצועה', 'track.target': 'רצועת יעד', 'track.target.help': 'רצועת יעד: קליפים שמוסיפים מהספרייה, מדביקים או משכפלים יגיעו לכאן קודם', 'track.unlock': 'ביטול נעילת הרצועה', 'track.hide': 'הסתרת הרצועה', 'track.show': 'הצגת הרצועה', 'track.mute': 'השתקת הרצועה', 'track.unmute': 'ביטול השתקת הרצועה',
  'frame.title': 'פריים הפרויקט', 'frame.width': 'רוחב', 'frame.height': 'גובה', 'frame.background': 'צבע רקע', 'frame.fit': 'מילוי', 'frame.fit.contain': 'התמונה כולה בתוך הפריים', 'frame.fit.cover': 'התמונה ממלאת את הפריים', 'frame.even': 'רוחב וגובה חייבים להיות מספרים זוגיים בין 16 ל-8192.', 'frame.apply': 'החלה',
  'media.remove': 'הסרה מהספרייה', 'media.remove.used': 'הקובץ נמצא בשימוש בציר הזמן. מחקו קודם את הקליפים שלו.',
  'track.rename': 'שינוי שם הרצועה', 'track.add': 'הוספת רצועה', 'media.rename': 'שינוי שם הקובץ',
  'project.rename': 'שינוי שם הפרויקט', 'keyframes.clear': 'ניקוי כל נקודות המפתח', 'cue.add': 'כתובית חדשה בסמן הניגון', 'cue.new': 'כתובית חדשה', 'cmd.removeEmptyTracks': 'הסרת רצועות ריקות',
  'cmd.trackUp': 'הזזת הרצועה של הקליפ הנבחר למעלה', 'cmd.trackDown': 'הזזת הרצועה של הקליפ הנבחר למטה',
  'activity.all': 'כל ההיסטוריה', 'activity.dialog': 'היסטוריית הפרויקט', 'activity.filter': 'הצגה', 'activity.filter.all': 'הכול', 'activity.filter.user': 'פעולות שלי', 'activity.filter.agent': 'פעולות סוכנים', 'activity.count': 'פעולות',
  'notice.colourReadAs': 'קריאת הצבעים:', 'notice.colourReadAs.auto': 'כפי שהדפדפן קורא (BT.709)', 'notice.colourReadAs.bt601': 'BT.601 (חומר בהפרדה רגילה)', 'op.set_asset_colour': 'קריאת צבעי הקובץ',
  'sound.fit': 'סיום המוזיקה עם התמונה', 'sound.fit.hint': 'הקליפ יסתיים בפעימה האחרונה שלפני סוף התמונה (או בדיוק בסופה כשאין ניתוח פעימות) ויתעמעם.', 'op.fit_music': 'התאמת מוזיקה לאורך התמונה',
  'ramp.title': 'שינוי מהירות הדרגתי', 'ramp.from': 'ממהירות', 'ramp.to': 'עד מהירות', 'ramp.steps': 'מדרגות', 'ramp.note': 'במדרגות: הקליפ יוחלף ברצף קליפים, כל אחד במהירות קבועה. ביטול אחד מחזיר את הקליפ המקורי.', 'ramp.apply': 'במדרגות', 'ramp.smooth': 'שינוי רציף', 'ramp.smoothNote': 'רציף: הקליפ נשאר קליפ אחד והמהירות משתנה בהדרגה לכל אורכו. אפשר לקצר ולחתוך אותו כרגיל; אי אפשר להפוך אותו או לתת לו מעבר.', 'ramp.eased': 'התחלה וסיום רכים (במקום שינוי בקצב אחיד)', 'ramp.eased.short': 'רך', 'ramp.part': 'חלק מרמפה', 'ramp.now': 'עכשיו', 'ramp.clear': 'חזרה למהירות אחת', 'op.speed_ramp': 'שינוי מהירות הדרגתי',
  'cmd.rollLater': 'גלגול החיתוך: פריים מאוחר יותר', 'cmd.rollEarlier': 'גלגול החיתוך: פריים מוקדם יותר',
  'cmd.linkClips': 'קישור הקליפים הנבחרים (תמונה וקול)', 'op.link_clips': 'קישור קליפים',
  'cue.merge': 'מיזוג עם הכתובית הבאה', 'cue.formatOnly.hide': 'הסתרת הכתובית הזו בפורמט הזה',
  'cmd.slideLater': 'הסטת הקליפ בין שכניו: פריים מאוחר יותר', 'cmd.slideEarlier': 'הסטת הקליפ בין שכניו: פריים מוקדם יותר',
  'cmd.shuttleForward': 'סריקה קדימה', 'cmd.shuttleBack': 'סריקה אחורה',
  'cmd.loop': 'ניגון בלולאה', 'cmd.playPause': 'ניגון / השהיה', 'cmd.back10': '10 פריימים אחורה', 'cmd.forward10': '10 פריימים קדימה', 'cmd.goStart': 'מעבר להתחלה', 'cmd.goEnd': 'מעבר לסוף',
  'cmd.nudgeLeft': 'הזזת קליפ פריים אחורה', 'cmd.nudgeRight': 'הזזת קליפ פריים קדימה', 'cmd.nudgeLeft10': 'הזזת קליפ 10 פריימים אחורה', 'cmd.nudgeRight10': 'הזזת קליפ 10 פריימים קדימה',
  'cmd.selectAll': 'בחירת כל הקליפים', 'op.move_clips': 'הזזת קליפים', 'op.set_project_format': 'שינוי פריים הפרויקט', 'op.rename_asset': 'שינוי שם קובץ', 'op.remove_asset': 'הסרת קובץ מהספרייה', 'op.update_track': 'שינוי רצועה', 'op.move_track': 'הזזת רצועה', 'op.remove_track': 'הסרת רצועה', 'op.slip_clip': 'החלקת תוכן הקליפ', 'op.unlink_clip': 'ניתוק תמונה מקול', 'op.set_clip_reverse': 'ניגון לאחור', 'op.set_clip_pitch': 'גובה הצליל במהירות אחרת', 'op.set_clip_speed_ramp': 'שינוי מהירות רציף', 'op.draw_volume': 'ציור עקומת עוצמה', 'op.insert_gap': 'הכנסת רווח', 'op.close_gaps': 'סגירת רווחים',
  'cmd.selectNext': 'בחירת הקליפ הבא', 'cmd.selectPrev': 'בחירת הקליפ הקודם', 'cmd.deselect': 'ביטול בחירה',
  'cmd.keyframeAdd': 'הוספת קיפריים בסמן', 'cmd.keyframeAddOrStop': 'הוספת קיפריים בסמן (בזמן ניגון: עצירה)', 'cmd.keyframeRemove': 'הסרת קיפריים בסמן', 'cmd.keyframePrev': 'מעבר לקיפריים הקודם', 'cmd.keyframeNext': 'מעבר לקיפריים הבא',
  'cmd.palette': 'לוח פקודות', 'cmd.zoomIn': 'הגדלת ציר הזמן', 'cmd.zoomOut': 'הקטנת ציר הזמן',
  'cmd.cut': 'גזירת קליפים', 'op.set_effect_keyframe': 'קיפריים לאפקט', 'op.set_effect_modulator': 'פעימה על פרמטר', 'op.delete_effect_keyframe': 'הסרת קיפריים מאפקט', 'cmd.copy': 'העתקת קליפים', 'cmd.paste': 'הדבקה בסמן', 'cmd.duplicate': 'שכפול קליפים', 'op.duplicate_clips': 'שכפול קליפים', 'clipboard.gone': 'הקליפים שהועתקו כבר אינם בפרויקט',
  'transform.scopeFormat': 'הערכים האלה חלים על הפורמט הזה בלבד.', 'transform.resetFormat': 'איפוס לערכי המקור', 'transform.keyframesMasterOnly': 'אנימציה נערכת במקור בלבד. חוזרים לתצוגת המקור כדי לערוך אותה.',
  'palette.placeholder': 'חיפוש פקודה…', 'palette.empty': 'לא נמצאה פקודה', 'palette.unavailable': 'לא זמין כעת',
  'shortcuts': 'קיצורי מקלדת', 'shortcuts.reset': 'איפוס לברירת מחדל', 'shortcuts.mouse': 'בעכבר על ציר הזמן: גרירת קליפ מזיזה אותו · גרירת קצה מקצרת או מאריכה · Ctrl + גרירת קצה שנוגע בקליפ שכן מזיזה את החיתוך ביניהם · Ctrl + גרירת קליפ שנוגע בשכנים משני צדדיו מחליקה אותו ביניהם · Alt בזמן גרירה מבטל הצמדה', 'shortcuts.press': 'הקישו צירוף מקשים…', 'shortcuts.change': 'שינוי קיצור', 'shortcuts.none': 'ללא קיצור', 'shortcuts.displaced': 'הקיצור הוסר מהפקודה',
  'group.transport': 'ניגון', 'group.edit': 'עריכה', 'group.history': 'היסטוריה', 'group.keyframe': 'קיפריימים', 'group.view': 'תצוגה', 'group.file': 'קובץ',
  'keyframes': 'קיפריימים', 'keyframes.animated': 'מונפש', 'transform.x': 'מיקום אופקי', 'transform.scale': 'קנה מידה', 'transform.rotation': 'סיבוב', 'transform.opacity': 'אטימות', 'close': 'סגירה',
  'follow.agent': 'מעקב אחרי הסוכן', 'presence.agentHere': 'הסוכן כאן',
  'op.rename_project': 'שינוי שם הפרויקט', 'op.import_asset': 'ייבוא מדיה', 'op.add_track': 'הוספת רצועה', 'op.add_clip': 'הוספת קליפ', 'op.add_text': 'הוספת טקסט', 'op.update_text': 'עריכת טקסט',
  'op.set_clip_transform': 'שינוי מיקום/גודל', 'op.set_clip_gain': 'שינוי עוצמה', 'op.move_clip': 'הזזת קליפ', 'op.trim_clip': 'חיתוך קצה', 'op.split_clip': 'פיצול קליפ', 'op.delete_clip': 'מחיקת קליפ',
  'op.set_keyframe': 'קיפריים', 'op.delete_keyframe': 'הסרת קיפריים', 'op.clear_keyframes': 'ניקוי קיפריימים', 'op.restore_entities': 'שחזור',
  'export.cancel': 'ביטול הייצוא', 'export.canceled': 'הייצוא בוטל', 'export.retry': 'ניסיון חוזר',
  'agents.pause': 'השהה סוכן', 'agents.resume': 'המשך סוכן', 'agents.paused': 'הסוכנים מושהים', 'proposals': 'הצעות', 'proposals.none': 'אין הצעות פתוחות', 'proposal.accept': 'אישור', 'proposal.reject': 'דחייה',
  'proposal.before': 'לפני', 'proposal.after': 'אחרי', 'proposal.stale': 'הפרויקט השתנה מאז ההצעה; היא לא הוחלה', 'proposal.from': 'הצעה מאת',
  'undo': 'ביטול', 'redo': 'ביצוע מחדש', 'undo.conflict': 'לא ניתן לבטל: הפריטים שונו מאז',
  'providers': 'ספקי AI (אופציונלי)', 'providers.notConfigured': 'ComfyUI לא מוגדר. העורך פועל במלואו גם בלעדיו.', 'providers.unreachable': 'ComfyUI מוגדר אך אינו זמין', 'providers.ready': 'ComfyUI מחובר', 'providers.smoke': 'בדיקת חיבור (ללא מודלים)', 'providers.running': 'מריץ…', 'providers.ok': 'הפלט אומת', 'providers.failed': 'הבדיקה נכשלה',
  'track.caption': 'כתוביות', 'transcript': 'תמלול', 'transcript.empty': 'אין תמלול לקליפ הזה. אפשר לייבא קובץ כתוביות, או לזהות את הדיבור אוטומטית אם הזיהוי מותקן במחשב הזה.', 'filler': 'מילות מילוי', 'filler.hint': 'חיפוש בתמלול של היסוסים (אה, אממ), מילה שנאמרה פעמיים ברצף, ומילים שתוסיפו. אלה הצעות בלבד; מזהי דיבור משמיטים לעיתים היסוסים, כך שרשימה ריקה אינה הוכחה שאין.', 'filler.extra': 'מילים נוספות לחיפוש (מופרדות בפסיק)', 'filler.find': 'חיפוש מילות מילוי', 'filler.none': 'לא נמצאו מילות מילוי בתמלול.', 'filler.count': 'נמצאו', 'filler.apply': 'הסרת כל מה שנמצא', 'filler.kind.hesitation': 'היסוס', 'filler.kind.repeat': 'חזרה', 'filler.kind.listed': 'מהרשימה', 'narration': 'קריינות מטקסט', 'narration.text': 'מה לומר (משפט, או תסריט שלם: כל משפט יהפוך לקליפ נפרד)', 'narration.run': 'יצירת קריינות במיקום הסמן', 'narration.working': 'יוצר קריינות…', 'narration.hint': 'קול מובנה של המודל. עברית בלי ניקוד מנוקדת אוטומטית; מילה שנקראה לא נכון אפשר לנקד ביד. יש להאזין לתוצאה לפני פרסום.', 'narration.ref.use': 'לדבר בקול מתוך הקלטה (שכפול קול)', 'narration.ref.from': 'הקול יילקח מ:', 'narration.ref.speaker': 'של מי הקול', 'narration.ref.consent': 'הצהרה: בעלי הקול הסכימו לשימוש הזה בקול שלהם', 'narration.ref.note': 'ההצהרה, השם והזמן נשמרים יחד עם הקובץ שנוצר. הדמיון לקול המקורי לא נבדק.', 'narration.ref.select': 'בחרו בציר הזמן קליפ עם לפחות 5 שניות של הקול הרצוי.', 'narration.modelMissing': 'מודל הקול עדיין לא הורד למחשב הזה.', 'narration.notConfigured': 'קריינות מטקסט אינה מותקנת במחשב הזה. ההתקנה מתוארת במסמך docs/INTEGRATIONS.md.', 'narration.engineBroken': 'מנוע הקריינות אינו פועל:', 'narration.done': 'הקריינות נוספה לציר הזמן. כדאי להאזין לה.', 'narration.failed': 'יצירת הקריינות נכשלה:', 'asr.run': 'זיהוי דיבור אוטומטי', 'asr.again': 'זיהוי מחדש (מחליף את התמלול)', 'asr.align': 'תזמון המילים לפי הקול (הטקסט נשאר)', 'asr.unsure': 'המזהה לא בטוח במילה הזאת', 'asr.all': 'זיהוי דיבור לכל הקבצים שאין להם תמלול', 'asr.all.started': 'משימות שהתחילו:', 'asr.aligned': 'המילים תוזמנו לפי הקול. משפטים שבהם חלק מהזמנים הם הערכה מסומנים כמשוערים.', 'asr.cancel': 'ביטול', 'asr.working': 'מזהה דיבור…', 'asr.notConfigured': 'זיהוי דיבור אוטומטי אינו מותקן במחשב הזה. ההתקנה מתוארת במסמך docs/INTEGRATIONS.md.', 'asr.engineBroken': 'מנוע זיהוי הדיבור אינו פועל:', 'asr.modelMissing': 'מודל הזיהוי עדיין לא הורד למחשב הזה.', 'asr.download': 'הורדת המודל', 'asr.downloading': 'מוריד את המודל…', 'asr.license': 'רישיון', 'asr.noSpeech': 'לא זוהה דיבור בקובץ, ולכן לא נוצר תמלול.', 'asr.done': 'התמלול נוצר בזיהוי אוטומטי. כדאי לעבור על הטקסט לפני פרסום.', 'asr.failed': 'הזיהוי נכשל:', 'asr.machine': 'זיהוי אוטומטי; ייתכנו שגיאות', 'asr.device.cpu': 'ירוץ על המעבד (איטי יותר)', 'asr.device.cuda': 'ירוץ על כרטיס המסך',
  'transcript.import': 'ייבוא קובץ תמלול', 'transcript.language': 'שפת התמלול', 'transcript.selectClip': 'בחרו קליפ מדיה כדי לייבא לו תמלול', 'transcript.phrase': 'משפט',
  'transcript.delete': 'מחיקת המילים שנבחרו', 'transcript.cutAnyway': 'חיתוך בכל זאת (משוער)', 'transcript.edit': 'עריכת טקסט', 'transcript.save': 'שמירה', 'transcript.cancel': 'ביטול', 'transcript.formatOnly': 'הניסוח יישמר רק לפורמט:', 'transcript.formatWorded': 'ניסוח לפורמט זה', 'transcript.formatReset': 'חזרה לניסוח הראשי',
  'transcript.approx': 'זמני מילים משוערים', 'transcript.segmentOnly': 'תזמון משפט בלבד', 'transcript.cutFailed': 'החיתוך לא בוצע', 'transcript.untimedSkipped': 'הקליפ {name} לא נחתך לפי ההקלטה: הוא מציג עותק שלא שומר על התזמון שלה',
  'boot.ownerKey': 'כדי לפתוח את העורך כבעלים יש להשתמש בקישור שהשרת מדפיס בעת ההפעלה. הקישור כולל מפתח סודי של המחשב הזה.', 'font.family': 'גופן', 'captions': 'כתוביות', 'caption.add': 'הוספת רצועת כתוביות', 'caption.preset': 'סגנון', 'caption.position': 'מיקום', 'caption.size': 'גודל', 'caption.color': 'צבע טקסט', 'caption.highlight': 'צבע הדגשה',
  'caption.preset.classic': 'קלאסי', 'caption.preset.karaoke': 'קריוקי', 'caption.preset.word-pop': 'מילה אחר מילה', 'caption.preset.box-highlight': 'הדגשה בתיבה', 'caption.preset.reveal': 'מילים מופיעות עם הדיבור', 'caption.preset.underline': 'קו מתחת למילה', 'caption.preset.dim-ahead': 'המילים הבאות עמומות', 'caption.entrance': 'כניסת מילה', 'caption.entrance.none': 'ללא', 'caption.entrance.fade': 'הופעה הדרגתית', 'caption.entrance.pop': 'קפיצה קלה',
  'caption.pos.bottom': 'למטה', 'caption.pos.top': 'למעלה', 'caption.pos.center': 'במרכז', 'captions.import': 'ייבוא קובץ כתוביות', 'captions.export.srt': 'ייצוא SRT', 'captions.export.vtt': 'ייצוא VTT',
  'op.add_caption_track': 'הוספת רצועת כתוביות', 'op.set_caption_style': 'עיצוב כתוביות', 'op.set_caption_cue_style': 'עיצוב כתובית אחת', 'op.reset_caption_cue_style': 'חזרה לסגנון הרצועה', 'op.add_cue': 'הוספת כתובית', 'op.update_cue': 'עריכת כתובית', 'op.merge_cues': 'מיזוג כתוביות', 'op.import_captions': 'ייבוא כתוביות',
  'op.set_transcript': 'הגדרת תמלול', 'op.import_transcript': 'ייבוא תמלול', 'op.correct_transcript': 'תיקון תמלול', 'op.retime_transcript_phrase': 'תזמון משפט בתמלול', 'op.cut_range': 'חיתוך טווח', 'op.delete_transcript_range': 'מחיקת מילים מהתמלול', 'op.animate_clip': 'אנימציית כניסה/יציאה',
  'silence': 'שקטים', 'silence.hint': 'אלה הצעות בלבד. דיבור שקט עלול להיות מזוהה בטעות כשקט, לכן כדאי לעבור על הרשימה לפני ההסרה.', 'silence.min': 'אורך שקט מינימלי (שניות)', 'silence.keep': 'להשאיר בקצוות (שניות)',
  'silence.find': 'חיפוש שקטים', 'silence.finding': 'מחפש…', 'silence.apply': 'הסרת השקטים', 'silence.count': 'שקטים שנמצאו', 'silence.none': 'לא נמצאו שקטים', 'silence.stale': 'הפרויקט השתנה, יש לחפש שוב',
  'inspector.tab.sound': 'סאונד', 'sound.tracks': 'רצועות שמע', 'sound.noTracks': 'אין רצועות שמע בפרויקט', 'sound.volume': 'עוצמה', 'sound.pan': 'איזון', 'sound.pan.center': 'מרכז', 'sound.pan.left': 'שמאל', 'sound.pan.right': 'ימין', 'sound.mute': 'השתקה',
  'sound.duck.under': 'להנמיך כשיש דיבור ב', 'sound.duck.db': 'עומק הנמכה (dB)', 'sound.duck.hint': 'ההנמכה עוקבת אחרי הדיבור בתמלול כשיש תמלול, ואחרת אחרי כל אורך הקליפ.',
  'sound.clip': 'הקליפ הנבחר', 'sound.fadeIn': 'פייד פנימה (שניות)', 'sound.fadeOut': 'פייד החוצה (שניות)',
  'sound.loudness': 'עוצמת שמע לייצוא', 'sound.loudness.target': 'יעד עוצמה', 'sound.loudness.off': 'כבוי', 'sound.loudness.social': 'וידאו חברתי', 'sound.loudness.podcast': 'פודקאסט / נייד', 'sound.loudness.broadcast': 'שידור',
  'sound.loudness.hint': 'הייצוא מחיל הגברה או הנמכה אחת על כל התערובת. אין דחיסה. התצוגה המקדימה מנגנת את התערובת ללא נרמול.',
  'sound.measure': 'מדידה', 'sound.measuring': 'מודד…', 'sound.result.lufs': 'עוצמה משולבת', 'sound.result.peak': 'שיא אמיתי', 'sound.result.range': 'טווח דינמי', 'sound.result.clip': 'חיתוך בלי נרמול', 'sound.result.clip.yes': 'כן, התערובת תתקלף', 'sound.result.clip.no': 'לא',
  'sound.result.gain': 'הגברה שהייצוא יחיל', 'sound.result.noTarget': 'אין יעד', 'sound.result.limited': 'ההגברה הוגבלה כדי לשמור על השיא האמיתי.', 'sound.result.silent': 'לא נמצא שמע למדידה.', 'sound.result.stale': 'הפרויקט השתנה מאז המדידה.',
  'sound.meter': 'מד עוצמה', 'sound.meter.idle': 'המד פעיל בזמן ניגון',
  'op.set_volume_keyframe': 'נקודת עוצמה', 'op.delete_volume_keyframe': 'הסרת נקודת עוצמה', 'sound.volume.level': 'עוצמה בסמן הניגון', 'sound.volume.add': 'נקודת עוצמה כאן', 'sound.volume.remove': 'הסרת הנקודה', 'sound.volume.clear': 'ניקוי הכול', 'sound.volume.key': 'נקודת עוצמה', 'sound.volume.line': 'קו העוצמה: לחיצה כפולה מוסיפה נקודה · Alt + גרירה מציירת את העוצמה', 'sound.volume.keyHelp': 'גרירה משנה עוצמה וזמן · חיצים מזיזים · S: מעבר רך או ישר עד הנקודה הבאה · Delete או לחיצה כפולה מסירים', 'sound.volume.smooth': 'מעבר רך מהנקודה הזו לבאה', 'sound.volume.hint': 'העוצמה נעה בקו ישר בין הנקודות. שינוי הערך יוצר נקודה בסמן הניגון.',
  'caption.scopeFormat': 'מיקום וגודל הכתוביות נערכים לפורמט הזה בלבד.', 'caption.resetFormat': 'חזרה להגדרות הראשיות',
  'notice.converted': 'הומר בייבוא', 'notice.reason.variable-frame-rate': 'קצב פריימים משתנה', 'notice.reason.rotation': 'סיבוב', 'notice.reason.codec': 'קידוד שאינו נתמך לעריכה', 'notice.reason.pixel-aspect': 'פיקסלים לא ריבועיים', 'notice.reason.still-format': 'פורמט תמונה שהומר ל-PNG', 'notice.reason.hdr': 'טווח דינמי גבוה (HDR) שהומר לטווח רגיל', 'notice.pictureLate': 'התמונה מתחילה מאוחר בקובץ (פריימים)', 'notice.soundLate': 'הצליל מתחיל מאוחר בקובץ', 'notice.soundEarly': 'הצליל מתחיל לפני תחילת הקובץ; תחילתו נחתכת', 'notice.colourUntagged': 'הקובץ אינו מציין את קידוד הצבע; הצבעים מוצגים לפי ניחוש הדפדפן',
  'import.encodingGuessed': 'הקובץ אינו מציין קידוד תווים; הוא נקרא כ־',
  'op.freeze_frame': 'הקפאת פריים', 'freeze.seconds': 'הקפאת הפריים בסמן הניגון (שניות)', 'freeze.apply': 'הקפאת פריים', 'freeze.hint': 'התמונה בסמן הניגון מוחזקת למשך הזמן שנבחר; כל מה שאחריה זז מאוחר יותר.', 'freeze.note': 'זהו פריים מוקפא: אפשר לקצר או להאריך אותו בגרירת הקצה.',
  'op.set_clip_speed': 'מהירות קליפ', 'speed.label': 'מהירות (×)', 'speed.keepPitch': 'לשמור על גובה הצליל (מתאים לדיבור ולמוזיקה, בערך בין חצי מהירות לכפולה)', 'speed.presets': 'מהירויות נפוצות', 'speed.hint': 'אורך הקליפ משתנה עם המהירות. גובה הצליל עולה ויורד יחד עם המהירות, אלא אם נבחר לשמור עליו.',
  'op.set_clip_fades': 'פייד לקליפ', 'op.set_track_audio': 'שמע רצועה', 'op.set_ducking': 'הנמכה אוטומטית', 'op.set_loudness_target': 'יעד עוצמה', 'op.set_timeline_behaviour': 'התנהגות ציר הזמן', 'op.ripple_delete_clips': 'מחיקה וסגירת הרווח', 'op.add_effect': 'הוספת אפקט', 'op.update_effect': 'עדכון אפקט', 'op.remove_effect': 'הסרת אפקט', 'op.set_clip_blend': 'מצב מיזוג', 'op.set_clip_mask': 'מסכה', 'op.set_transition': 'מעבר',
  'animate': 'אנימציית כניסה ויציאה', 'animate.in': 'כניסה', 'animate.out': 'יציאה', 'animate.frames': 'משך (פריימים)', 'animate.apply': 'החלה', 'animate.note': 'כניסה מחליפה רק את מה שנמצא בתחילת הקליפ, ויציאה רק את מה שבסופו (גם תנועה מספריית התנועות). צד שנשאר על "ללא" לא משתנה, וקיפריימים באמצע הקליפ נשמרים.',
  'animate.none': 'ללא', 'animate.fade': 'עמעום', 'animate.pop': 'קפיצה', 'animate.slide-up': 'החלקה מלמטה', 'animate.slide-down': 'החלקה מלמעלה', 'animate.slide-left': 'החלקה משמאל', 'animate.slide-right': 'החלקה מימין',
  'look': 'מראה', 'look.effects': 'אפקטים', 'look.effects.none': 'אין אפקטים על הקליפ', 'look.effect.add': 'הוספת אפקט…', 'look.effect.bypass': 'פעיל', 'look.effect.up': 'הזזה למעלה', 'look.effect.down': 'הזזה למטה', 'look.effect.remove': 'הסרת אפקט', 'look.blend': 'מצב מיזוג',
  'look.mask': 'מסכה', 'look.mask.enabled': 'מסכה פעילה', 'look.mask.shape': 'צורה', 'look.mask.rect': 'מלבן', 'look.mask.ellipse': 'אליפסה', 'look.mask.x': 'מיקום אופקי', 'look.mask.y': 'מיקום אנכי', 'look.mask.width': 'רוחב', 'look.mask.height': 'גובה', 'look.mask.radius': 'עיגול פינות', 'look.mask.feather': 'רכות קצוות', 'look.mask.invert': 'היפוך מסכה',
  'look.transition': 'מעבר', 'look.transition.type': 'סוג המעבר', 'look.transition.none': 'ללא', 'look.transition.frames': 'משך (פריימים)', 'look.transition.note': 'המעבר מתנגן בתחילת הקליפ הזה מעל הקליפ הקודם. כדי שיעבוד, חייב להישאר חומר מקור שלא בשימוש אחרי סוף הקליפ הקודם.',
  'look.cat.color': 'צבע', 'look.cat.blur': 'טשטוש', 'look.cat.light': 'אור', 'look.cat.stylize': 'סגנון', 'look.cat.digital': 'דיגיטלי', 'look.cat.key': 'הסרת רקע', 'look.cat.distort': 'עיוות', 'look.cat.motion': 'תנועה', 'look.cat.time': 'זמן', 'look.cat.overlay': 'שכבות־על', 'look.gpu.needed': 'דורש כרטיס מסך', 'look.looks': 'מראה צבע מוכן', 'look.looks.pick': 'בחירת מראה צבע…', 'look.looks.hint': 'מראה הוא כיוון מוכן של האפקט "תיקון צבע"; אחרי הבחירה אפשר לשנות כל ערך.', 'look.gpu.unavailable': 'בקליפ הזה יש אפקט שדורש כרטיס מסך, והוא אינו זמין בדפדפן הזה, לכן הקליפ מוצג בלעדיו. ייצוא יסרב עד שהאפקט יוסר או שכרטיס המסך יהיה זמין.',
  'lang.he': 'עברית', 'lang.en': 'אנגלית',
  'op.attach_analysis': 'שמירת ניתוח מדיה', 'op.attach_transcript': 'זיהוי דיבור אוטומטי', 'op.apply_look': 'החלת מראה צבע', 'op.apply_lut': 'החלת טבלת צבע (LUT)', 'op.apply_text_preset': 'החלת סגנון טקסט', 'op.apply_speed_curve': 'עקומת מהירות', 'op.set_text_animation': 'אנימציית טקסט', 'op.apply_layout': 'פריסת תמונות', 'op.apply_caption_look': 'החלת מראה כתוביות', 'op.remove_duplicate_caption_tracks': 'איחוד כתוביות כפולות', 'caption.look': 'מראה מוכן', 'caption.look.choose': 'בחירת מראה…', 'caption.look.needsWords': 'המראה הזה עוקב אחרי המילה הנאמרת, ולכן צריך תזמון מילים (זיהוי דיבור).', 'op.apply_motion_preset': 'החלת תנועה', 'timeline.actions': 'פעולות על הקליפ', 'timeline.actions.hint': 'בחרו קליפ כדי לפצל, למחוק או לשכפל. אפשר גם בלחיצה ימנית על הקליפ.', 'bar.split': 'פיצול', 'bar.delete': 'מחיקה', 'bar.duplicate': 'שכפול', 'bar.copy': 'העתקה', 'bar.paste': 'הדבקה', 'bar.cut': 'גזירה', 'clip.delete': 'מחיקת הקליפ מציר הזמן', 'text.preset': 'סגנון טקסט מוכן', 'text.preset.pick': 'בחירת סגנון…', 'op.attach_word_timing': 'תזמון מילים לפי הקול', 'op.edit_analysis': 'תיקון ניתוח מדיה', 'op.split_at_scenes': 'פיצול לפי חיתוכי סצנות',
  'analysis': 'ניתוח מדיה', 'analysis.note': 'אלה מדידות ללא בינה מלאכותית: חיתוכי תמונה נמצאים לפי שינוי חד בין פריימים, ופס הקצב מניח פעימה יציבה. מעברי התמזגות (דיזולב) אינם מזוהים.',
  'analysis.scenes': 'חיתוכי סצנות', 'analysis.beats': 'פעימות', 'analysis.none': 'טרם נמדד', 'analysis.method': 'שיטה', 'analysis.edited': 'נערך ידנית', 'analysis.bpm': 'קצב (BPM)', 'analysis.bars': 'תיבות', 'analysis.beatsPerBar': 'פעמות בתיבה', 'analysis.confidence': 'ביטחון',
  'analysis.lowConfidence': 'רמת הביטחון נמוכה: ייתכן שפס הקצב אינו אמין.',
  'analysis.runScenes': 'חיפוש חיתוכי סצנות', 'analysis.runBeats': 'חיפוש פעימות', 'analysis.running': 'מודד…', 'analysis.noVideo': 'לקובץ אין וידאו', 'analysis.noAudio': 'לקובץ אין שמע',
  'analysis.split': 'פיצול הקליפ לשוטים', 'analysis.splitNone': 'אין חיתוך סצנה בתוך הקליפ', 'analysis.addBeat': 'הוספת פעימה בסמן', 'analysis.removeBeat': 'הסרת הפעימה הקרובה', 'analysis.addCut': 'הוספת חיתוך בסמן', 'analysis.removeCut': 'הסרת החיתוך הקרוב',
  'inspector.tab.deliver': 'מסירה', 'format.switch': 'פורמט תצוגה', 'format.badge': 'תצוגת פורמט: גרירה והגדלה בקנבס משפיעות על הפורמט הזה בלבד. עריכות בציר הזמן משנות את המקור.', 'format.safeArea': 'אזור בטוח',
  'deliver.master': 'מקור', 'deliver.formats': 'פורמטים מקושרים', 'deliver.formats.note': 'כל פורמט מציג את העריכה הראשית בצורה אחרת; שינויי מיקום וגודל הם לפורמט בלבד.', 'deliver.add': 'הוספת פורמט', 'deliver.none': 'אין עדיין פורמטים מקושרים',
  'deliver.fit': 'התאמה', 'deliver.fit.contain': 'הכל בפריים', 'deliver.fit.cover': 'מילוי פריים', 'deliver.overrides': 'התאמות', 'deliver.view': 'הצגה', 'deliver.remove': 'הסרה', 'deliver.hide': 'הסתרה בפורמט הזה', 'deliver.clear': 'ניקוי התאמה',
  'deliver.preflight': 'בדיקה לפני ייצוא', 'deliver.preflight.for': 'הפלט הנבדק', 'deliver.check': 'הרצת בדיקה', 'deliver.checking': 'בודק…', 'deliver.ok': 'ללא חסימות', 'deliver.notok': 'יש חסימות', 'deliver.blockers': 'חסימות', 'deliver.warnings': 'אזהרות', 'deliver.notes': 'הערות', 'deliver.stale': 'הפרויקט השתנה, הריצו שוב',
  'deliver.severity.blocker': 'חסימה', 'deliver.severity.warning': 'אזהרה', 'deliver.severity.note': 'הערה',
  'archive.title': 'ארכיון פרויקט', 'archive.note': 'קובץ אחד עם הפרויקט וכל המדיה שלו, להעברה למחשב אחר או לגיבוי. היסטוריית העריכה אינה נכללת.', 'archive.download': 'הורדת ארכיון', 'archive.import': 'ייבוא ארכיון כפרויקט חדש',
  'deliver.export': 'ייצוא', 'deliver.export.this': 'ייצוא הפורמט', 'deliver.export.all': 'ייצוא כל הפורמטים',
  'marker.color.blue': 'כחול', 'marker.color.green': 'ירוק', 'marker.color.yellow': 'צהוב', 'marker.color.red': 'אדום', 'marker.color.purple': 'סגול',
  'op.add_marker': 'הוספת סמן', 'op.update_marker': 'עדכון סמן', 'op.remove_marker': 'הסרת סמן', 'marker.add': 'הוספת סמן', 'marker.next': 'הסמן הבא', 'marker.prev': 'הסמן הקודם', 'marker.label': 'שם הסמן', 'marker.color': 'צבע', 'marker.remove': 'הסרת הסמן', 'marker.unnamed': 'סמן', 'marker.edit': 'עריכת סמן', 'marker.close': 'סגירה',
  'op.add_variant': 'הוספת פורמט', 'op.update_variant': 'עדכון פורמט', 'op.remove_variant': 'הסרת פורמט', 'op.set_variant_override': 'התאמה לפורמט', 'op.set_variant_phrase_text': 'ניסוח משפט בפורמט',
  // AI-model wave (ADR-0017): operations and their error codes
  'op.replace_clip_asset': 'הקליפ מציג גרסה מעובדת של הקובץ שלו', 'op.attach_translation': 'תרגום מכונה של הכתוביות', 'op.review_translation': 'סימון בדיקה של תרגום',
  'error.code.not_time_preserving': 'הקובץ החדש אינו שומר על התזמון של המקור', 'error.code.range_not_covered': 'הקובץ החדש אינו מכסה את כל הקטע שהקליפ משתמש בו', 'error.code.untimed_copy': 'קליפ מציג עותק של ההקלטה שאינו שומר על התזמון שלה',
  // AI-model wave (ADR-0017), the editor and agent surface: setup states, error codes, portrait blur, translation review
  'ai.setup.ready': 'מוכן להרצה', 'ai.setup.provider_not_configured': 'ComfyUI לא מחובר', 'ai.setup.provider_unreachable': 'ComfyUI מוגדר אבל לא עונה',
  'ai.setup.engine_not_configured': 'המנוע של הכלי לא מוגדר במחשב הזה', 'ai.setup.engine_not_working': 'המנוע של הכלי מוגדר אבל לא עובד', 'ai.setup.engine_unverified': 'המנוע של הכלי אינו גרסה שנבדקה (החתימה שלו לא מוכרת)',
  'ai.setup.model_missing': 'חסרים קובצי מודל', 'ai.setup.licence_blocked': 'הרישיון של המודל לא מאפשר שימוש בפרופיל הזה', 'ai.setup.host_not_allowed': 'האתר שממנו מורידים את המודל אינו ברשימת האתרים המותרים',
  'ai.setup.disk_insufficient': 'אין מספיק מקום פנוי בדיסק',
  'error.code.output_not_editable': 'את התוצאה אי אפשר לקרוא כקובץ שאפשר לערוך, ולכן היא לא נשמרה', 'error.code.output_invalid': 'התוצאה לא עברה את הבדיקה, ולכן היא לא נשמרה',
  'error.code.engine_unverified': 'המנוע של הכלי אינו גרסה שנבדקה', 'error.code.engine_not_configured': 'המנוע של הכלי לא מוגדר', 'error.code.engine_not_working': 'המנוע של הכלי לא עובד',
  'error.code.host_not_allowed': 'האתר אינו ברשימת האתרים המותרים', 'error.code.disk_insufficient': 'אין מספיק מקום פנוי בדיסק',
  'error.code.model_not_ready': 'קובצי המודל אינם מוכנים', 'error.code.provider_not_configured': 'ComfyUI לא מחובר', 'error.code.provider_unreachable': 'ComfyUI לא עונה',
  'error.code.capability_blocked': 'הכלי חסום בפרופיל הזה', 'error.code.confirm_long_run': 'ריצה ארוכה צריכה אישור מפורש', 'error.code.first_run_limit': 'עד שהמהירות נמדדת במחשב הזה, ריצה ראשונה מוגבלת במספר הפריימים',
  'error.code.input_too_large': 'המקור גדול מדי לכלי הזה במחשב הזה', 'error.code.scratch_budget_exceeded': 'אין מספיק מקום לקבצים הזמניים של הריצה', 'error.code.output_rate_too_high': 'קצב הפריימים של התוצאה היה גבוה מדי',
  'error.code.agent_limit': 'הריצה חורגת מהמגבלה של סוכנים', 'error.code.apply_not_supported': 'הכלי לא יכול להחיל את התוצאה בדרך הזו', 'error.code.source_required': 'צריך לבחור מקור לכלי',
  'error.code.language_mismatch': 'שפת התמלול לא מתאימה לכלי הזה', 'error.code.nothing_to_translate': 'אין טקסט לתרגם', 'error.code.too_many_phrases': 'יותר מדי משפטים לריצה אחת',
  'error.code.mono_like_source': 'הקול כמעט זהה בשני הערוצים, ולכן אין ממה להפריד את השירה', 'error.code.models_already_ready': 'כל קובצי המודל כבר נמצאים ונבדקו', 'error.code.download_size_mismatch': 'גודל ההורדה השתנה מאז שהוצג; יש לבדוק שוב',
  'op.portrait_blur': 'טשטוש רקע לתמונה',
  'ai.review.title': 'בדיקת תרגום', 'ai.review.variant': 'תרגום לבדיקה', 'ai.review.source': 'מקור', 'ai.review.translation': 'תרגום', 'ai.review.machine': 'תרגום מכונה · לא נבדק',
  'ai.review.reviewed': 'נבדק', 'ai.review.reviewedBy': 'נבדק על ידי', 'ai.review.mark': 'סימון כנבדק', 'ai.review.unmark': 'החזרה למצב ממתין לבדיקה', 'ai.review.ownerOnly': 'רק בעל הפרויקט יכול לסמן תרגום כנבדק.',
  'ai.review.marked': 'התרגום סומן כנבדק.', 'ai.review.unmarked': 'התרגום חזר למצב ממתין לבדיקה.', 'ai.review.markFailed': 'הסימון לא נשמר',
  'ai.review.stale': 'המקור השתנה אחרי התרגום', 'ai.review.fast': 'מהיר מדי לקריאה', 'ai.review.missing': 'אין תרגום למשפט הזה', 'ai.review.cps': 'תווים בשנייה',
  'ai.review.limit': 'קצב קריאה מרבי (תווים בשנייה)', 'ai.review.limitHint': 'הגדרה של הדפדפן הזה לכל שפה בנפרד; אין מספר אחד שמתאים לכל שפה.',
  'ai.review.edit': 'עריכת התרגום', 'ai.review.save': 'שמירה', 'ai.review.cancel': 'ביטול', 'ai.review.editNote': 'שינוי בנוסח מחזיר תרגום שנבדק למצב «ממתין לבדיקה».',
  'ai.review.before': 'לפני ייצוא', 'ai.review.beforeNone': 'אין בתרגום הזה משפטים פתוחים.', 'ai.review.unreviewed': 'בני אדם עוד לא קראו את התרגום הזה', 'ai.review.show': 'מעבר למשפט',
  'ai.review.phrase': 'משפט', 'ai.review.cue': 'כתובית', 'ai.review.engine': 'נוצר על ידי', 'ai.review.attribution': 'ייחוס',
  'inspector.tab.recipes': 'מתכונים', 'op.apply_recipe': 'הפעלת מתכון',
  'recipes.intro': 'מתכונים הם עריכות רב-שלביות לפי כללים, שנבנות ממידע שכבר נמצא בפרויקט. תכנון מתכון והפעלתו אינם מריצים מודל בינה מלאכותית; טשטוש רקע לתמונה משתמש בחיתוך שכלי הסרת הרקע (מודל AI) יצר קודם. כל מתכון מופעל כצעד אחד שאפשר לבטל, וכל מה שנוצר נשאר ניתן לעריכה.',
  'recipes.needs': 'דרישות', 'recipes.plan': 'תצוגה מקדימה', 'recipes.planning': 'מתכנן…', 'recipes.apply': 'הפעלה', 'recipes.applying': 'מפעיל…',
  'recipes.steps': 'שלבים', 'recipes.basis': 'מבוסס על', 'recipes.alternatives': 'חלופות', 'recipes.stale': 'הפרויקט השתנה מאז התכנון, הריצו תצוגה מקדימה שוב.',
  'recipes.applied': 'הופעל', 'recipes.created': 'אובייקטים נוצרו',
  'recipes.music': 'קליפ מוזיקה', 'recipes.music.none': 'אין קליפ שמע בציר הזמן', 'recipes.pictures': 'תמונות ווידאו לחיתוך', 'recipes.pictures.none': 'אין תמונות או וידאו בפרויקט',
  'recipes.every': 'חיתוך כל N (פעימות או תיבות)', 'recipes.cutOn': 'לחתוך על', 'recipes.cutOn.beats': 'פעימות', 'recipes.cutOn.bars': 'תחילות תיבה (אם נמצאו בניתוח)', 'recipes.order': 'סדר', 'recipes.order.sequence': 'לפי הסדר', 'recipes.order.reverse': 'הפוך', 'recipes.order.shuffle': 'אקראי',
  'recipes.profiles': 'פורמטים', 'recipes.captions': 'כתוביות מהתמלול', 'recipes.loudness': 'יעד עוצמה', 'recipes.loudness.off': 'ללא',
  'recipes.speechAsset': 'הקלטת דיבור', 'recipes.speechAsset.none': 'אין קובץ שמע בפרויקט', 'recipes.keepSeconds': 'שניות שקט שנשארות בכל חיתוך',
  'recipes.pictureClip': 'קליפ תמונה', 'recipes.pictureClip.none': 'אין קליפ של תמונה סטטית בציר הזמן', 'recipes.cutout': 'חיתוך הדמות',
  'recipes.cutout.none': 'לתמונה הזו אין עדיין חיתוך. הריצו קודם את הסרת הרקע בכלי AI (לשונית תמונה).', 'recipes.radius': 'עוצמת הטשטוש (% מגובה התמונה)',
  'recipes.desc.beat-montage': 'חיתוך בין התמונות שנבחרו על פעימות קליפ מוזיקה.',
  'recipes.desc.social-pack': 'הוספת פורמטי הפלט הנפוצים, כתוביות מהתמלול ויעד עוצמה. מה שכבר קיים מדולג.',
  'recipes.desc.tidy-speech': 'הסרת שקטים שנמדדו מהקלטת דיבור בכל הרצועות, הגדרת יעד עוצמה והצגת התמלול ככתוביות.',
  'recipes.desc.portrait-blur': 'טשטוש הרקע של תמונה סטטית מאחורי הדמות: הקליפ מציג את החיתוך של הדמות, ועותק מטושטש של התמונה מונח ברצועה חדשה ממש מתחתיו, באותו תזמון, מיקום ונקודות מפתח. את עוצמת הטשטוש אפשר לשנות אחר כך.',
  'recipes.needs.portrait-blur': 'חיתוך של התמונה (הדמות בלי הרקע) שנוצר בכלי הסרת הרקע (כלי AI)',
  'recipes.needs.beat-montage': 'ניתוח פעימות של קובץ המוזיקה', 'recipes.needs.social-pack': 'אין דרישות; כתוביות דורשות תמלול', 'recipes.needs.tidy-speech': 'מדידת שקטים (השרת מבצע אותה בעת התכנון)',
  'recipes.runs': 'הפעלות קודמות', 'recipes.runs.none': 'עדיין לא הופעל מתכון', 'recipes.regenerate': 'יצירה מחדש', 'recipes.regenerating': 'יוצר מחדש…', 'recipes.replaced': 'הוחלפו', 'recipes.kept': 'נשארו כי נערכו ידנית', 'recipes.removed': 'נשארו ריקים כי נמחקו ידנית', 'recipes.movedBack': 'חזרו לפעימות אחרי שזזו בגלל מחיקה', 'recipes.restoreRemoved': 'החזרת החלקים שנמחקו',
  'analysis.outside': 'הסמן מחוץ לקליפ', 'analysis.measuredOn': 'נמדד בקובץ המקור', 'analysis.measuredOnEdit': 'תיקון כאן נשמר שם, וחל על כל עותק ששומר על התזמון.', 'analysis.nothingToRemove': 'אין מה להסיר', 'snap.beats': 'הצמדה לפעימות וחיתוכים', 'timeline.markers.truncated': 'מוצגים 3000 הסמנים הראשונים בלבד',
  'op.set_audio_crossfade': 'מעבר חלק בין קליפים',
  'sound.crossfade': 'מעבר חלק (שניות)', 'sound.crossfade.apply': 'החלת מעבר חלק', 'sound.crossfade.hint': 'נכנס בפייד מהקליפ שנגמר היכן שהקליפ הזה מתחיל. 0 מסיר אותו.',
  'projects.open': 'פרויקטים', 'projects.title': 'פרויקטים', 'projects.close': 'סגירה', 'projects.loading': 'טוען…', 'projects.empty': 'אין פרויקטים', 'projects.current': 'הפרויקט הנוכחי',
  'projects.openBtn': 'פתיחה', 'projects.new': 'פרויקט חדש', 'projects.new.name': 'שם הפרויקט', 'projects.new.create': 'יצירה ופתיחה', 'projects.revision': 'גרסה',
  'projects.delete': 'מחיקה', 'projects.delete.warn': 'המחיקה סופית: ההיסטוריה והייצואים של הפרויקט יימחקו. כדי לשמור עותק, הורידו קודם את הארכיון.', 'projects.delete.archive': 'הורדת ארכיון', 'projects.delete.type': 'הקלידו את שם הפרויקט במדויק כדי לאשר', 'projects.delete.apply': 'מחיקה סופית', 'projects.delete.cancel': 'ביטול',
  'storage.total': 'סך הכול בשימוש',
  'backup.title': 'גיבוי אוטומטי', 'backup.off': 'כבוי. כדי להפעיל, בחרו תיקיית גיבוי בהגדרות.', 'backup.every': 'כל', 'backup.hours': 'שעות', 'backup.keep': 'גרסאות נשמרות', 'backup.last': 'גיבוי אחרון', 'backup.never': 'עדיין לא בוצע', 'backup.failed': 'נכשל', 'backup.next': 'הגיבוי הבא', 'backup.now': 'גבה עכשיו', 'backup.snapshots': 'גרסאות קיימות',
  'storage.title': 'אחסון', 'storage.projects': 'פרויקטים', 'storage.database': 'מסד נתונים', 'storage.media': 'קבצי מדיה', 'storage.exports': 'ייצואים', 'storage.unreferenced': 'מדיה שאינה בשימוש', 'storage.tooNew': 'חדשים מכדי להחליט', 'storage.rule': 'כלל', 'storage.check': 'בדיקה מה אפשר להסיר', 'storage.wouldRemove': 'ניתן להסיר', 'storage.apply': 'הסרת מדיה שאינה בשימוש', 'storage.removed': 'הוסרו', 'storage.files': 'קבצים',
  'access.title': 'גישת סוכנים', 'access.intro': 'סוכן חיצוני מתחבר עם אסימון גישה. כאן קובעים מה מותר לו, ואפשר לבטל בכל רגע.', 'access.empty': 'אין הרשאות סוכנים', 'access.revoke': 'ביטול הרשאה',
  'access.mode.observe': 'צפייה', 'access.mode.propose': 'הצעות', 'access.mode.edit': 'עריכה', 'access.mode.autopilot': 'טייס אוטומטי',
  'access.mode.observe.hint': 'רואה את הפרויקט בלבד, לא משנה דבר.', 'access.mode.propose.hint': 'מציע שינויים; שום דבר לא משתנה עד שתאשרו.', 'access.mode.edit.hint': 'עורך ישירות; אפשר לבטל בכל שלב.', 'access.mode.autopilot.hint': 'פועל באופן עצמאי, כולל פעולות בתקציב מוגדר.',
  'access.scope.this': 'פרויקט זה בלבד', 'access.scope.project': 'פרויקט מסוים', 'access.scope.all': 'כל הפרויקטים', 'access.status.active': 'פעילה', 'access.status.revoked': 'בוטלה', 'access.status.expired': 'פגה',
  'access.rpm': 'מגבלת בקשות לדקה (לא חובה)', 'access.rpm.hint': 'ריק = ללא מגבלה משלה. מגן על העורך מפני סוכן שנתקע בלולאה.', 'access.rpm.unit': 'בקשות לדקה',
  'access.epd': 'מגבלת ייצואים ל-24 שעות (לא חובה)', 'access.epd.unit': 'ייצואים ביום',
  'access.create': 'הרשאה חדשה', 'access.name': 'שם', 'access.mode': 'רמת גישה', 'access.thisProject': 'הגבלה לפרויקט זה', 'access.budget': 'תקציב (יחידות מטבע שלמות)', 'access.budget.hint': 'בגרסה זו שום דבר עדיין לא עולה כסף.', 'access.createBtn': 'יצירת הרשאה',
  'access.token.title': 'אסימון הגישה', 'access.token.once': 'האסימון מוצג פעם אחת בלבד ולא יוצג שוב. העתיקו אותו עכשיו.', 'access.token.copy': 'העתקה', 'access.token.copied': 'הועתק', 'access.token.endpoint': 'כתובת MCP', 'access.token.usage': 'שולחים את האסימון בכותרת Authorization: Bearer …', 'access.token.dismiss': 'סיימתי, הסתרת האסימון',
  // sound effects («אפקטי קול», ADR-0010); distinct from the sound library («צלילים»)
  'sound.fx': 'אפקטי קול', 'sound.fx.open': 'אפקטי קול…', 'sound.fx.voice': 'דמות קול', 'sound.fx.space': 'חלל', 'sound.fx.tone': 'צליל', 'sound.fx.none': 'ללא',
  'sound.fx.listen': 'השמעה לדוגמה', 'sound.fx.notSaved': '(לא נשמר)', 'sound.fx.active': 'האפקטים בקליפ', 'sound.fx.empty': 'אין אפקטי קול בקליפ הזה.',
  'sound.fx.order': 'הסדר קבוע: האפקטים פועלים תמיד בסדר הזה, בלי קשר לסדר שבו נבחרו.', 'sound.fx.on': 'פעיל', 'sound.fx.settings': 'הגדרות', 'sound.fx.remove': 'הסרת',
  'sound.fx.presets': 'מתכונים מוכנים', 'sound.fx.presets.pick': 'בחירת מתכון…', 'sound.fx.presets.clear': 'הסרת כל אפקטי הקול', 'sound.fx.presets.hint': 'מתכון מחליף בפעולה אחת את כל אפקטי הקול של הקליפ.',
  'sound.fx.tail.before': 'הצליל ממשיך להדהד עוד', 'sound.fx.tail.after': 'שניות אחרי סוף הקליפ.', 'sound.fx.tailCut.before': 'הזנב נקטע בסוף הסרטון אחרי', 'sound.fx.tailCut.after': 'שניות.',
  'sound.fx.tailCut.none': 'הסרטון נגמר עם סוף הקליפ, ולכן ההד שאחריו לא יישמע.',
  'sound.fx.bypass': 'השוואה בלי אפקטים', 'sound.fx.bypass.hint': 'בתצוגה המקדימה בלבד: כל הקליפים נשמעים בלי אפקטי קול. לא נשמר בפרויקט.',
  'sound.fx.applyTrack': 'החלה על כל הקליפים ברצועה', 'sound.fx.applyTrack.hint': 'אפקטי הקול של שאר קליפי הקול ברצועה מוחלפים באלה של הקליפ הזה.',
  'sound.fx.blocked': 'אפקטי קול עדיין לא פועלים על קול ששומר על גובה הצליל במהירות אחרת, או שהמהירות שלו משתנה בהדרגה.', 'sound.fx.locked': 'הרצועה נעולה; יש לבטל את הנעילה כדי לשנות את אפקטי הקול.',
  'sound.fx.mono': 'למקור מונו אין צד סטריאו, ולכן לרוחב הסטריאו אין השפעה עליו.', 'sound.fx.unavailable': 'בדפדפן הזה הקליפ מתנגן בתצוגה המקדימה בלי אפקטי הקול שלו:',
  'sound.fx.unavailable.title': 'קליפים שמתנגנים כרגע בתצוגה המקדימה בלי אפקטי הקול שלהם:', 'sound.fx.dsp': 'אפקטים של עיבוד צליל, לא המרת קול. אותו עיבוד בתצוגה המקדימה ובייצוא.',
  'sound.fx.seconds': 'שניות', 'timeline.fx': 'אפקטים', 'timeline.fx.tail': 'זנב',
  'op.add_audio_effect': 'הוספת אפקט קול', 'op.update_audio_effect': 'עדכון אפקט קול', 'op.remove_audio_effect': 'הסרת אפקט קול', 'op.apply_audio_preset': 'מתכון אפקטי קול', 'op.copy_audio_effects': 'העתקת אפקטי קול',
  // motion tracking (ADR-0015): operation names and the refusal headlines of the tracking job; the panels' own strings are in apps/web/src/editor/tracking.strings.ts (mtrack.*, follow.*, redact.*)
  'op.create_motion_track': 'יצירת מסלול מעקב', 'op.attach_motion_track': 'שמירת תוצאת מעקב תנועה', 'op.edit_motion_track': 'תיקון מסלול מעקב', 'op.remove_motion_track': 'מחיקת מסלול מעקב', 'op.set_clip_follow': 'מעקב קליפ אחרי תנועה', 'op.set_redact_region': 'אזור פרטיות',
  'error.code.no_video': 'אין בקובץ תמונה נעה', 'error.code.would_discard_edits': 'המסלול תוקן ביד', 'error.code.tracking_in_progress': 'המעקב כבר רץ', 'error.code.range_too_long': 'הקטע ארוך מדי למעקב אחד', 'error.code.track_changed': 'המסלול השתנה בזמן המעקב', 'error.code.frame_count_mismatch': 'מספר הפריימים שנקראו שונה מהצפוי', 'error.code.no_anchor': 'אין נקודת התחלה בקטע', 'error.code.tracking_unavailable': 'המעקב אינו זמין',
  ...VISUAL_WAVE_HE,
  ...TEMPLATES_HE,
  ...TREND_PACK_HE,
  ...CLEANUP_WAVE_HE,
  ...LIFELINE_HE,
  ...PACKS_HE,
  ...PEOPLE_HE,
  ...PHONE_DROP_HE,
  ...RENDER_CACHE_HE,
  ...FAMILY_FILM_HE,
  ...SHORTS_HE,
  ...KEYFRAMES_WAVE_HE,
  ...MULTICAM_HE,
  ...PERFORM_HE,
  ...COMMAND_BAR_HE,
  ...LIBRARY_HE,
  ...SEND_HE,
  ...CRAFT_HE,
  ...STABILISE_HE,
  ...DRAWN_HE,
  ...TRIPMAP_HE,
  ...INK_HE,
  ...PEARLS_HE,
  ...STORY_HE,
  ...GROWING_HE,
  ...TEACH_HE,
  ...AUTONOMY_HE,
  ...BEHIND_HE,
  ...MUSICFIT_HE,
  ...AUDIENCES_HE,
  ...LIVING_HE,
  ...MADE_HE,
  ...ENGINES_HE,
  ...SOURCES_HE,
  ...UNDERSTAND_HE,
  ...FOOTAGE_HE,
  ...PICMODELS_HE,
  ...INSTRUMENTS_HE,
  ...BOOTH_HE,
  ...COVER_HE,
  ...OWNTEMPLATE_HE,
  ...GRADE_HE,
  ...QC_HE,
  ...AGENT_HE,
  ...PICKUP_HE,
  ...PUBLISH_HE,
  ...SOUND_DESIGN_HE,
  ...SKILLS_HE,
  ...CAPTURE_HE,
  ...INTERCHANGE_HE,
  ...SUBJECT_HE,
  ...GENERATE_HE,
};
export const en: Record<keyof typeof he, string> = {
  'app.loading': 'Loading…', 'lang.toggle': 'עברית', 'lang.label': 'Interface language',
  'save.saved': 'Saved', 'save.saving': 'Saving…', 'save.offline': 'Offline', 'save.conflict': 'Conflict — reloaded',
  // photosensitivity check of an export (ADR-0009)
  'flash.pass': 'Flash check: none found', 'flash.passTitle': 'The video was checked: no stretch flashes more than three times a second over a large area', 'flash.fail': 'Dangerous flashing found', 'flash.failIntro': 'In these stretches the picture flashes more than three times a second over a large area, which can trigger seizures in sensitive viewers. The export was not changed; you can fix them and export again.', 'flash.general': 'flashing', 'flash.red': 'red flashing', 'flash.perSecond': 'a second', 'flash.perSecondArea': 'a second over the failing area', 'flash.area': 'of the screen', 'flash.jump': 'Go to this stretch', 'flash.method': 'The check is an approximation (WCAG 2.3.1), not a certification.',
  'revision': 'Revision', 'export': 'Export', 'export.running': 'Exporting…', 'export.done': 'Download the video again', 'export.finished': 'Export finished; the file was saved to Downloads', 'export.failed': 'Export failed',
  'media': 'Media', 'media.import': 'Import file', 'media.uploading': 'Uploading…', 'media.empty': 'No media yet. Import a video or audio file.', 'media.add': 'Add to timeline', 'media.dragHint': 'You can also drag the file onto the timeline', 'media.unsupported': 'Unsupported file',
  'text': 'Text', 'text.add': 'Add text', 'text.default': 'New text', 'text.content': 'Content', 'text.size': 'Size', 'text.y': 'Vertical position',
  'inspector': 'Inspector', 'inspector.tab.clip': 'Clip', 'inspector.tab.speech': 'Speech', 'inspector.tab.captions': 'Captions', 'inspector.tab.review': 'Review', 'inspector.tab.all': 'Show all', 'inspector.tab.review.badge': 'open proposals', 'inspector.none': 'Select a clip on the timeline', 'clip.start': 'Start', 'clip.duration': 'Duration',
  'split': 'Split', 'delete': 'Delete', 'trim.start': 'Trim start to playhead', 'trim.end': 'Trim end to playhead',
  'play': 'Play', 'pause': 'Pause', 'frame.prev': 'Previous frame', 'frame.next': 'Next frame', 'preview': 'Preview',
  'timeline': 'Timeline', 'activity': 'Activity', 'activity.empty': 'No activity yet', 'actor.user': 'You', 'actor.agent': 'Agent', 'actor.otherTab': 'In another tab', 'session.lost': 'This tab\'s connection is no longer valid: the editor\'s key was changed, the connection expired, or a backup was restored. To continue, open the editor link again (the link the editor prints or opens when it starts). Saved work is not lost.',
  'error.generic': 'The action failed', 'error.code.lease_lost': 'The server restarted while a browser tab was exporting the film, and the export did not finish. You can start it again.', 'error.code.incompatible': 'That does not apply to this item', 'error.code.speech_not_ready': 'Speech recognition is not ready', 'error.code.voice_not_ready': 'Narration is not ready', 'error.code.would_replace_transcript': 'This file already has a transcript', 'error.code.consent_required': 'A consent statement from the voice\'s owner is needed', 'error.code.human_approval_required': 'This needs the project owner', 'error.code.reference_too_short': 'The recording is too short to be a reference voice', 'error.code.script_too_long': 'The script is too long for one request', 'error.code.no_transcript': 'This file has no transcript', 'error.code.already_timed': 'Every word already has a time', 'error.code.not_found': 'Item not found', 'error.code.invalid_args': 'Value not accepted', 'error.code.out_of_bounds': 'Outside the allowed range', 'error.code.track_locked': 'The track is locked', 'error.code.overlap': 'No free room on the track', 'error.code.stale_revision': 'The project changed in the meantime', 'error.code.render_blocked': 'Export is not possible right now', 'error.code.missing_media': 'The media file is missing', 'error.code.storage_quota_exceeded': 'Not enough storage', 'error.code.upload_too_large': 'The file is too large', 'error.code.request_too_large': 'The request is too large: send it as several smaller requests', 'error.code.empty_upload': 'The file is empty', 'error.code.renderer_unavailable': 'The export engine is unavailable', 'error.code.insufficient_scope': 'Not permitted', 'error.code.owner_required': 'Only the owner can do this', 'error.code.unauthenticated': 'Please sign in again', 'error.code.analysis_unavailable': 'Analysis is unavailable', 'error.code.analysis_failed': 'Analysis failed', 'error.code.no_audio': 'The file has no sound', 'error.code.rate_limited': 'Too many requests, try again in a moment', 'error.code.export_quota_exceeded': 'Daily export quota used up', 'track.video': 'Video', 'track.audio': 'Audio', 'track.text': 'Text',
  'phase0.badge': 'Phase 0 — feasibility proof',
  'text.formatOnly.hint': 'Changing the wording or size here applies to this format only.', 'text.formatOnly.set': 'This format has its own wording or size.', 'text.formatOnly.reset': 'Back to the master text',
  'approvals': 'Requests waiting for your approval', 'approval.modelDownload': 'Download model files', 'approval.size': 'Download size', 'approval.expires': 'Request expires at', 'approval.approve': 'Approve and start download',
  'source.open': 'View and pick a range', 'source.title': 'Source viewer', 'source.picture': 'Source picture', 'source.position': 'Position in the file', 'source.markIn': 'Mark in', 'source.markOut': 'Mark out', 'source.clear': 'Whole file', 'source.range': 'Range to add', 'source.frames': 'frames', 'source.add': 'Add this range at the end of the timeline', 'source.insert': 'Insert at the playhead (pushes the rest later)', 'source.overwrite': 'Overwrite at the playhead (replaces what is there)', 'source.target.picture': 'Picture goes to track', 'source.target.sound': 'Sound goes to track', 'source.target.auto': 'Automatic (first free track)',
  'cmd.slipLater': 'Slip content one frame later', 'cmd.slipEarlier': 'Slip content one frame earlier', 'cmd.slipLater10': 'Slip content 10 frames later', 'cmd.slipEarlier10': 'Slip content 10 frames earlier',
  'cue.text': 'Caption text', 'cue.formatOnly.hint': 'Changing the text here applies to this format only.', 'cue.formatOnly.set': 'This caption has its own wording in this format.',
  'cmd.closeGaps': 'Close empty gaps in the timeline',
  'workspace': 'Workspace', 'workspace.pro': 'Pro', 'workspace.quick': 'Quick', 'workspace.custom': 'Custom', 'workspace.custom.choose': 'Panels in the custom workspace', 'scopes.title': 'Scopes', 'scopes.histogram': 'Histogram (red, green, blue)', 'scopes.waveform': 'Luma waveform (left to right as in the picture)', 'scopes.range': 'Luma range', 'scopes.mean': 'Average luma', 'scopes.crushed': 'Crushed blacks', 'scopes.clipped': 'Clipped whites', 'scopes.vectorscope': 'Vectorscope (hue = direction, saturation = distance from the centre)', 'scopes.saturation': 'Average saturation', 'scopes.note': 'Measured from the frame shown in the preview, in values 0–255.', 'workspace.motion': 'Motion', 'workspace.color': 'Color', 'workspace.motion.note': 'Motion workspace: position, size, keyframes, speed and entrances.', 'workspace.color.note': 'Color workspace: effects, blend, mask and transition.', 'workspace.color.none': 'Select one picture or title clip to edit its look.', 'workspace.captions': 'Captions', 'workspace.sound': 'Sound', 'workspace.deliver': 'Deliver',
  'reverse.label': 'Play backwards', 'reverse.note': 'The clip plays from its end to its start, in the same place and length.', 'reverse.note.linked': 'The picture and its linked sound reverse together.',
  'unlink.label': 'Detach picture from sound', 'unlink.hint': 'After detaching, each can be moved, trimmed and deleted on its own.',
  'track.lock': 'Lock track', 'track.target': 'Target track', 'track.target.help': 'Target track: clips added from the library, pasted or duplicated go here first', 'track.unlock': 'Unlock track', 'track.hide': 'Hide track', 'track.show': 'Show track', 'track.mute': 'Mute track', 'track.unmute': 'Unmute track',
  'frame.title': 'Project frame', 'frame.width': 'Width', 'frame.height': 'Height', 'frame.background': 'Background colour', 'frame.fit': 'Fill', 'frame.fit.contain': 'Whole picture inside the frame', 'frame.fit.cover': 'Picture fills the frame', 'frame.even': 'Width and height must be even numbers between 16 and 8192.', 'frame.apply': 'Apply',
  'media.remove': 'Remove from library', 'media.remove.used': 'This file is used on the timeline. Delete its clips first.',
  'track.rename': 'Rename track', 'track.add': 'Add track', 'media.rename': 'Rename file',
  'project.rename': 'Rename project', 'keyframes.clear': 'Clear all keyframes', 'cue.add': 'New caption at the playhead', 'cue.new': 'New caption', 'cmd.removeEmptyTracks': 'Remove empty tracks',
  'cmd.trackUp': 'Move the selected clip\'s track up', 'cmd.trackDown': 'Move the selected clip\'s track down',
  'activity.all': 'Full history', 'activity.dialog': 'Project history', 'activity.filter': 'Show', 'activity.filter.all': 'Everything', 'activity.filter.user': 'My edits', 'activity.filter.agent': 'Agent edits', 'activity.count': 'edits',
  'notice.colourReadAs': 'Read colours as:', 'notice.colourReadAs.auto': 'As the browser reads them (BT.709)', 'notice.colourReadAs.bt601': 'BT.601 (standard-definition material)', 'op.set_asset_colour': 'Colour reading of a file',
  'sound.fit': 'End the music with the picture', 'sound.fit.hint': 'The clip will end on the last beat before the picture ends (or exactly there when it has no beat analysis) and fade out.', 'op.fit_music': 'Fit music to the picture',
  'ramp.title': 'Speed ramp', 'ramp.from': 'From speed', 'ramp.to': 'To speed', 'ramp.steps': 'Steps', 'ramp.note': 'In steps: the clip is replaced by a run of clips, each at a constant speed. One undo brings the original clip back.', 'ramp.apply': 'In steps', 'ramp.smooth': 'Smooth change', 'ramp.smoothNote': 'Smooth: the clip stays one clip and its speed changes gradually along it. It can be trimmed and cut as usual; it cannot be reversed or given a transition.', 'ramp.eased': 'Ease in and out (instead of changing at a steady pace)', 'ramp.eased.short': 'eased', 'ramp.part': 'part of a ramp', 'ramp.now': 'Now', 'ramp.clear': 'Back to one speed', 'op.speed_ramp': 'Speed ramp',
  'cmd.rollLater': 'Roll the cut one frame later', 'cmd.rollEarlier': 'Roll the cut one frame earlier',
  'cmd.linkClips': 'Link the selected clips (picture and sound)', 'op.link_clips': 'Link clips',
  'cue.merge': 'Merge with the next caption', 'cue.formatOnly.hide': 'Hide this caption in this format',
  'cmd.slideLater': 'Slide the clip between its neighbours one frame later', 'cmd.slideEarlier': 'Slide the clip between its neighbours one frame earlier',
  'cmd.shuttleForward': 'Shuttle forward', 'cmd.shuttleBack': 'Shuttle backward',
  'cmd.loop': 'Loop playback', 'cmd.playPause': 'Play / pause', 'cmd.back10': 'Back 10 frames', 'cmd.forward10': 'Forward 10 frames', 'cmd.goStart': 'Go to start', 'cmd.goEnd': 'Go to end',
  'cmd.nudgeLeft': 'Nudge clip one frame earlier', 'cmd.nudgeRight': 'Nudge clip one frame later', 'cmd.nudgeLeft10': 'Nudge clip 10 frames earlier', 'cmd.nudgeRight10': 'Nudge clip 10 frames later',
  'cmd.selectAll': 'Select all clips', 'op.move_clips': 'Moved clips', 'op.set_project_format': 'Project frame', 'op.rename_asset': 'Rename file', 'op.remove_asset': 'Remove file from library', 'op.update_track': 'Track setting', 'op.move_track': 'Move track', 'op.remove_track': 'Remove track', 'op.slip_clip': 'Slip clip', 'op.unlink_clip': 'Detach picture from sound', 'op.set_clip_reverse': 'Play backwards', 'op.set_clip_pitch': 'Pitch at other speeds', 'op.set_clip_speed_ramp': 'Gradual speed change', 'op.draw_volume': 'Drew a volume curve', 'op.insert_gap': 'Insert gap', 'op.close_gaps': 'Close gaps',
  'cmd.selectNext': 'Select next clip', 'cmd.selectPrev': 'Select previous clip', 'cmd.deselect': 'Deselect',
  'cmd.keyframeAdd': 'Add keyframe at playhead', 'cmd.keyframeAddOrStop': 'Add keyframe at playhead (while playing: stop)', 'cmd.keyframeRemove': 'Remove keyframe at playhead', 'cmd.keyframePrev': 'Go to previous keyframe', 'cmd.keyframeNext': 'Go to next keyframe',
  'cmd.palette': 'Command palette', 'cmd.zoomIn': 'Zoom timeline in', 'cmd.zoomOut': 'Zoom timeline out',
  'cmd.cut': 'Cut clips', 'op.set_effect_keyframe': 'Effect keyframe', 'op.set_effect_modulator': 'Beat on a parameter', 'op.delete_effect_keyframe': 'Removed effect keyframe', 'cmd.copy': 'Copy clips', 'cmd.paste': 'Paste at playhead', 'cmd.duplicate': 'Duplicate clips', 'op.duplicate_clips': 'Duplicated clips', 'clipboard.gone': 'The copied clips are no longer in the project',
  'transform.scopeFormat': 'These values apply to this format only.', 'transform.resetFormat': 'Reset to master', 'transform.keyframesMasterOnly': 'Animation is edited on the master. Switch back to the master view.',
  'palette.placeholder': 'Search commands…', 'palette.empty': 'No matching command', 'palette.unavailable': 'Not available now',
  'shortcuts': 'Keyboard shortcuts', 'shortcuts.reset': 'Reset to defaults', 'shortcuts.mouse': 'Mouse on the timeline: drag a clip to move it · drag an edge to trim · Ctrl + drag an edge that touches the next clip to roll the cut between them · Ctrl + drag a clip that touches a clip on each side to slide it between them · hold Alt while dragging to turn snapping off', 'shortcuts.press': 'Press a key combination…', 'shortcuts.change': 'Change shortcut', 'shortcuts.none': 'No shortcut', 'shortcuts.displaced': 'Shortcut removed from',
  'group.transport': 'Transport', 'group.edit': 'Edit', 'group.history': 'History', 'group.keyframe': 'Keyframes', 'group.view': 'View', 'group.file': 'File',
  'keyframes': 'Keyframes', 'keyframes.animated': 'Animated', 'transform.x': 'Horizontal position', 'transform.scale': 'Scale', 'transform.rotation': 'Rotation', 'transform.opacity': 'Opacity', 'close': 'Close',
  'follow.agent': 'Follow agent', 'presence.agentHere': 'Agent is here',
  'op.rename_project': 'Renamed project', 'op.import_asset': 'Imported media', 'op.add_track': 'Added track', 'op.add_clip': 'Added clip', 'op.add_text': 'Added text', 'op.update_text': 'Edited text',
  'op.set_clip_transform': 'Changed position/size', 'op.set_clip_gain': 'Changed gain', 'op.move_clip': 'Moved clip', 'op.trim_clip': 'Trimmed edge', 'op.split_clip': 'Split clip', 'op.delete_clip': 'Deleted clip',
  'op.set_keyframe': 'Keyframe', 'op.delete_keyframe': 'Removed keyframe', 'op.clear_keyframes': 'Cleared keyframes', 'op.restore_entities': 'Restored',
  'export.cancel': 'Cancel export', 'export.canceled': 'Export canceled', 'export.retry': 'Retry',
  'agents.pause': 'Pause agent', 'agents.resume': 'Resume agent', 'agents.paused': 'Agents are paused', 'proposals': 'Proposals', 'proposals.none': 'No open proposals', 'proposal.accept': 'Approve', 'proposal.reject': 'Reject',
  'proposal.before': 'Before', 'proposal.after': 'After', 'proposal.stale': 'The project changed since this proposal; it was not applied', 'proposal.from': 'Proposal from',
  'undo': 'Undo', 'redo': 'Redo', 'undo.conflict': 'Cannot undo: those items were changed since',
  'providers': 'AI providers (optional)', 'providers.notConfigured': 'ComfyUI is not configured. The editor works fully without it.', 'providers.unreachable': 'ComfyUI is configured but unreachable', 'providers.ready': 'ComfyUI connected', 'providers.smoke': 'Connection test (model-free)', 'providers.running': 'Running…', 'providers.ok': 'Output validated', 'providers.failed': 'Test failed',
  'track.caption': 'Captions', 'transcript': 'Transcript', 'transcript.empty': 'This clip has no transcript. You can import a subtitle file, or recognise the speech automatically if recognition is installed on this machine.', 'filler': 'Filler words', 'filler.hint': 'Searches the transcript for hesitations (uh, um), a word said twice in a row, and words you add. Suggestions only; recognisers sometimes leave hesitations out, so an empty list is no proof there are none.', 'filler.extra': 'Extra words to search for (comma separated)', 'filler.find': 'Find filler words', 'filler.none': 'No filler words were found in the transcript.', 'filler.count': 'Found', 'filler.apply': 'Remove everything found', 'filler.kind.hesitation': 'hesitation', 'filler.kind.repeat': 'repeat', 'filler.kind.listed': 'listed', 'narration': 'Narration from text', 'narration.text': 'What to say (a sentence, or a whole script: each sentence becomes its own clip)', 'narration.run': 'Generate narration at the playhead', 'narration.working': 'Generating narration…', 'narration.hint': 'The model\'s built-in voice. Hebrew without vowel points is pointed automatically; a word that was read wrongly can be pointed by hand. Listen to the result before publishing.', 'narration.ref.use': 'Speak in the voice of a recording (voice cloning)', 'narration.ref.from': 'The voice is taken from:', 'narration.ref.speaker': 'Whose voice it is', 'narration.ref.consent': 'I state that this person agreed to their voice being used this way', 'narration.ref.note': 'The statement, the name and the time are stored with the generated file. Likeness to the original voice has not been checked.', 'narration.ref.select': 'Select a clip on the timeline with at least 5 seconds of the voice you want.', 'narration.modelMissing': 'The voice model has not been downloaded to this machine yet.', 'narration.notConfigured': 'Narration from text is not installed on this machine. Setup is described in docs/INTEGRATIONS.md.', 'narration.engineBroken': 'The voice engine is not working:', 'narration.done': 'The narration was added to the timeline. Listen to it.', 'narration.failed': 'Narration failed:', 'asr.run': 'Recognise speech automatically', 'asr.again': 'Recognise again (replaces the transcript)', 'asr.align': 'Time the words from the sound (text is kept)', 'asr.unsure': 'The recogniser is not sure of this word', 'asr.all': 'Recognise speech in every file without a transcript', 'asr.all.started': 'Jobs started:', 'asr.aligned': 'The words were timed from the sound. Phrases where some times are estimates are marked approximate.', 'asr.cancel': 'Cancel', 'asr.working': 'Recognising speech…', 'asr.notConfigured': 'Automatic speech recognition is not installed on this machine. Setup is described in docs/INTEGRATIONS.md.', 'asr.engineBroken': 'The speech recognition engine is not working:', 'asr.modelMissing': 'The recognition model has not been downloaded to this machine yet.', 'asr.download': 'Download the model', 'asr.downloading': 'Downloading the model…', 'asr.license': 'Licence', 'asr.noSpeech': 'No speech was recognised in the file, so no transcript was created.', 'asr.done': 'The transcript was created by automatic recognition. Check the text before publishing.', 'asr.failed': 'Recognition failed:', 'asr.machine': 'Automatic recognition; may contain errors', 'asr.device.cpu': 'Will run on the processor (slower)', 'asr.device.cuda': 'Will run on the graphics card',
  'transcript.import': 'Import transcript (SRT/VTT)', 'transcript.language': 'Transcript language', 'transcript.selectClip': 'Select a media clip to import a transcript for it', 'transcript.phrase': 'Phrase',
  'transcript.delete': 'Delete selected words', 'transcript.cutAnyway': 'Cut anyway (estimated)', 'transcript.edit': 'Edit text', 'transcript.save': 'Save', 'transcript.cancel': 'Cancel', 'transcript.formatOnly': 'This wording is saved for this format only:', 'transcript.formatWorded': 'Worded for this format', 'transcript.formatReset': 'Back to the master wording',
  'transcript.approx': 'estimated word times', 'transcript.segmentOnly': 'phrase timing only', 'transcript.cutFailed': 'The cut was not made', 'transcript.untimedSkipped': 'Clip {name} was not cut by the recording\'s times: it shows a copy that does not keep its timing',
  'boot.ownerKey': 'To open the editor as the owner, use the link the server prints when it starts. It carries a secret key for this machine.', 'font.family': 'Font', 'captions': 'Captions', 'caption.add': 'Add caption track', 'caption.preset': 'Style', 'caption.position': 'Position', 'caption.size': 'Size', 'caption.color': 'Text colour', 'caption.highlight': 'Highlight colour',
  'caption.preset.classic': 'Classic', 'caption.preset.karaoke': 'Karaoke', 'caption.preset.word-pop': 'Word pop', 'caption.preset.box-highlight': 'Box highlight', 'caption.preset.reveal': 'Reveal as spoken', 'caption.preset.underline': 'Underline', 'caption.preset.dim-ahead': 'Dim ahead', 'caption.entrance': 'Word entrance', 'caption.entrance.none': 'None', 'caption.entrance.fade': 'Fade in', 'caption.entrance.pop': 'Pop',
  'caption.pos.bottom': 'Bottom', 'caption.pos.top': 'Top', 'caption.pos.center': 'Center', 'captions.import': 'Import captions (SRT/VTT)', 'captions.export.srt': 'Export SRT', 'captions.export.vtt': 'Export VTT',
  'op.add_caption_track': 'Added caption track', 'op.set_caption_style': 'Caption style', 'op.set_caption_cue_style': 'Styled one caption', 'op.reset_caption_cue_style': 'Back to the track style', 'op.add_cue': 'Added caption', 'op.update_cue': 'Edited caption', 'op.merge_cues': 'Merged captions', 'op.import_captions': 'Imported captions',
  'op.set_transcript': 'Set transcript', 'op.import_transcript': 'Imported transcript', 'op.correct_transcript': 'Corrected transcript', 'op.retime_transcript_phrase': 'Retimed transcript phrase', 'op.cut_range': 'Cut range', 'op.delete_transcript_range': 'Deleted transcript words', 'op.animate_clip': 'Entrance/exit animation',
  'silence': 'Silences', 'silence.hint': 'These are suggestions only. Quiet speech may be detected as silence, so review the list before removing.', 'silence.min': 'Minimum silence (seconds)', 'silence.keep': 'Keep at edges (seconds)',
  'silence.find': 'Find silences', 'silence.finding': 'Searching…', 'silence.apply': 'Remove silences', 'silence.count': 'Silences found', 'silence.none': 'No silences found', 'silence.stale': 'The project changed, search again',
  'inspector.tab.sound': 'Sound', 'sound.tracks': 'Audio tracks', 'sound.noTracks': 'No audio tracks in the project', 'sound.volume': 'Volume', 'sound.pan': 'Pan', 'sound.pan.center': 'Center', 'sound.pan.left': 'L', 'sound.pan.right': 'R', 'sound.mute': 'Mute',
  'sound.duck.under': 'Lower when speech is on', 'sound.duck.db': 'Reduction (dB)', 'sound.duck.hint': 'Ducking follows the speech in the transcript when one exists, otherwise the whole clip.',
  'sound.clip': 'Selected clip', 'sound.fadeIn': 'Fade in (seconds)', 'sound.fadeOut': 'Fade out (seconds)',
  'sound.loudness': 'Export loudness', 'sound.loudness.target': 'Loudness target', 'sound.loudness.off': 'Off', 'sound.loudness.social': 'social video', 'sound.loudness.podcast': 'podcast / mobile', 'sound.loudness.broadcast': 'broadcast',
  'sound.loudness.hint': 'Export applies one overall gain to the whole mix. It does not compress. The preview plays the un-normalised mix.',
  'sound.measure': 'Measure', 'sound.measuring': 'Measuring…', 'sound.result.lufs': 'Integrated loudness', 'sound.result.peak': 'True peak', 'sound.result.range': 'Loudness range', 'sound.result.clip': 'Clips without normalisation', 'sound.result.clip.yes': 'Yes, the mix would clip', 'sound.result.clip.no': 'No',
  'sound.result.gain': 'Gain export will apply', 'sound.result.noTarget': 'No target set', 'sound.result.limited': 'The gain was limited to keep the true peak under the ceiling.', 'sound.result.silent': 'No audio found to measure.', 'sound.result.stale': 'The project changed since this measurement.',
  'sound.meter': 'Level meter', 'sound.meter.idle': 'The meter is live during playback',
  'op.set_volume_keyframe': 'Volume key', 'op.delete_volume_keyframe': 'Removed volume key', 'sound.volume.level': 'Level at the playhead', 'sound.volume.add': 'Volume key here', 'sound.volume.remove': 'Remove this key', 'sound.volume.clear': 'Clear all', 'sound.volume.key': 'Volume key', 'sound.volume.line': 'Volume line: double-click adds a key · Alt + drag draws the level', 'sound.volume.keyHelp': 'Drag to change level and time · arrow keys nudge · S: smooth or straight to the next key · Delete or double-click removes', 'sound.volume.smooth': 'Smooth change from this key to the next', 'sound.volume.hint': 'The level moves in a straight line between keys. Changing the value writes a key at the playhead.',
  'caption.scopeFormat': 'Caption position and size are edited for this format only.', 'caption.resetFormat': 'Follow the master again',
  'notice.converted': 'Converted at import', 'notice.reason.variable-frame-rate': 'variable frame rate', 'notice.reason.rotation': 'rotation', 'notice.reason.codec': 'codec not editable directly', 'notice.reason.pixel-aspect': 'non-square pixels', 'notice.reason.still-format': 'picture format converted to PNG', 'notice.reason.hdr': 'high dynamic range (HDR) converted to standard range', 'notice.pictureLate': 'Picture starts late in the file (frames)', 'notice.soundLate': 'Sound starts late in the file', 'notice.soundEarly': 'Sound starts before the file begins; its start is cut', 'notice.colourUntagged': 'The file does not state its colour encoding; colours are shown as the browser guesses',
  'import.encodingGuessed': 'The file does not declare its character encoding; it was read as',
  'op.freeze_frame': 'Freeze frame', 'freeze.seconds': 'Hold the frame at the playhead (seconds)', 'freeze.apply': 'Freeze frame', 'freeze.hint': 'The picture at the playhead is held for the chosen time; everything after it moves later.', 'freeze.note': 'This is a freeze frame: drag its edge to make it shorter or longer.',
  'op.set_clip_speed': 'Clip speed', 'speed.label': 'Speed (×)', 'speed.keepPitch': 'Keep the pitch of the sound (for speech and music, roughly half to double speed)', 'speed.presets': 'Common speeds', 'speed.hint': 'The clip gets shorter or longer with its speed. Sound pitch rises and falls with the speed unless you choose to keep it.',
  'op.set_clip_fades': 'Clip fades', 'op.set_track_audio': 'Track audio', 'op.set_ducking': 'Auto ducking', 'op.set_loudness_target': 'Loudness target', 'op.set_timeline_behaviour': 'Timeline behaviour', 'op.ripple_delete_clips': 'Delete and close the gap', 'op.add_effect': 'Added effect', 'op.update_effect': 'Updated effect', 'op.remove_effect': 'Removed effect', 'op.set_clip_blend': 'Blend mode', 'op.set_clip_mask': 'Mask', 'op.set_transition': 'Transition',
  'animate': 'Entrance and exit animation', 'animate.in': 'Entrance', 'animate.out': 'Exit', 'animate.frames': 'Length (frames)', 'animate.apply': 'Apply', 'animate.note': 'An entrance replaces only what is at the start of the clip, and an exit only what is at its end (a motion from the library too). A side left at "none" is kept, and keyframes further in stay.',
  'animate.none': 'None', 'animate.fade': 'Fade', 'animate.pop': 'Pop', 'animate.slide-up': 'Slide up', 'animate.slide-down': 'Slide down', 'animate.slide-left': 'Slide left', 'animate.slide-right': 'Slide right',
  'look': 'Look', 'look.effects': 'Effects', 'look.effects.none': 'No effects on this clip', 'look.effect.add': 'Add effect…', 'look.effect.bypass': 'Enabled', 'look.effect.up': 'Move up', 'look.effect.down': 'Move down', 'look.effect.remove': 'Remove effect', 'look.blend': 'Blend mode',
  'look.mask': 'Mask', 'look.mask.enabled': 'Mask enabled', 'look.mask.shape': 'Shape', 'look.mask.rect': 'Rectangle', 'look.mask.ellipse': 'Ellipse', 'look.mask.x': 'Horizontal position', 'look.mask.y': 'Vertical position', 'look.mask.width': 'Width', 'look.mask.height': 'Height', 'look.mask.radius': 'Corner rounding', 'look.mask.feather': 'Edge softness', 'look.mask.invert': 'Invert mask',
  'look.transition': 'Transition', 'look.transition.type': 'Transition type', 'look.transition.none': 'None', 'look.transition.frames': 'Length (frames)', 'look.transition.note': 'The transition plays at the start of this clip, over the previous clip. It needs unused source material after the previous clip\'s end.',
  'look.cat.color': 'Color', 'look.cat.blur': 'Blur', 'look.cat.light': 'Light', 'look.cat.stylize': 'Stylize', 'look.cat.digital': 'Digital', 'look.cat.key': 'Keying', 'look.cat.distort': 'Distort', 'look.cat.motion': 'Motion', 'look.cat.time': 'Time', 'look.cat.overlay': 'Overlays', 'look.gpu.needed': 'needs a graphics adapter', 'look.looks': 'Ready-made colour look', 'look.looks.pick': 'Choose a colour look…', 'look.looks.hint': 'A look is a ready setting of the "Colour grade" effect; every value can be changed afterwards.', 'look.gpu.unavailable': 'This clip has an effect that needs a graphics adapter, which is not available in this browser, so the clip is shown without it. Export will refuse until the effect is removed or the adapter is available.',
  'lang.he': 'Hebrew', 'lang.en': 'English',
  'op.attach_analysis': 'Saved media analysis', 'op.attach_transcript': 'Automatic speech recognition', 'op.apply_look': 'Applied a colour look', 'op.apply_lut': 'Applied a colour table (LUT)', 'op.apply_text_preset': 'Applied a text style', 'op.apply_speed_curve': 'Speed curve', 'op.set_text_animation': 'Text animation', 'op.apply_layout': 'Arranged pictures in a layout', 'op.apply_caption_look': 'Applied a caption look', 'op.remove_duplicate_caption_tracks': 'Merged duplicate captions', 'caption.look': 'Ready-made look', 'caption.look.choose': 'Choose a look…', 'caption.look.needsWords': 'This look follows the spoken word, so it needs word timing (speech recognition).', 'op.apply_motion_preset': 'Applied a motion', 'timeline.actions': 'Clip actions', 'timeline.actions.hint': 'Select a clip to split, delete or duplicate it. A right-click on the clip works too.', 'bar.split': 'Split', 'bar.delete': 'Delete', 'bar.duplicate': 'Duplicate', 'bar.copy': 'Copy', 'bar.paste': 'Paste', 'bar.cut': 'Cut', 'clip.delete': 'Remove the clip from the timeline', 'text.preset': 'Ready-made text style', 'text.preset.pick': 'Choose a style…', 'op.attach_word_timing': 'Word timing from the sound', 'op.edit_analysis': 'Corrected media analysis', 'op.split_at_scenes': 'Split at scene cuts',
  'analysis': 'Media analysis', 'analysis.note': 'These are measurements without AI: scene cuts are found from abrupt changes between frames, and the beat grid assumes a steady pulse. Dissolves are not detected.',
  'analysis.scenes': 'Scene cuts', 'analysis.beats': 'Beats', 'analysis.none': 'Not measured yet', 'analysis.method': 'Method', 'analysis.edited': 'Edited by hand', 'analysis.bpm': 'Tempo (BPM)', 'analysis.bars': 'Bars', 'analysis.beatsPerBar': 'beats to the bar', 'analysis.confidence': 'Confidence',
  'analysis.lowConfidence': 'Confidence is low: the beat grid may be unreliable.',
  'analysis.runScenes': 'Find scene cuts', 'analysis.runBeats': 'Find beats', 'analysis.running': 'Measuring…', 'analysis.noVideo': 'This file has no video', 'analysis.noAudio': 'This file has no audio',
  'analysis.split': 'Split clip into shots', 'analysis.splitNone': 'No scene cut falls inside the clip', 'analysis.addBeat': 'Add beat at playhead', 'analysis.removeBeat': 'Remove nearest beat', 'analysis.addCut': 'Add cut at playhead', 'analysis.removeCut': 'Remove nearest cut',
  'inspector.tab.deliver': 'Deliver', 'format.switch': 'Preview format', 'format.badge': 'Format view: canvas position and scale edits apply to this format only. Timeline edits change the master.', 'format.safeArea': 'Safe area',
  'deliver.master': 'Master', 'deliver.formats': 'Linked formats', 'deliver.formats.note': 'Each format shows the main edit in another shape; position and scale changes are for that format only.', 'deliver.add': 'Add format', 'deliver.none': 'No linked formats yet',
  'deliver.fit': 'Fit', 'deliver.fit.contain': 'Contain', 'deliver.fit.cover': 'Cover', 'deliver.overrides': 'overrides', 'deliver.view': 'View', 'deliver.remove': 'Remove', 'deliver.hide': 'Hide in this format', 'deliver.clear': 'Clear override',
  'deliver.preflight': 'Preflight', 'deliver.preflight.for': 'Output checked', 'deliver.check': 'Run preflight', 'deliver.checking': 'Checking…', 'deliver.ok': 'No blockers', 'deliver.notok': 'Blocked', 'deliver.blockers': 'blockers', 'deliver.warnings': 'warnings', 'deliver.notes': 'notes', 'deliver.stale': 'Project changed, run again',
  'deliver.severity.blocker': 'Blocker', 'deliver.severity.warning': 'Warning', 'deliver.severity.note': 'Note',
  'archive.title': 'Project archive', 'archive.note': 'One file with the project and all its media, for moving to another computer or as a backup. Edit history is not included.', 'archive.download': 'Download archive', 'archive.import': 'Import archive as a new project',
  'deliver.export': 'Export', 'deliver.export.this': 'Export this format', 'deliver.export.all': 'Export all formats',
  'marker.color.blue': 'Blue', 'marker.color.green': 'Green', 'marker.color.yellow': 'Yellow', 'marker.color.red': 'Red', 'marker.color.purple': 'Purple',
  'op.add_marker': 'Added marker', 'op.update_marker': 'Updated marker', 'op.remove_marker': 'Removed marker', 'marker.add': 'Add marker', 'marker.next': 'Next marker', 'marker.prev': 'Previous marker', 'marker.label': 'Marker name', 'marker.color': 'Colour', 'marker.remove': 'Remove marker', 'marker.unnamed': 'Marker', 'marker.edit': 'Edit marker', 'marker.close': 'Close',
  'op.add_variant': 'Added format', 'op.update_variant': 'Updated format', 'op.remove_variant': 'Removed format', 'op.set_variant_override': 'Format override', 'op.set_variant_phrase_text': 'Phrase wording in a format',
  // AI-model wave (ADR-0017): operations and their error codes
  'op.replace_clip_asset': 'Clip shows a processed copy of its file', 'op.attach_translation': 'Machine translation of the captions', 'op.review_translation': 'Translation review mark',
  'error.code.not_time_preserving': 'The new file does not keep the timing of the original', 'error.code.range_not_covered': 'The new file does not cover the whole stretch the clip uses', 'error.code.untimed_copy': 'A clip shows a copy of this recording that does not keep its timing',
  // AI-model wave (ADR-0017), the editor and agent surface: setup states, error codes, portrait blur, translation review
  'ai.setup.ready': 'Ready to run', 'ai.setup.provider_not_configured': 'ComfyUI is not connected', 'ai.setup.provider_unreachable': 'ComfyUI is set up but does not answer',
  'ai.setup.engine_not_configured': 'The tool\'s engine is not set up on this computer', 'ai.setup.engine_not_working': 'The tool\'s engine is set up but does not work', 'ai.setup.engine_unverified': 'The tool\'s engine is not a reviewed build (its checksum is not known)',
  'ai.setup.model_missing': 'Model files are missing', 'ai.setup.licence_blocked': 'The model licence does not allow use in this profile', 'ai.setup.host_not_allowed': 'The site the model is downloaded from is not on the allowed list',
  'ai.setup.disk_insufficient': 'Not enough free disk space',
  'error.code.output_not_editable': 'The result cannot be read as an editable file, so it was not kept', 'error.code.output_invalid': 'The result failed its checks, so it was not kept',
  'error.code.engine_unverified': 'The tool\'s engine is not a reviewed build', 'error.code.engine_not_configured': 'The tool\'s engine is not set up', 'error.code.engine_not_working': 'The tool\'s engine does not work',
  'error.code.host_not_allowed': 'The site is not on the allowed list', 'error.code.disk_insufficient': 'Not enough free disk space',
  'error.code.model_not_ready': 'The model files are not ready', 'error.code.provider_not_configured': 'ComfyUI is not connected', 'error.code.provider_unreachable': 'ComfyUI does not answer',
  'error.code.capability_blocked': 'The tool is blocked in this profile', 'error.code.confirm_long_run': 'A long run needs an explicit confirmation', 'error.code.first_run_limit': 'Until the speed has been measured on this computer, a first run is limited in frames',
  'error.code.input_too_large': 'The source is too large for this tool on this computer', 'error.code.scratch_budget_exceeded': 'Not enough room for the run\'s temporary files', 'error.code.output_rate_too_high': 'The result\'s frame rate would be too high',
  'error.code.agent_limit': 'The run is over the limit for agents', 'error.code.apply_not_supported': 'The tool cannot apply its result that way', 'error.code.source_required': 'Choose a source for the tool',
  'error.code.language_mismatch': 'The transcript\'s language does not suit this tool', 'error.code.nothing_to_translate': 'There is no text to translate', 'error.code.too_many_phrases': 'Too many phrases for one run',
  'error.code.mono_like_source': 'The sound is nearly the same in both channels, so there is nothing to separate the vocals from', 'error.code.models_already_ready': 'All model files are already present and verified', 'error.code.download_size_mismatch': 'The download size changed since it was shown; check again',
  'op.portrait_blur': 'Portrait blur',
  'ai.review.title': 'Translation review', 'ai.review.variant': 'Translation to review', 'ai.review.source': 'Source', 'ai.review.translation': 'Translation', 'ai.review.machine': 'Machine translation · not reviewed',
  'ai.review.reviewed': 'Reviewed', 'ai.review.reviewedBy': 'Reviewed by', 'ai.review.mark': 'Mark as reviewed', 'ai.review.unmark': 'Back to needs review', 'ai.review.ownerOnly': 'Only the project owner can mark a translation reviewed.',
  'ai.review.marked': 'The translation is marked as reviewed.', 'ai.review.unmarked': 'The translation needs review again.', 'ai.review.markFailed': 'The mark was not saved',
  'ai.review.stale': 'The source changed after it was translated', 'ai.review.fast': 'Too fast to read', 'ai.review.missing': 'This phrase has no translation', 'ai.review.cps': 'characters per second',
  'ai.review.limit': 'Highest reading speed (characters per second)', 'ai.review.limitHint': 'A setting of this browser, per language; no single number suits every language.',
  'ai.review.edit': 'Edit the translation', 'ai.review.save': 'Save', 'ai.review.cancel': 'Cancel', 'ai.review.editNote': 'Changing the wording sets a reviewed translation back to "needs review".',
  'ai.review.before': 'Before export', 'ai.review.beforeNone': 'Nothing is open in this translation.', 'ai.review.unreviewed': 'No person has read this translation yet', 'ai.review.show': 'Go to the phrase',
  'ai.review.phrase': 'Phrase', 'ai.review.cue': 'Caption', 'ai.review.engine': 'Made by', 'ai.review.attribution': 'Attribution',
  'inspector.tab.recipes': 'Recipes', 'op.apply_recipe': 'Applied recipe',
  'recipes.intro': 'Recipes are rule-based, multi-step edits made from data already in the project. Planning or applying a recipe runs no AI model; portrait blur uses a cut-out that the background-removal tool (an AI model) made earlier. Each one applies as a single step you can undo, and everything it creates stays editable.',
  'recipes.needs': 'Needs', 'recipes.plan': 'Preview', 'recipes.planning': 'Planning…', 'recipes.apply': 'Apply', 'recipes.applying': 'Applying…',
  'recipes.steps': 'Steps', 'recipes.basis': 'Based on', 'recipes.alternatives': 'Alternatives', 'recipes.stale': 'The project changed since this plan. Preview again.',
  'recipes.applied': 'Applied', 'recipes.created': 'objects created',
  'recipes.music': 'Music clip', 'recipes.music.none': 'No audio clip on the timeline', 'recipes.pictures': 'Pictures and videos to cut between', 'recipes.pictures.none': 'No pictures or videos in the project',
  'recipes.every': 'Cut every N (beats or bars)', 'recipes.cutOn': 'Cut on', 'recipes.cutOn.beats': 'Beats', 'recipes.cutOn.bars': 'Bar starts (if the analysis has them)', 'recipes.order': 'Order', 'recipes.order.sequence': 'In sequence', 'recipes.order.reverse': 'Reverse', 'recipes.order.shuffle': 'Shuffle',
  'recipes.profiles': 'Formats', 'recipes.captions': 'Captions from the transcript', 'recipes.loudness': 'Loudness target', 'recipes.loudness.off': 'Off',
  'recipes.speechAsset': 'Speech recording', 'recipes.speechAsset.none': 'No audio file in the project', 'recipes.keepSeconds': 'Seconds of pause kept at each cut',
  'recipes.pictureClip': 'Picture clip', 'recipes.pictureClip.none': 'No still picture clip on the timeline', 'recipes.cutout': 'Cut-out of the subject',
  'recipes.cutout.none': 'This picture has no cut-out yet. Run background removal in AI tools (picture tab) first.', 'recipes.radius': 'Blur strength (% of the frame height)',
  'recipes.desc.beat-montage': 'Cut between the chosen pictures on the beats of a music clip.',
  'recipes.desc.social-pack': 'Add the usual output formats, captions from the transcript, and a loudness target. Skips whatever already exists.',
  'recipes.desc.tidy-speech': 'Remove measured silences from a speech recording on every track, set a loudness target and show its transcript as captions.',
  'recipes.desc.portrait-blur': 'Blur the background of a still picture behind its subject: the clip shows the cut-out of the subject, and a blurred copy of the picture goes on a new picture track directly below it, with the same timing, position and keyframes. The blur radius stays editable.',
  'recipes.needs.portrait-blur': 'A cut-out of the picture (the subject without its background), made by the background-removal tool (AI tools)',
  'recipes.needs.beat-montage': 'Beat analysis of the music file', 'recipes.needs.social-pack': 'Nothing; captions need a transcript', 'recipes.needs.tidy-speech': 'Silence measurement (done by the server when planned)',
  'recipes.runs': 'Previous runs', 'recipes.runs.none': 'No recipe has been applied yet', 'recipes.regenerate': 'Regenerate', 'recipes.regenerating': 'Regenerating…', 'recipes.replaced': 'Replaced', 'recipes.kept': 'Kept because edited by hand', 'recipes.removed': 'Left empty because deleted by hand', 'recipes.movedBack': 'Back on the beat after a delete moved them', 'recipes.restoreRemoved': 'Restore deleted parts',
  'analysis.outside': 'The playhead is outside the clip', 'analysis.measuredOn': 'Measured on the source file', 'analysis.measuredOnEdit': 'A correction here is saved there, and applies to every copy that keeps the timing.', 'analysis.nothingToRemove': 'Nothing to remove', 'snap.beats': 'Snap to beats and cuts', 'timeline.markers.truncated': 'Only the first 3000 markers are shown',
  'op.set_audio_crossfade': 'Audio crossfade',
  'sound.crossfade': 'Crossfade (seconds)', 'sound.crossfade.apply': 'Apply crossfade', 'sound.crossfade.hint': 'Fades in from the clip that ends where this one starts. 0 removes it.',
  'projects.open': 'Projects', 'projects.title': 'Projects', 'projects.close': 'Close', 'projects.loading': 'Loading…', 'projects.empty': 'No projects', 'projects.current': 'Current project',
  'projects.openBtn': 'Open', 'projects.new': 'New project', 'projects.new.name': 'Project name', 'projects.new.create': 'Create and open', 'projects.revision': 'Revision',
  'projects.delete': 'Delete', 'projects.delete.warn': 'Deleting is permanent: the project history and exports are removed. Download the archive first to keep a copy.', 'projects.delete.archive': 'Download archive', 'projects.delete.type': 'Type the exact project name to confirm', 'projects.delete.apply': 'Delete permanently', 'projects.delete.cancel': 'Cancel',
  'storage.total': 'Total in use',
  'backup.title': 'Automatic backup', 'backup.off': 'Off. To turn it on, choose a backup folder in Settings.', 'backup.every': 'Every', 'backup.hours': 'hours', 'backup.keep': 'Snapshots kept', 'backup.last': 'Last backup', 'backup.never': 'not run yet', 'backup.failed': 'failed', 'backup.next': 'Next backup', 'backup.now': 'Back up now', 'backup.snapshots': 'Snapshots present',
  'storage.title': 'Storage', 'storage.projects': 'Projects', 'storage.database': 'Database', 'storage.media': 'Media files', 'storage.exports': 'Exports', 'storage.unreferenced': 'Unused media', 'storage.tooNew': 'too new to judge', 'storage.rule': 'Rule', 'storage.check': 'Check what can be removed', 'storage.wouldRemove': 'Can be removed', 'storage.apply': 'Remove unused media', 'storage.removed': 'Removed', 'storage.files': 'files',
  'access.title': 'Agent access', 'access.intro': 'An outside agent connects with an access token. Here you decide what it may do, and you can revoke it at any time.', 'access.empty': 'No agent grants', 'access.revoke': 'Revoke',
  'access.mode.observe': 'Observe', 'access.mode.propose': 'Propose', 'access.mode.edit': 'Edit', 'access.mode.autopilot': 'Autopilot',
  'access.mode.observe.hint': 'Can see the project, changes nothing.', 'access.mode.propose.hint': 'Suggests changes; nothing changes until you accept.', 'access.mode.edit.hint': 'Edits directly; every change can be undone.', 'access.mode.autopilot.hint': 'Works on its own, including actions within a set budget.',
  'access.scope.this': 'This project only', 'access.scope.project': 'Specific projects', 'access.scope.all': 'All projects', 'access.status.active': 'Active', 'access.status.revoked': 'Revoked', 'access.status.expired': 'Expired',
  'access.rpm': 'Requests per minute (optional)', 'access.rpm.hint': 'Empty = no limit of its own. Protects the editor from an agent stuck in a loop.', 'access.rpm.unit': 'requests/min',
  'access.epd': 'Exports per 24 hours (optional)', 'access.epd.unit': 'exports/day',
  'access.create': 'New grant', 'access.name': 'Name', 'access.mode': 'Access level', 'access.thisProject': 'Limit to this project', 'access.budget': 'Budget (whole currency units)', 'access.budget.hint': 'Nothing in this build costs money yet.', 'access.createBtn': 'Create grant',
  'access.token.title': 'Access token', 'access.token.once': 'This token is shown once and will not be shown again. Copy it now.', 'access.token.copy': 'Copy', 'access.token.copied': 'Copied', 'access.token.endpoint': 'MCP endpoint', 'access.token.usage': 'Send the token as the header Authorization: Bearer …', 'access.token.dismiss': 'Done, hide the token',
  // sound effects (ADR-0010); distinct from the sound library
  'sound.fx': 'Sound effects', 'sound.fx.open': 'Sound effects…', 'sound.fx.voice': 'Character voice', 'sound.fx.space': 'Space', 'sound.fx.tone': 'Tone', 'sound.fx.none': 'None',
  'sound.fx.listen': 'Listen', 'sound.fx.notSaved': '(not saved)', 'sound.fx.active': 'Effects on this clip', 'sound.fx.empty': 'This clip has no sound effects.',
  'sound.fx.order': 'The order is fixed: effects always run in this order, whatever order they were chosen in.', 'sound.fx.on': 'On', 'sound.fx.settings': 'Settings', 'sound.fx.remove': 'Remove',
  'sound.fx.presets': 'Ready-made presets', 'sound.fx.presets.pick': 'Choose a preset…', 'sound.fx.presets.clear': 'Remove all sound effects', 'sound.fx.presets.hint': 'A preset replaces all of the clip\'s sound effects in one step.',
  'sound.fx.tail.before': 'The sound rings on for', 'sound.fx.tail.after': 'seconds after the clip ends.', 'sound.fx.tailCut.before': 'The tail is cut at the end of the video after', 'sound.fx.tailCut.after': 'seconds.',
  'sound.fx.tailCut.none': 'The video ends with this clip, so its echo will not be heard.',
  'sound.fx.bypass': 'Compare without effects', 'sound.fx.bypass.hint': 'Preview only: every clip plays without sound effects. Not saved in the project.',
  'sound.fx.applyTrack': 'Apply to every clip on the track', 'sound.fx.applyTrack.hint': 'The sound effects of the other sound clips on the track are replaced by this clip\'s.',
  'sound.fx.blocked': 'Sound effects do not work yet on a sound that keeps its pitch at another speed, or whose speed changes gradually.', 'sound.fx.locked': 'The track is locked; unlock it to change the sound effects.',
  'sound.fx.mono': 'A mono source has no stereo side, so stereo width does nothing to it.', 'sound.fx.unavailable': 'In this browser the preview plays this clip without its sound effects:',
  'sound.fx.unavailable.title': 'Clips the preview plays without their sound effects for now:', 'sound.fx.dsp': 'Sound processing effects, not voice conversion. The same processing in preview and export.',
  'sound.fx.seconds': 'seconds', 'timeline.fx': 'Effects', 'timeline.fx.tail': 'tail',
  'op.add_audio_effect': 'Added sound effect', 'op.update_audio_effect': 'Updated sound effect', 'op.remove_audio_effect': 'Removed sound effect', 'op.apply_audio_preset': 'Sound effect preset', 'op.copy_audio_effects': 'Copied sound effects',
  // motion tracking (ADR-0015)
  'op.create_motion_track': 'Created a motion track', 'op.attach_motion_track': 'Saved a motion tracking result', 'op.edit_motion_track': 'Corrected a motion track', 'op.remove_motion_track': 'Removed a motion track', 'op.set_clip_follow': 'Clip follows motion', 'op.set_redact_region': 'Privacy region',
  'error.code.no_video': 'The file has no moving picture', 'error.code.would_discard_edits': 'The track was corrected by hand', 'error.code.tracking_in_progress': 'Tracking is already running', 'error.code.range_too_long': 'The stretch is too long for one tracking run', 'error.code.track_changed': 'The track changed while it was being tracked', 'error.code.frame_count_mismatch': 'A different number of frames was read than expected', 'error.code.no_anchor': 'No starting point in the stretch', 'error.code.tracking_unavailable': 'Tracking is unavailable',
  ...VISUAL_WAVE_EN,
  ...TEMPLATES_EN,
  ...TREND_PACK_EN,
  ...CLEANUP_WAVE_EN,
  ...LIFELINE_EN,
  ...PACKS_EN,
  ...PEOPLE_EN,
  ...PHONE_DROP_EN,
  ...RENDER_CACHE_EN,
  ...FAMILY_FILM_EN,
  ...SHORTS_EN,
  ...KEYFRAMES_WAVE_EN,
  ...MULTICAM_EN,
  ...PERFORM_EN,
  ...COMMAND_BAR_EN,
  ...LIBRARY_EN,
  ...SEND_EN,
  ...CRAFT_EN,
  ...STABILISE_EN,
  ...DRAWN_EN,
  ...TRIPMAP_EN,
  ...INK_EN,
  ...PEARLS_EN,
  ...STORY_EN,
  ...GROWING_EN,
  ...TEACH_EN,
  ...AUTONOMY_EN,
  ...BEHIND_EN,
  ...MUSICFIT_EN,
  ...AUDIENCES_EN,
  ...LIVING_EN,
  ...MADE_EN,
  ...ENGINES_EN,
  ...SOURCES_EN,
  ...UNDERSTAND_EN,
  ...FOOTAGE_EN,
  ...PICMODELS_EN,
  ...INSTRUMENTS_EN,
  ...BOOTH_EN,
  ...COVER_EN,
  ...OWNTEMPLATE_EN,
  ...GRADE_EN,
  ...QC_EN,
  ...AGENT_EN,
  ...PICKUP_EN,
  ...PUBLISH_EN,
  ...SOUND_DESIGN_EN,
  ...SKILLS_EN,
  ...CAPTURE_EN,
  ...INTERCHANGE_EN,
  ...SUBJECT_EN,
  ...GENERATE_EN,
};
export type Key = keyof typeof he;
export const dictionaries = { he, en };
export const createT = (lang: Lang) => (key: Key) => dictionaries[lang][key];
export const dirOf = (lang: Lang) => (lang === 'he' ? 'rtl' : 'ltr');
export * from './refusals.ts';
export * from './templatePlan.ts';
export * from './propertyNames.ts';
export * from './effectParams.ts';
export * from './visualWave.ts';
export * from './templates.ts';
export * from './trendPack.ts';
export * from './cleanupWave.ts';
export * from './ui.ts';
export * from './lifeline.ts';
export * from './packs.ts';
export * from './people.ts';
export * from './familyFilm.ts';
export * from './shorts.ts';
export * from './keyframesWave.ts';
export * from './multicam.ts';
export * from './perform.ts';
export * from './library.ts';
export * from './send.ts';
export * from './craft.ts';
export * from './stabilise.ts';
export * from './pearls.ts';
export * from './story.ts';
export * from './growing.ts';
export * from './soundDesign.ts';
export * from './teach.ts';
export * from './agent.ts';
export * from './behind.ts';
export * from './musicFit.ts';
export * from './audiences.ts';
export * from './living.ts';
export * from './made.ts';
export * from './engines.ts';
export * from './sources.ts';
export * from './publish.ts';
export * from './skills.ts';
export * from './understand.ts';
export * from './footageSearch.ts';
export * from './picmodels.ts';
export * from './instruments.ts';
export * from './booth.ts';
export * from './cover.ts';
export * from './tripMap.ts';
export * from './owntemplate.ts';
export * from './ink.ts';
export * from './grade.ts';
export * from './pickup.ts';
export * from './capture.ts';
export * from './interchange.ts';
export * from './subject.ts';
export * from './generate.ts';
