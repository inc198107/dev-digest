import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the smart diff groups: the first role is shown first. */
export const SMART_DIFF_ROLE_ORDER: readonly SmartDiffRole[] = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
];

/**
 * One classification rule. A path matches when ANY of the listed conditions holds. All values are
 * lowercase; matching is done on the lowercased POSIX path with plain string operations only
 * (no regexes), so untrusted paths cannot cause backtracking.
 */
export interface SmartDiffRule {
  /** Role assigned on a match. */
  role: SmartDiffRole;
  /** Any directory segment (everything before the file name) equals one of these. */
  dirs?: readonly string[];
  /** The path contains one of these substrings, checked against `/` + path (e.g. `/migrations/meta/`). */
  pathContains?: readonly string[];
  /** The file name equals one of these. */
  names?: readonly string[];
  /** The file name starts with one of these. */
  namePrefixes?: readonly string[];
  /** The file name ends with one of these. */
  nameSuffixes?: readonly string[];
  /** The file name contains one of these. */
  nameContains?: readonly string[];
}

/** Directory segments that hold documentation or specs. */
export const DOCS_DIRS: readonly string[] = ['docs', 'specs'];

/**
 * Classification rules in check order (first match wins): boilerplate, tests, wiring, docs.
 * A file that matches none of them is `core`.
 */
export const SMART_DIFF_RULES: readonly SmartDiffRule[] = [
  {
    role: 'boilerplate',
    names: ['yarn.lock', 'cargo.lock', 'pnpm-lock.yaml', 'package-lock.json', 'poetry.lock', 'composer.lock', 'go.sum'],
    dirs: ['dist', 'build', '__snapshots__', '.next', 'coverage', 'node_modules'],
    pathContains: ['/migrations/meta/'],
    nameSuffixes: ['.snap', '.min.js', '.min.css', '.lock', '.map'],
    nameContains: ['.generated.'],
  },
  {
    role: 'tests',
    dirs: ['test', 'tests', '__tests__', 'e2e', '__mocks__', 'fixtures'],
    nameContains: ['.test.', '.spec.'],
  },
  {
    role: 'wiring',
    dirs: ['.claude', '.github', '.vscode'],
    names: ['package.json', 'dockerfile', 'pnpm-workspace.yaml'],
    namePrefixes: ['index.', 'tsconfig', '.eslintrc', '.prettierrc', '.env', 'docker-compose'],
    nameContains: ['.config.'],
  },
  {
    role: 'docs',
    dirs: DOCS_DIRS,
    nameSuffixes: ['.md', '.mdx', '.rst'],
    names: ['readme', 'changelog', 'license', 'licence', 'notice', 'contributing'],
    namePrefixes: ['readme.', 'changelog.', 'license.', 'licence.'],
  },
];
