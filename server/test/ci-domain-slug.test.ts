import { describe, expect, it } from 'vitest';
import { slugify, uniqueSkillSlugs } from '../src/modules/ci/domain/slug.js';

describe('ci slug (AC-18)', () => {
  it('AC-18 lowercases and turns every run of other characters into one dash', () => {
    /** A mixed name becomes a clean dash-separated slug. */
    expect(slugify('  Security  Reviewer!! v2 ', 'agent')).toBe('security-reviewer-v2');
  });

  it('AC-18 drops leading and trailing dashes', () => {
    /** Punctuation at the edges leaves no dash behind. */
    expect(slugify('--**My Agent**--', 'agent')).toBe('my-agent');
  });

  it('AC-18 falls back to agent or skill when nothing is left', () => {
    /** Names of only symbols or non-latin letters use the fallback of the call. */
    expect(slugify('!!!', 'agent')).toBe('agent');
    /** A name of non-latin letters uses the skill fallback. */
    expect(slugify('\u041F\u0440\u0438\u0432\u0435\u0442', 'skill')).toBe('skill');
    /** An empty name uses the fallback of the call. */
    expect(slugify('', 'skill')).toBe('skill');
  });

  it('AC-18 treats unicode letters as separators between ascii runs', () => {
    /** Accents split the word; digits are kept. */
    expect(slugify('caf\u00E9 2024', 'agent')).toBe('caf-2024');
  });

  it('AC-18 numbers duplicate skill slugs in link order', () => {
    /** The second and later duplicates get -2, -3, in order. */
    expect(uniqueSkillSlugs(['Lint', 'lint', 'LINT!', 'Other'])).toEqual(['lint', 'lint-2', 'lint-3', 'other']);
  });

  it('AC-18 never reuses a slug that a suffix would collide with', () => {
    /** A skill literally named lint-2 keeps its slug and the duplicate moves on. */
    expect(uniqueSkillSlugs(['lint', 'lint-2', 'lint'])).toEqual(['lint', 'lint-2', 'lint-3']);
  });

  it('AC-18 numbers duplicates of the fallback slug', () => {
    /** Several unnamable skills become skill, skill-2, skill-3. */
    expect(uniqueSkillSlugs(['!', '?', '#'])).toEqual(['skill', 'skill-2', 'skill-3']);
  });
});
