/**
 * «שמירה כמיומנות…» in the teach dialog's footer (wave 8 skills; skills-plan §3.6 clip source). BUILDER W3 (sonnet) owns this file:
 * a button that opens an inline name field (suggested from the ticked parts' words), Enter saves through skillsApi.save({projectId,
 * clipId, name, partKeys}), then a toast S['skills.saved'] (SKILLS_TESTIDS saveAs, nameField, save, saveError). Renders nothing until
 * SKILLS_UI_BUILT (a stub never shows a dead button).
 */
import { SKILLS_UI_BUILT } from './skills.state.ts';

export function SkillSaveEntry(props: { clipId: string }) {
  void props;
  if (!SKILLS_UI_BUILT) return null;
  return null;
}
