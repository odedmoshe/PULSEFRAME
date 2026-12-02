/**
 * A skill run's row in the history views (Copilot receipts, ActivityDialog). The transaction's label is `Skill skl_…` (the id: a
 * name is the owner's data and never goes into the op log), so the views read the saved skills list (skillsApi.list) when such a row
 * is shown and draw «מיומנות <name>»; a skill deleted since, an unreadable list or a list not read yet falls back to the id. The name
 * is data: rendered as text inside <bdi>, never as markup.
 */
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@pulseframe/i18n';
import { sk } from './skills.strings.ts';
import { skillsApi } from './skillsApi.ts';

/** The skill id of a skill run's label (`Skill skl_…`), else null. */
export function skillRunId(label: string | null | undefined): string | null {
  const m = label ? /^Skill (skl_[A-Za-z0-9]{8,24})$/.exec(label) : null;
  return m ? m[1]! : null;
}

/** The skill ids named by skill-run labels that were not asked about yet (empty = no read needed). */
export function idsToAsk(labels: readonly (string | null | undefined)[], asked: ReadonlySet<string>): string[] {
  return [...new Set(labels.map(skillRunId).filter((x): x is string => !!x))].filter((id) => !asked.has(id));
}

/** «מיומנות <name>» — the name from `names` when the store still has the skill, else the id. */
export function SkillRunWords({ lang, id, names }: { lang: Lang; id: string; names: ReadonlyMap<string, string> }) {
  const name = names.get(id);
  return <>{sk(lang, 'history')} <bdi dir="auto" data-skill-id={id}>{name ?? id}</bdi></>;
}

/**
 * The names of the saved skills, read once when the first skill-run row appears (and again only when a row names an id that was not
 * asked about yet: a skill saved and run after the view opened). A failed read leaves the ids shown.
 */
export function useSkillNames(labels: readonly (string | null | undefined)[], list: () => Promise<{ skills: readonly { id: string; name: string }[] }> = () => skillsApi.list()): ReadonlyMap<string, string> {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const key = idsToAsk(labels, asked.current).join(',');
  // the ids go into `asked` as the read starts, so the next render's key is empty: the read is never cancelled by that change, only
  // dropped when the view is gone
  useEffect(() => {
    if (!key) return;
    for (const id of key.split(',')) asked.current.add(id);
    list().then((r) => { if (mounted.current) setNames(new Map(r.skills.map((s) => [s.id, s.name]))); }, () => undefined);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return names;
}
