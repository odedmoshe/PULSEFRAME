/**
 * The name on another participant's playhead marker (journey audit 2026-12-02): with the same project open in two tabs, each tab
 * showed the other's marker as «user:local», the internal actor id. The owner's own other tab is now named as such.
 */
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@pulseframe/i18n';
import { ghostName } from './ghostLabel.ts';

const tOf = (lang: 'he' | 'en') => (k: string) => (dictionaries[lang] as Record<string, string>)[k] ?? k;

describe('ghostName', () => {
  it('the same person in another tab or window: «בלשונית אחרת» / "In another tab", never the actor id', () => {
    expect(ghostName({ actor: 'user:local', kind: 'user' }, 'user:local', tOf('he'))).toBe('בלשונית אחרת');
    expect(ghostName({ actor: 'user:local', kind: 'user' }, 'user:local', tOf('en'))).toBe('In another tab');
  });
  it('an agent is «סוכן» / "Agent", as before', () => {
    expect(ghostName({ actor: 'agent:local', kind: 'agent' }, 'user:local', tOf('he'))).toBe('סוכן');
  });
  it('someone else keeps the name they carry (no invented name)', () => {
    expect(ghostName({ actor: 'user:dana', kind: 'user' }, 'user:local', tOf('en'))).toBe('user:dana');
  });
});
