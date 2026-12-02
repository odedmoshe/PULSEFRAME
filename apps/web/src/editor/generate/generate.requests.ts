/**
 * A request that another part of the editor (the Inspector's «שינוי התמונה במילים», the palette's «יצירת תמונה…») makes of the «יצירה»
 * tab: open with a task and a picture ready. View state only (nothing here is a project edit). The tab takes the request when it draws;
 * a listener hears one that arrives while the tab is already there.
 */
import type { GenV1Task } from '@pulseframe/core';

export interface CreateRequest { task: GenV1Task; inputAssetId?: string }
let pending: CreateRequest | null = null;
const listeners = new Set<() => void>();
export const requestCreate = (r: CreateRequest): void => { pending = r; for (const l of [...listeners]) l(); };
export const peekCreateRequest = (): CreateRequest | null => pending;
export function takeCreateRequest(): CreateRequest | null { const r = pending; pending = null; return r; }
export function onCreateRequest(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
