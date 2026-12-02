/**
 * The inspector list of a format's keys (wave 8 subject, verifier C11b): «מפתחות בפורמט הזה: N», delete one key (one
 * set_variant_keyframes with the property's whole list minus that key), «ביטול העקיבה» (keys: null). Mounted by ONE pre-pass line in
 * InspectorObject FormatScope; renders nothing until SUBJECT_UI_BUILT, and nothing while the format has no keys for the clip.
 * Reads the STORED override (editor.doc), not the projection. Editing on the key strip and the path comes later (subject.keys.readOnly).
 */
import type { ReactElement } from 'react';
import * as T from '@pulseframe/time';
import type { Clip } from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import { subjectT } from './subject.strings.ts';
import { SUBJECT_TESTIDS as TID } from './subject.testids.ts';
import { clearKeysOps, deleteKeyOps, formatKeyRows, formatKeyTotal } from './formatKeys.ts';
import './subject.css';

export function FormatKeysList(props: { clip: Clip; variantId: string }): ReactElement | null {
  const { clip, variantId } = props;
  const { editor, state } = useEditorState();
  const keys = state.doc?.variants?.[variantId]?.overrides[clip.id]?.keyframes;
  const rows = formatKeyRows(keys);
  if (!rows.length) return null;
  const s = subjectT(state.lang);
  const rate = editor.rate;
  return (
    <div className="subject-keys" data-testid={TID.keys}>
      <div className="subject-keys-head">
        <strong>{s('subject.keys.title', { n: formatKeyTotal(keys) })}</strong>
        <button type="button" className="ghost" data-testid={TID.clear} onClick={() => void editor.commit(clearKeysOps(variantId, clip.id), 'Stop following the subject')}>{s('subject.keys.clear')}</button>
      </div>
      <ul>
        {rows.map((r, i) => (
          <li key={`${r.prop}-${r.index}`} data-testid={TID.keyRow(i)}>
            <span className="num">{r.prop} · {T.toTimecode(T.add(clip.start, r.key.time), rate)} · {Math.round(r.key.value * 1e4) / 1e4}</span>
            <button type="button" className="ghost" data-testid={TID.keyDelete(i)} aria-label={`${s('subject.keys.delete')}: ${r.prop} ${T.toTimecode(T.add(clip.start, r.key.time), rate)}`} onClick={() => void editor.commit(deleteKeyOps(variantId, clip.id, keys, r.prop, r.index), 'Delete a format key')}>{s('subject.keys.delete')}</button>
          </li>
        ))}
      </ul>
      <p className="subject-keys-note">{s('subject.keys.dragAdds')}. {s('subject.keys.readOnly')}</p>
    </div>
  );
}
