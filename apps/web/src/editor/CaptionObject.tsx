/**
 * A caption chosen as the object (owner report 2026-12-01): «when I click a word in the video from the captions I want the side
 * panel to show ALL the options to change and style what I selected». The style tab holds the caption controls of its track (the
 * style lives on the track: every caption of that track changes; the schema has no per-caption style, so no "this caption only"
 * choice is offered). The words tab edits the cue (update_cue) or, for a transcript-following track, the transcript phrase
 * (correct_transcript), so the transcript stays the one source. Every change is a registered op through editor.commit.
 */
import { useEffect, useState } from 'react';
import { useEditorState } from './store.ts';
import { CaptionControls } from './TranscriptPanel.tsx';
import { CAP_STRINGS } from './captions.strings.ts';
import { pickedCaption } from './captionSource.logic.ts';

/** The style tab of a chosen caption: its track's controls (drawn here when the inspector shows the object, CaptionHostContext). */
export function CaptionStyleTab({ trackId }: { trackId: string }) {
  const { editor } = useEditorState();
  return <div data-testid="caption-object-style"><CaptionControls editor={editor} trackId={trackId} place="object" /></div>;
}

/** The style tab of a selected cue (a clip of a manual caption track): the controls of the cue's track. */
export function CaptionCueStyleTab() {
  const { editor } = useEditorState();
  const tid = editor.selected?.track.id;
  return tid ? <CaptionStyleTab trackId={tid} /> : null;
}

/** The words of a chosen transcript caption: the phrase it shows, corrected in the transcript (one correct_transcript commit). */
export function CaptionPhraseTab() {
  const { editor, state } = useEditorState();
  const C = CAP_STRINGS[state.lang];
  const picked = state.doc ? pickedCaption(state.doc, state.captionPick) : null;
  const text = picked?.segment.text ?? '';
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text, picked?.segment.id]);
  if (!picked) return null;
  const save = () => {
    const words = draft.trim();
    if (!words || words === text) { setDraft(text); return; }
    void editor.commit([{ op: 'correct_transcript', args: { assetId: picked.assetId, segmentId: picked.segment.id, text: words } }], 'Edit caption');
  };
  return (
    <div className="fields" data-testid="caption-object-words">
      <label className="insp-area">{C.words}
        <textarea dir="auto" rows={3} value={draft} data-testid="caption-phrase-text" onChange={(e) => setDraft(e.target.value)} onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') { setDraft(text); } }} />
      </label>
      <p className="muted insp-note">{C.wordsPhrase}</p>
      <p className="muted insp-note" role="note" data-testid="caption-follows-transcript">{C.followsTranscript}</p>
    </div>
  );
}
