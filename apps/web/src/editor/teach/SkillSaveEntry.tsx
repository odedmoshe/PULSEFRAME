/**
 * «שמירה כמיומנות…» in the teach dialog's footer (wave 8 skills; skills-plan §3.6 clip source, W3). A button opens an inline name field,
 * filled with the ticked parts' words joined « · » (suggestedName); Enter (or «שמירה») saves through skillsApi.save({projectId, clipId,
 * name, partKeys}) — the server derives the parts from the owner's own edits, never from anything this page sends — then a toast
 * `skills.saved` with the name isolated. A refusal stays beside the field in words (translateRefusal); a warning (name_taken,
 * name_cleaned) is one line each. Renders nothing until SKILLS_UI_BUILT (a stub never shows a dead button). The focus goes to the field
 * when it opens and back to the button when it closes, in a layout effect (no timer: deferredFocus.test.ts).
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SKILL_LIMITS } from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import './skills.css';
import { saveSkill, savedTitle, suggestedName } from './skills.logic.ts';
import { SKILLS_UI_BUILT } from './skills.state.ts';
import { skillsApi } from './skillsApi.ts';
import { sk } from './skills.strings.ts';
import { SKILLS_TESTIDS as TID } from './skills.testids.ts';

export function SkillSaveEntry(props: { clipId: string; projectId?: string; partKeys?: readonly string[]; words?: readonly string[] }) {
  const { editor, state } = useEditorState();
  const lang = state.lang;
  const suggestion = suggestedName(props.words ?? []);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const intent = useRef<'field' | 'button' | null>(null);
  useLayoutEffect(() => {
    if (intent.current === 'field') field.current?.focus();
    else if (intent.current === 'button') button.current?.focus();
    intent.current = null;
  });
  if (!SKILLS_UI_BUILT) return null;
  const name = typed ?? suggestion;
  const partKeys = props.partKeys ?? [];
  const can = !!props.projectId && partKeys.length > 0 && name.trim().length > 0 && !busy;
  const openField = () => { setOpen(true); setError(null); setWarnings([]); setTyped(null); intent.current = 'field'; };
  const closeField = () => { setOpen(false); setError(null); intent.current = 'button'; };
  const save = async () => {
    if (!can || !props.projectId) return;
    setBusy(true); setError(null);
    const r = await saveSkill(skillsApi, lang, { projectId: props.projectId, clipId: props.clipId, name, partKeys: [...partKeys] });
    setBusy(false);
    if (r.kind === 'failed') { setError(r.message); return; }
    setWarnings(r.warnings);
    setOpen(false); intent.current = 'button';
    editor.notify({ kind: 'info', title: savedTitle(lang, r.name) });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void save(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeField(); }
  };
  return (
    <>
      {!open && <button type="button" className="ghost" ref={button} data-testid={TID.saveAs} onClick={openField}>{sk(lang, 'saveAs')}</button>}
      {open && (
        <span className="pf-skill-save">
          <label className="pf-skill-save-name">
            <span>{sk(lang, 'nameField')}</span>
            <input ref={field} type="text" dir="auto" value={name} maxLength={SKILL_LIMITS.nameChars * 4} aria-describedby="pf-skill-name-hint" data-testid={TID.nameField}
              onChange={(e) => { setTyped(e.target.value); setError(null); }} onKeyDown={onKey} />
          </label>
          <button type="button" className="primary" data-testid={TID.save} disabled={!can} aria-busy={busy || undefined} onClick={() => void save()}>{busy ? sk(lang, 'saving') : sk(lang, 'save')}</button>
          <button type="button" className="ghost" onClick={closeField}>{sk(lang, 'cancel')}</button>
          <span id="pf-skill-name-hint" className="pf-skill-hint">{partKeys.length === 0 ? sk(lang, 'noParts') : sk(lang, 'nameHint')}</span>
        </span>
      )}
      {error && <span role="alert" className="pf-skill-err" data-testid={TID.saveError}><bdi dir="auto">{error}</bdi></span>}
      {warnings.map((w) => <span key={w} role="status" className="pf-skill-hint" data-testid={TID.saveWarning}>{w}</span>)}
    </>
  );
}
