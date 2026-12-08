import { describe, it, expect } from 'vitest';
import {
  collectInjection,
  comparePaths,
  contextTypeOf,
  groupByFolder,
  groupHeadingOf,
  inheritedFor,
  newlyAdded,
  outlineOf,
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

describe('groupHeadingOf', () => {
  it('SPEC-03 AC-2 maps specs, docs and insights to fixed headings without regard to case', () => {
    expect(groupHeadingOf('specs')).toBe('Project specifications');
    expect(groupHeadingOf('Specs')).toBe('Project specifications');
    expect(groupHeadingOf('DOCS')).toBe('Project docs');
    expect(groupHeadingOf('insights')).toBe('Project insights');
  });

  it('SPEC-03 AC-3 AC-10 builds "Project X" from the configured spelling for any other type', () => {
    expect(groupHeadingOf('adr')).toBe('Project adr');
    expect(groupHeadingOf('ADR')).toBe('Project ADR');
    expect(groupHeadingOf('specifications')).toBe('Project specifications');
    expect(groupHeadingOf('constructor')).toBe('Project constructor');
  });
});

describe('groupByFolder', () => {
  const item = (path: string, type: string) => ({ path, type });

  it('SPEC-03 AC-4 orders groups by the configured folders', () => {
    const groups = groupByFolder([item('specs/a.md', 'specs'), item('adr/x.md', 'adr')], ['adr', 'specs']);
    expect(groups.map((g) => [g.type, g.heading])).toEqual([
      ['adr', 'Project adr'],
      ['specs', 'Project specifications'],
    ]);
  });

  it('SPEC-03 AC-5 keeps input order inside a group', () => {
    const groups = groupByFolder(
      [item('docs/b.md', 'docs'), item('specs/s.md', 'specs'), item('docs/a.md', 'docs')],
      FOLDERS,
    );
    expect(groups.map((g) => g.items.map((i) => i.path))).toEqual([['specs/s.md'], ['docs/b.md', 'docs/a.md']]);
  });

  it('SPEC-03 AC-6 emits no empty groups', () => {
    expect(groupByFolder([item('docs/a.md', 'docs')], FOLDERS).map((g) => g.type)).toEqual(['docs']);
    expect(groupByFolder([], FOLDERS)).toEqual([]);
  });

  it('SPEC-03 AC-10 keeps specs and specifications as two groups with the same heading, and puts an unconfigured type last', () => {
    const groups = groupByFolder(
      [item('x/a.md', 'other'), item('specifications/b.md', 'specifications'), item('specs/a.md', 'specs')],
      ['specs', 'specifications'],
    );
    expect(groups.map((g) => [g.type, g.heading])).toEqual([
      ['specs', 'Project specifications'],
      ['specifications', 'Project specifications'],
      ['other', 'Project other'],
    ]);
  });
});

describe('outlineOf', () => {
  const ok = (path: string, type: string, tokens: number | null) => ({ path, type, tokens, status: 'ok' as const });

  it('SPEC-03 AC-22 AC-23 groups ok entries with a token subtotal and ordered paths, each path once', () => {
    const out = outlineOf(
      [ok('docs/b.md', 'docs', 2), ok('specs/a.md', 'specs', 5), ok('docs/b.md', 'docs', 2), ok('docs/c.md', 'docs', 3)],
      FOLDERS,
    );
    expect(out).toEqual([
      { type: 'specs', heading: 'Project specifications', tokens: 5, paths: ['specs/a.md'] },
      { type: 'docs', heading: 'Project docs', tokens: 5, paths: ['docs/b.md', 'docs/c.md'] },
    ]);
  });

  it('SPEC-03 AC-24 leaves missing attachments out', () => {
    const out = outlineOf(
      [
        { path: 'docs/gone.md', type: 'docs', tokens: null, status: 'missing' },
        { path: 'notes/z.md', type: null, tokens: null, status: 'missing' },
        ok('docs/a.md', 'docs', 1),
      ],
      FOLDERS,
    );
    expect(out.map((g) => g.paths)).toEqual([['docs/a.md']]);
  });

  it('SPEC-03 AC-25 is empty with no ok entries', () => {
    expect(outlineOf([], FOLDERS)).toEqual([]);
    expect(outlineOf([{ path: 'docs/a.md', type: 'docs', tokens: null, status: 'missing' }], FOLDERS)).toEqual([]);
  });

  it('SPEC-03 AC-10 derives the heading from the configured type, not from the path spelling', () => {
    const out = outlineOf([ok('Specs/a.md', 'specs', 1)], FOLDERS);
    expect(out[0]?.heading).toBe('Project specifications');
  });
});
