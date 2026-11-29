import { describe, it, expect } from 'vitest';
import { classifyFile } from '../src/modules/reviews/smart-diff/classify.js';
import { SMART_DIFF_ROLE_ORDER } from '../src/modules/reviews/smart-diff/constants.js';

/**
 * Smart diff classifier table, pure: a changed file path maps to exactly one role. Rules are
 * evaluated in order and the first match wins: boilerplate, tests, wiring, docs, core (fallback).
 * This table is the oracle for the classifier implementation. No DB, HTTP or filesystem.
 */

type Row = [path: string, role: string];

const BOILERPLATE: Row[] = [
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['pnpm-lock.yaml', 'boilerplate'],
  ['server/pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['e2e/package-lock.json', 'boilerplate'],
  ['dist/index.js', 'boilerplate'],
  ['server/dist/app.js', 'boilerplate'],
  ['build/output.js', 'boilerplate'],
  ['client/build/main.js', 'boilerplate'],
  ['client/src/components/__snapshots__/card.test.tsx.snap', 'boilerplate'],
  ['server/test/__snapshots__/out.txt', 'boilerplate'],
  ['client/src/ui/button.snap', 'boilerplate'],
  ['server/src/foo.snap', 'boilerplate'],
  ['server/src/api.generated.ts', 'boilerplate'],
  ['client/src/types.generated.d.ts', 'boilerplate'],
  ['public/vendor.min.js', 'boilerplate'],
  ['client/public/lib/app.min.js', 'boilerplate'],
  ['server/src/db/migrations/meta/_journal.json', 'boilerplate'],
  ['server/src/db/migrations/meta/0001_snapshot.json', 'boilerplate'],
  ['Gemfile.lock', 'boilerplate'],
  ['composer.lock', 'boilerplate'],
  ['flake.lock', 'boilerplate'],
  ['go.sum', 'boilerplate'],
  ['services/api/go.sum', 'boilerplate'],
  ['client/.next/server/app.js', 'boilerplate'],
  ['coverage/lcov.info', 'boilerplate'],
  ['client/node_modules/x/index.js', 'boilerplate'],
  ['public/app.js.map', 'boilerplate'],
];

const TESTS: Row[] = [
  ['server/src/modules/pulls/service.test.ts', 'tests'],
  ['client/src/components/card.test.tsx', 'tests'],
  ['client/src/hooks/use-pull.test.ts', 'tests'],
  ['server/test/db.it.test.ts', 'tests'],
  ['server/src/modules/agents/repository.it.test.ts', 'tests'],
  ['server/src/modules/agents/service.spec.ts', 'tests'],
  ['reviewer-core/src/score.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['reviewer-core/test/fixtures.ts', 'tests'],
  ['client/tests/setup.ts', 'tests'],
  ['server/tests/util.ts', 'tests'],
  ['client/src/__tests__/helpers.ts', 'tests'],
  ['server/src/__tests__/setup.ts', 'tests'],
  ['e2e/flows/import-pr.json', 'tests'],
  ['e2e/run.mjs', 'tests'],
  ['server/src/__mocks__/github.ts', 'tests'],
  ['client/src/__mocks__/api.ts', 'tests'],
  ['server/fixtures/pr.json', 'tests'],
];

const WIRING: Row[] = [
  ['server/src/modules/pulls/index.ts', 'wiring'],
  ['client/src/components/diff-viewer/index.ts', 'wiring'],
  ['reviewer-core/src/index.js', 'wiring'],
  ['package.json', 'wiring'],
  ['server/package.json', 'wiring'],
  ['client/vitest.config.mts', 'wiring'],
  ['client/next.config.ts', 'wiring'],
  ['server/vitest.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['client/.eslintrc.json', 'wiring'],
  ['server/.env.example', 'wiring'],
  ['.env', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['docker-compose.override.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['.github/CODEOWNERS', 'wiring'],
  ['.claude/settings.json', 'wiring'],
  ['.claude/agents/implementer.md', 'wiring'],
  ['.prettierrc', 'wiring'],
  ['client/.prettierrc.json', 'wiring'],
  ['pnpm-workspace.yaml', 'wiring'],
  ['client/pnpm-workspace.yaml', 'wiring'],
  ['.vscode/settings.json', 'wiring'],
];

const DOCS: Row[] = [
  ['CONTRIBUTING.md', 'docs'],
  ['server/src/modules/repo-intel/README.md', 'docs'],
  ['README.md', 'docs'],
  ['server/README', 'docs'],
  ['README', 'docs'],
  ['docs/architecture.txt', 'docs'],
  ['docs/plans/smart-diff.md', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['CHANGELOG', 'docs'],
  ['LICENSE', 'docs'],
  ['README.txt', 'docs'],
  ['server/README.rst', 'docs'],
  ['CHANGELOG.rst', 'docs'],
  ['LICENSE.txt', 'docs'],
  ['specs/_TEMPLATE.md', 'docs'],
  ['server/specs/feature.txt', 'docs'],
];

const CORE: Row[] = [
  ['server/src/modules/reviews/service.ts', 'core'],
  ['client/src/app/page.tsx', 'core'],
  ['server/src/modules/pulls/patch-size.ts', 'core'],
  ['reviewer-core/src/score.ts', 'core'],
  ['src/map.ts', 'core'],
  ['server/src/readmeParser.ts', 'core'],
];

/**
 * Contested cases, pinned by rule order (first match wins):
 * - `__tests__/__snapshots__/x.snap` is boilerplate: rule 1 (snapshots) beats rule 2 (`__tests__/`).
 * - `.claude/skills/security/SKILL.md` is wiring: rule 3 (`.claude/`) beats rule 4 (`*.md`).
 * - `e2e/README.md` is tests: rule 2 (`e2e/`) beats rule 4 (`*.md`), decision H2.
 */
const CONTESTED: Row[] = [
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['e2e/README.md', 'tests'],
];

describe('classifyFile', () => {
  it.each(BOILERPLATE)('boilerplate: %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it.each(TESTS)('tests: %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it.each(WIRING)('wiring: %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it.each(DOCS)('docs: %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it.each(CORE)('core fallback: %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it.each(CONTESTED)('contested (rule order): %s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });
});

describe('SMART_DIFF_ROLE_ORDER', () => {
  it('lists the roles core, tests, wiring, docs, boilerplate', () => {
    expect([...SMART_DIFF_ROLE_ORDER]).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });
});
