/**
 * «מה עובר ומה לא»: the notes of an export or an import plan, grouped by level (approximated, dropped, information). Approximated and dropped
 * groups are folded (a <details> with the sum of their counts); each row says its line (interchange.note.<code>), its count, the data of the
 * note in <bdi dir="ltr"> and, when `onJump` is given and the note has a time, «מעבר» to it (export only: an import plan has no sequence yet).
 */
import type { ReactElement } from 'react';
import type { IxNote } from '@pulseframe/core';
import { Button } from '../../ds/index.ts';
import { INTERCHANGE_TESTIDS as TID } from './interchange.testids.ts';
import type { InterchangeStrings } from './interchange.strings.ts';
import { detailLine, type NoteGroup } from './interchange.logic.ts';

export function NoteGroups({ groups, S, onJump }: { groups: NoteGroup[]; S: InterchangeStrings; onJump?: (at: IxNote['at']) => void }): ReactElement {
  if (groups.length === 0) return <p className="pf-ix-muted">{S.own('noNotes')}</p>;
  return <>{groups.map((g) => <NoteGroupView key={g.level} g={g} S={S} onJump={onJump} />)}</>;
}

function NoteGroupView({ g, S, onJump }: { g: NoteGroup; S: InterchangeStrings; onJump?: (at: IxNote['at']) => void }): ReactElement {
  const rows = (
    <ul className="pf-ix-notes">
      {g.rows.map((n) => {
        const extra = detailLine(n.detail);
        return (
          <li key={n.code} className="pf-ix-note" data-testid={TID.note(n.code)} data-level={n.level} data-count={n.count}>
            <span>{S.note(n.code)}</span>
            {n.count > 1 && <span className="pf-ix-count"><bdi dir="ltr">{S.own('times', { n: n.count })}</bdi></span>}
            {extra && <bdi dir="ltr" className="pf-ix-name">{extra}</bdi>}
            {onJump && n.at && <Button size="sm" data-testid={TID.noteJump(n.code)} onClick={() => onJump(n.at)}>{S.jump}</Button>}
          </li>
        );
      })}
    </ul>
  );
  if (!g.folded) return <div className="pf-ix-group" data-level={g.level}><h4 className="pf-ix-h">{S.level(g.level)}</h4>{rows}</div>;
  return (
    <details className="pf-ix-fold" data-level={g.level}>
      <summary>{S.level(g.level)} · <bdi dir="ltr">{g.total}</bdi></summary>
      {rows}
    </details>
  );
}
