/**
 * C11a (wave 8 subject): the key strip of the selected clip. In the master view it is KeyStrip with the clip as given. In a format view
 * it is the PROJECTED clip (editor.viewDoc: the keys that apply in that format, the format's own where it has them), so the strip shows
 * what is on screen; KeyStrip itself stays not interactive there (it checks state.viewVariantId). Timeline's TrackRow is memoised and does
 * not see the viewed format, so the choice is made here, where the editor state is subscribed.
 */
import type { ReactElement } from 'react';
import { findClip, type Clip } from '@pulseframe/core';
import { KeyStrip } from '../KeyStrip.tsx';
import { useEditorState } from '../store.ts';

type StripProps = Parameters<typeof KeyStrip>[0];

export function ProjectedKeyStrip(props: StripProps): ReactElement | null {
  const { editor, state } = useEditorState();
  const projected: Clip | undefined = state.viewVariantId ? (() => { const vd = editor.viewDoc; return vd ? findClip(vd, props.clip.id)?.clip : undefined; })() : undefined;
  return <KeyStrip {...props} clip={projected ?? props.clip} />;
}
