/**
 * A skill run's history row (Copilot receipts, ActivityDialog): «מיומנות <name>» when the saved skills list still has the skill,
 * the id otherwise; the name is data (escaped text inside <bdi>). The names are literal test data (LABELLED); no server is involved.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SkillRunWords, idsToAsk, skillRunId } from './SkillRunLabel.tsx';

const draw = (lang: 'he' | 'en', id: string, names: Map<string, string>) => renderToStaticMarkup(createElement(SkillRunWords, { lang, id, names }));

describe('a skill run in the history views', () => {
  it('shows the skill\'s name when the store still has it, as text inside <bdi>', () => {
    expect(draw('he', 'skl_abcd1234', new Map([['skl_abcd1234', 'חם ורך']]))).toBe('מיומנות <bdi dir="auto" data-skill-id="skl_abcd1234">חם ורך</bdi>');
    expect(draw('en', 'skl_abcd1234', new Map([['skl_abcd1234', 'Warm']]))).toBe('Skill <bdi dir="auto" data-skill-id="skl_abcd1234">Warm</bdi>');
    expect(draw('he', 'skl_abcd1234', new Map([['skl_abcd1234', '<img src=x onerror=alert(1)>']]))).toContain('&lt;img src=x onerror=alert(1)&gt;</bdi>');
  });
  it('falls back to the id for a skill deleted since or a list not read', () => {
    expect(draw('he', 'skl_abcd1234', new Map())).toBe('מיומנות <bdi dir="auto" data-skill-id="skl_abcd1234">skl_abcd1234</bdi>');
    expect(draw('he', 'skl_abcd1234', new Map([['skl_other999', 'x']]))).toContain('>skl_abcd1234</bdi>');
  });
  it('reads the list only for skill-run labels not asked about yet', () => {
    expect(skillRunId('Skill skl_abcd1234')).toBe('skl_abcd1234');
    expect(skillRunId('Skill my private name')).toBeNull();
    expect(skillRunId(null)).toBeNull();
    expect(idsToAsk(['Lesson', null, undefined], new Set())).toEqual([]);
    expect(idsToAsk(['Skill skl_abcd1234', 'Skill skl_abcd1234', 'Skill skl_efgh5678'], new Set())).toEqual(['skl_abcd1234', 'skl_efgh5678']);
    expect(idsToAsk(['Skill skl_abcd1234', 'Skill skl_efgh5678'], new Set(['skl_abcd1234']))).toEqual(['skl_efgh5678']);
  });
});
