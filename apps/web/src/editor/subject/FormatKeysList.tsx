/**
 * The inspector list of a format's keys (wave 8 subject, verifier C11b): «מפתחות בפורמט הזה: N», delete one key (one
 * set_variant_keyframes with the property's whole list minus that key), «ביטול העקיבה» (keys: null). Mounted by ONE pre-pass line in
 * InspectorObject FormatScope; renders nothing until SUBJECT_UI_BUILT. W3 owns it.
 */
import type { ReactElement } from 'react';
import type { Clip } from '@pulseframe/core';

export function FormatKeysList(props: { clip: Clip; variantId: string }): ReactElement | null {
  void props;
  return null;
}
