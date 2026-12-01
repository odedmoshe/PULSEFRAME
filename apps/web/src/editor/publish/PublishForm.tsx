/**
 * The form of one destination, drawn GENERICALLY from core PUBLISH_RULES[dest].fields by kind (line, paragraph, tags, choice,
 * datetime, yesno): no field is written by hand here, so a rule changed in core changes the form. Counters show the destination's
 * own numbers (characters with [...s].length, bytes with TextEncoder); the issue line under a field is validatePublish's, in words.
 * Presentational: the state lives in PublishStep.
 */
import { useId, type ReactElement } from 'react';
import { PUBLISH_RULES, PUBLISH_TERMS, type PublishDestinationId, type PublishField, type PublishIssue } from '@pulseframe/core';
import type { Lang } from '@pulseframe/i18n';
import { PUBLISH_TESTIDS as TID } from './publish.testids.ts';
import { byteCount, charCount, counterLine, issueLine, parseTags, px, tagChars, termViews, safeHref, type PublishFormState, type PublishKey } from './publish.logic.ts';

const fieldLabel = (lang: Lang, id: string): string => px(lang, `publish.field.${id}` as PublishKey);

export function IssueLine({ lang, id, issues }: { lang: Lang; id: string; issues: readonly PublishIssue[] | undefined }): ReactElement {
  return (
    <p className="pf-pub-issue" id={`pf-pub-issue-${id}`} data-testid={TID.issue(id)} aria-live="polite">
      {(issues ?? []).map((i) => <span key={i.code} className="pf-pub-issue-line" dir="auto">{issueLine(lang, i)}</span>)}
    </p>
  );
}

function Counter({ lang, id, kind, n, max }: { lang: Lang; id: string; kind: 'chars' | 'bytes'; n: number; max: number | null }): ReactElement | null {
  if (max === null) return null;
  const c = counterLine(lang, kind, n, max);
  return <span className={`pf-pub-counter${c.over ? ' is-over' : ''}`} data-testid={TID.counter(id)} data-over={c.over ? 'true' : 'false'}>{c.text}</span>;
}

function Choice({ lang, name, labelId, options, value, onChange, testId, describedBy }: { lang: Lang; name: string; labelId: string; options: { value: string; label: string }[]; value: string | null; onChange: (v: string) => void; testId: string; describedBy?: string }): ReactElement {
  return (
    <div role="radiogroup" aria-labelledby={labelId} aria-describedby={describedBy} className="pf-pub-choices" data-testid={testId} data-value={value ?? ''}>
      {options.map((o) => (
        <label key={o.value} className="pf-pub-choice"><input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} /><span>{o.label}</span></label>
      ))}
      {value === null && <span className="pf-pub-muted">{px(lang, 'publish.unanswered')}</span>}
    </div>
  );
}

export function TermRows({ lang, ids, testId }: { lang: Lang; ids: readonly string[]; testId?: string }): ReactElement | null {
  const rows = termViews(lang, ids);
  if (rows.length === 0) return null;
  return (
    <ul className="pf-pub-terms" {...(testId ? { 'data-testid': testId } : {})}>
      {rows.map((r) => {
        const href = safeHref(r.row.url);
        return (
          <li key={r.id} data-term={r.id}>
            {r.row.kind === 'quote' && <q className="pf-pub-quote" lang="en" dir="ltr">{r.row.quote}</q>}
            <span dir="auto">{r.text}</span>
            {lang === 'he' && r.row.kind === 'quote' && <span className="pf-pub-muted"> {px(lang, 'publish.quoteTranslation')}</span>}
            {r.notRead && <span className="pf-pub-muted"> {px(lang, 'publish.terms.notRead')}</span>}
            {href && <> <a href={href} target="_blank" rel="noopener noreferrer" dir="ltr">{px(lang, 'publish.terms.link')}</a></>}
            {r.readOn && <span className="pf-pub-muted"> · {px(lang, 'publish.terms.readOn', { date: r.readOn })}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function PublishForm({ lang, dest, form, onChange, issues, disabled }: { lang: Lang; dest: PublishDestinationId; form: PublishFormState; onChange: (patch: Partial<PublishFormState>) => void; issues: Record<string, PublishIssue[]>; disabled: boolean }): ReactElement {
  const uid = useId();
  const rules = PUBLISH_RULES[dest];
  const draw = (f: PublishField): ReactElement | null => {
    const id = `${uid}-${f.id}`, labelId = `${id}-label`, issueId = `pf-pub-issue-${f.id}`;
    const label = <span className="pf-pub-label" id={labelId}>{fieldLabel(lang, f.id)}</span>;
    const bad = (issues[f.id] ?? []).length > 0;
    switch (f.kind) {
      case 'line':
        return (
          <div className="pf-pub-field" key={f.id}>
            <label htmlFor={id}>{label}</label>
            <input id={id} type="text" dir="auto" className="pf-pub-input" value={form.title} onChange={(e) => onChange({ title: e.target.value })} aria-invalid={bad} aria-describedby={issueId} data-testid={TID.field(f.id)} autoComplete="off" />
            <Counter lang={lang} id={f.id} kind="chars" n={charCount(form.title.trim())} max={f.maxChars} />
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      case 'paragraph': {
        const max = f.maxUtf8Bytes ?? null;
        return (
          <div className="pf-pub-field" key={f.id}>
            <label htmlFor={id}>{label}</label>
            <textarea id={id} rows={5} dir="auto" className="pf-pub-input pf-pub-area" value={form.description} onChange={(e) => onChange({ description: e.target.value })} aria-invalid={bad} aria-describedby={issueId} data-testid={TID.field(f.id)} />
            <Counter lang={lang} id={f.id} kind="bytes" n={byteCount(form.description)} max={max} />
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      }
      case 'tags':
        return (
          <div className="pf-pub-field" key={f.id}>
            <label htmlFor={id}>{label}</label>
            <input id={id} type="text" dir="auto" className="pf-pub-input" value={form.tagsText} onChange={(e) => onChange({ tagsText: e.target.value })} aria-invalid={bad} aria-describedby={`${issueId} ${id}-hint`} data-testid={TID.field(f.id)} autoComplete="off" />
            <span className="pf-pub-muted" id={`${id}-hint`}>{px(lang, 'publish.tagsHint')}</span>
            <Counter lang={lang} id={f.id} kind="chars" n={tagChars(parseTags(form.tagsText))} max={f.maxTotalChars} />
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      case 'choice':
        return (
          <div className="pf-pub-field" key={f.id}>
            {label}
            <Choice lang={lang} name={id} labelId={labelId} value={form.visibility} testId={TID.field(f.id)} describedBy={`${id}-default`}
              options={f.values.map((v) => ({ value: v, label: px(lang, `publish.visibility.${v}` as PublishKey) }))} onChange={(v) => onChange({ visibility: v as PublishFormState['visibility'], visibilityTouched: true })} />
            {!form.visibilityTouched && <span className="pf-pub-muted" id={`${id}-default`}>{px(lang, 'publish.defaultPrivate')}</span>}
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      case 'datetime':
        if (form.visibility !== f.onlyWhen.equals) return <p className="pf-pub-muted" key={f.id}>{px(lang, 'publish.field.publishAtHint')}</p>;
        return (
          <div className="pf-pub-field" key={f.id}>
            <label htmlFor={id}>{label}</label>
            <input id={id} type="datetime-local" dir="ltr" className="pf-pub-input" value={form.publishAtLocal} onChange={(e) => onChange({ publishAtLocal: e.target.value })} aria-invalid={bad} aria-describedby={issueId} data-testid={TID.field(f.id)} />
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      case 'yesno': {
        const v = f.id === 'madeForKids' ? form.madeForKids : form.syntheticMedia;
        const set = (x: string) => onChange(f.id === 'madeForKids' ? { madeForKids: x === 'yes' } : { syntheticMedia: x === 'yes' });
        const note = f.id === 'syntheticMedia' ? PUBLISH_TERMS[(f as Extract<PublishField, { id: 'syntheticMedia' }>).note] : undefined;
        return (
          <div className="pf-pub-field" key={f.id}>
            {label}
            <Choice lang={lang} name={id} labelId={labelId} value={v === null ? null : v ? 'yes' : 'no'} testId={TID.field(f.id)} describedBy={issueId}
              options={[{ value: 'yes', label: px(lang, 'publish.yes') }, { value: 'no', label: px(lang, 'publish.no') }]} onChange={set} />
            {note && <TermRows lang={lang} ids={[(f as Extract<PublishField, { id: 'syntheticMedia' }>).note]} />}
            <IssueLine lang={lang} id={f.id} issues={issues[f.id]} />
          </div>
        );
      }
    }
  };
  return <fieldset className="pf-pub-form" disabled={disabled}>{rules.fields.map(draw)}</fieldset>;
}
