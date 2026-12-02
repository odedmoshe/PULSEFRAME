/**
 * «הצעות סאונד» — the suggestion chips on the timeline (wave 8 sounddesign), mounted by one pre-pass line beside RenderCacheLane. BUILDER
 * W3 builds it only if there is room after the card (verify "Cut first": the card with jump-to is what must work). Until then it draws
 * nothing. Props are fixed by the mount in Timeline.tsx.
 */
import type { ReactElement } from 'react';

export interface SoundSuggestionLaneProps { pxPerSecond: number; frameRate: { num: number; den: number }; lang: 'he' | 'en'; onSeek: (frame: number) => void }

export function SoundSuggestionLane(props: SoundSuggestionLaneProps): ReactElement | null {
  void props;
  return null;
}
