/**
 * Palette command «שמירת הסרט כתבנית» (wave 8 owntemplate): no default key. It opens the Templates drawer and asks the section to open
 * the save dialog (a counter the section reads: the section may not be mounted yet when the drawer is closed). Shown enabled only in the
 * owner's own session and when the main sequence has shots; any other session sees it disabled and nothing is asked of the server.
 */
import { useSyncExternalStore } from 'react';
import type { Command } from '../commands.ts';
import { isOwnerActor } from '../library/library.logic.ts';
import { shotCount } from './ownTemplate.logic.ts';

let requests = 0;
const listeners = new Set<() => void>();
export const requestOwnTemplateDialog = () => { requests++; for (const l of listeners) l(); };
export const useOwnTemplateRequests = (): number => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => requests, () => requests);

export const OWN_TEMPLATE_COMMANDS: Command[] = [
  {
    id: 'file.saveAsTemplate', label: 'owntemplate.save', group: 'file', keys: [],
    text: { he: 'שמירת הסרט כתבנית', en: 'Save the film as a template' },
    enabled: (e) => isOwnerActor(e.getState().actor) && shotCount(e.getState().doc) > 0,
    run: (e) => { if (!isOwnerActor(e.getState().actor) || shotCount(e.getState().doc) === 0) return; e.openTemplates(); requestOwnTemplateDialog(); },
  },
];
