/**
 * The palette's «הפעלת מיומנות…» dialog (wave 8 skills; skills-plan §3.6 skill source, without import/export). BUILDER W3 (sonnet) owns
 * this file: the saved skills (skillsApi.list: name in <bdi>, part words, «על מה להפעיל», unavailable / op-changed marked, «מחיקה»),
 * the targets (the selection, or the skill's selector), the per-clip rows of a dry run, «החלה על N קליפים» through skillsApi.run with
 * expectedRevision (409 → plan again), then the undo toast. Mounted by TeachHost; renders nothing until SKILLS_UI_BUILT.
 */
import { useSyncExternalStore } from 'react';
import { SKILLS_UI_BUILT, skillsSurface } from './skills.state.ts';

export function SkillsDialogHost() {
  const s = useSyncExternalStore(skillsSurface.subscribe, skillsSurface.get);
  if (!SKILLS_UI_BUILT || !s) return null;
  return null;
}
