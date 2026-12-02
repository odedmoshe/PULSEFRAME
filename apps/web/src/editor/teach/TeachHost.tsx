/** Hosts the teach dialog while it is open (teach.state.ts). Mounted once in Header.tsx beside <CraftHost /> (lead pre-pass line). */
import { useSyncExternalStore } from 'react';
import './teach.css';
import { teachSurface } from './teach.state.ts';
import { TeachDialog } from './TeachDialog.tsx';
import { SkillsDialogHost } from './SkillsDialog.tsx';

export function TeachHost() {
  const s = useSyncExternalStore(teachSurface.subscribe, teachSurface.get);
  return <>{s && <TeachDialog key={s.clipId} clipId={s.clipId} />}<SkillsDialogHost /></>;
}
