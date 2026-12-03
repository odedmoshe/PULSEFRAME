/**
 * «מה יש בקליפ» (wave 8 understand): the three mounts. ShotNotes (the source viewer: ShotList.tsx), UnderstandSettings (Settings:
 * UnderstandSettings.tsx) and NotesSection (the notes section of «חיפוש בצילומים»: NotesSection.tsx). SourceViewer.tsx,
 * SettingsDialog.tsx and search/FootageResults.tsx mount them only while UNDERSTAND_UI_BUILT, so no dead button is shown.
 * Words: packages/i18n/src/understand.ts. Ids: understand.testids.ts.
 */
export { ShotNotes } from './ShotList.tsx';
export { UnderstandSettings } from './UnderstandSettings.tsx';
export { NotesSection } from './NotesSection.tsx';
export const UNDERSTAND_UI_BUILT = true;
