import { describe, it, expect } from 'vitest';
import {
  collectInjection,
  comparePaths,
  contextTypeOf,
  inheritedFor,
  newlyAdded,
  skipReasonOf,
  totalTokens,
  usedByCounts,
} from '../src/modules/project-context/domain.js';

/** Pure rules of the project-context module: no fakes needed. */

const FOLDERS = ['specs', 'docs', 'insights'];

describe('contextTypeOf (AC-1, AC-2, AC-4, AC-5)', () => {
  it('accepts .md in any case under a configured folder at any depth', () => {
    expect(contextTypeOf('docs/a.md', FOLDERS)).toBe('docs');
    expect(contextTypeOf('docs/NOTES.MD', FOLDERS)).toBe('docs');
    expect(contextTypeOf('packages/x/specs/a.md', FOLDERS)).toBe('specs');
  });

  it('matches folder names case-insensitively and returns the configured spelling', () => {
    expect(contextTypeOf('Docs/a.md', FOLDERS)).toBe('docs');
    expect(contextTypeOf('SPECS/a.md', FOLDERS)).toBe('specs');
  });

  it('returns the outermost matching folder', () => {
    expect(contextTypeOf('docs/specs/a.md', FOLDERS)).toBe('docs');
    expect(contextTypeOf('app/specs/docs/a.md', FOLDERS)).toBe('specs');
  });

  it('rejects files outside the folders, non-markdown files and a folder named like a file', () => {
    expect(contextTypeOf('README.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('src/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs/a.txt', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs.md', FOLDERS)).toBeNull();
  });

  it('rejects node_modules and dot-folders anywhere in the path', () => {
    expect(contextTypeOf('docs/node_modules/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('node_modules/docs/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('.github/docs/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs/.hidden/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs/.a.md', FOLDERS)).toBeNull();
  });

  it('rejects traversal, backslashes, absolute and empty-segment paths', () => {
    expect(contextTypeOf('docs/../a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs\\a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('/docs/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('C:/docs/a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs//a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('docs/./a.md', FOLDERS)).toBeNull();
    expect(contextTypeOf('', FOLDERS)).toBeNull();
  });
});

describe('comparePaths (AC-8)', () => {
  it('orders by code units, not by locale', () => {
    const sorted = ['docs/b.md', 'docs/B.md', 'docs/a.md', 'docs/Z.md'].sort(comparePaths);
    expect(sorted).toEqual(['docs/B.md', 'docs/Z.md', 'docs/a.md', 'docs/b.md']);
    expect(comparePaths('a', 'a')).toBe(0);
  });
});

const SKILLS = [
  { id: 's1', name: 'One', paths: ['docs/b.md', 'docs/c.md'] },
  { id: 's2', name: 'Two', paths: ['docs/c.md', 'docs/d.md'] },
];

describe('collectInjection (AC-57)', () => {
  it('orders agent paths first, then skills in link order, first occurrence wins', () => {
    expect(collectInjection(['docs/d.md', 'docs/a.md'], SKILLS)).toEqual([
      'docs/d.md',
      'docs/a.md',
      'docs/b.md',
      'docs/c.md',
    ]);
  });

  it('is empty with nothing attached', () => {
    expect(collectInjection([], [])).toEqual([]);
  });
});

describe('inheritedFor (AC-24)', () => {
  it('lists skill paths in injection order without the agent own paths, with skill id and name', () => {
    expect(inheritedFor(['docs/b.md'], SKILLS)).toEqual([
      { path: 'docs/c.md', skill_id: 's1', skill_name: 'One' },
      { path: 'docs/d.md', skill_id: 's2', skill_name: 'Two' },
    ]);
  });
});

describe('totalTokens (AC-25, AC-26)', () => {
  it('counts each path once and ignores missing documents', () => {
    expect(
      totalTokens([
        { path: 'a', tokens: 10 },
        { path: 'a', tokens: 10 },
        { path: 'b', tokens: null },
        { path: 'c', tokens: 5 },
      ]),
    ).toBe(15);
  });
});

describe('usedByCounts (AC-46)', () => {
  it('counts distinct agents through direct attachment or an enabled linked skill', () => {
    const counts = usedByCounts(
      [
        { agentId: 'a1', path: 'docs/x.md' },
        { agentId: 'a2', path: 'docs/x.md' },
      ],
      [
        { skillId: 's1', path: 'docs/x.md' },
        { skillId: 's1', path: 'docs/y.md' },
        { skillId: 's9', path: 'docs/z.md' },
      ],
      [
        { agentId: 'a1', skillIds: ['s1'] },
        { agentId: 'a3', skillIds: ['s1'] },
        { agentId: 'a4', skillIds: [] },
      ],
    );
    expect(counts.get('docs/x.md')).toBe(3);
    expect(counts.get('docs/y.md')).toBe(2);
    expect(counts.has('docs/z.md')).toBe(false);
  });
});

describe('newlyAdded (AC-36)', () => {
  it('returns only the paths not stored yet', () => {
    expect(newlyAdded(['a', 'b'], ['b', 'c', 'a', 'd'])).toEqual(['c', 'd']);
  });
});

describe('skipReasonOf (AC-70)', () => {
  it('passes the failure kind through as the trace reason', () => {
    expect(skipReasonOf('missing')).toBe('missing');
    expect(skipReasonOf('no_clone')).toBe('no_clone');
    expect(skipReasonOf('not_allowed')).toBe('not_allowed');
  });
});
