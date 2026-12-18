import { describe, expect, it } from 'vitest';
import { CI_ACTION_PINS, CI_WORKFLOW_TEMPLATE_VERSION } from '../src/modules/ci/constants.js';
import { checkWorkflow } from '../src/modules/ci/domain/workflow-check.js';
import { generateWorkflow } from '../src/modules/ci/domain/workflow.js';

const BASE = generateWorkflow({
  agentSlug: 'a',
  postAs: 'github_review',
  triggers: ['opened', 'synchronize'],
  templateVersion: CI_WORKFLOW_TEMPLATE_VERSION,
  pins: CI_ACTION_PINS,
});

/**
 * Replaces one exact substring of the generated workflow.
 *
 * @param from The text to find.
 * @param to The replacement.
 * @returns The edited workflow.
 */
function edit(from: string, to: string): string {
  if (!BASE.includes(from)) throw new Error(`fixture text missing: ${from}`);
  return BASE.replace(from, to);
}

/**
 * Finds the 1-based line of a text in the generated workflow.
 *
 * @param needle The text to find.
 * @returns The line number.
 */
function lineOfBase(needle: string): number {
  return BASE.split('\n').findIndex((l) => l.includes(needle)) + 1;
}

describe('ci workflow check (AC-26)', () => {
  it('AC-26 reports nothing for the generated workflow', () => {
    /** A clean workflow has no violations. */
    expect(checkWorkflow(BASE, 'github_review')).toEqual([]);
  });

  it('AC-26a flags a pull_request_target trigger with its line', () => {
    const text = edit('  pull_request:\n    types: [opened, synchronize]', '  pull_request_target:\n    types: [opened, synchronize]');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target');
    /** One violation on the key line. */
    expect(found).toHaveLength(1);
    /** The violation points at the line of the trigger key. */
    expect(found[0]?.line).toBe(lineOfBase('  pull_request:'));
  });

  it('AC-26a flags pull_request_target in string and list forms', () => {
    const asString = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'on: pull_request_target');
    const asList = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'on: [push, pull_request_target]');
    /** Both forms are caught. */
    expect(checkWorkflow(asString, 'github_review').some((v) => v.rule === 'pull_request_target')).toBe(true);
    /** The list form of pull_request_target is flagged too. */
    expect(checkWorkflow(asList, 'github_review').some((v) => v.rule === 'pull_request_target')).toBe(true);
  });

  it('AC-26b flags permissions that are not exactly the expected pair', () => {
    const wide = edit('  pull-requests: write', '  pull-requests: write\n  issues: write');
    const wrong = checkWorkflow(BASE, 'none').filter((v) => v.rule === 'permissions');
    /** An extra key and a posting-mode mismatch are both violations, with the block line. */
    const extra = checkWorkflow(wide, 'github_review').filter((v) => v.rule === 'permissions');
    /** The extra permission key produces exactly one violation. */
    expect(extra).toHaveLength(1);
    /** The permissions violation points at the permissions block line. */
    expect(extra[0]?.line).toBe(lineOfBase('permissions:'));
    /** A posting-mode mismatch produces exactly one violation. */
    expect(wrong).toHaveLength(1);
  });

  it('AC-26b flags a missing permissions block with a null line', () => {
    const text = edit('permissions:\n  contents: read\n  pull-requests: write\n\n', '');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'permissions');
    /** No block is a violation without a line. */
    expect(found).toHaveLength(1);
    /** A missing permissions block carries no line number. */
    expect(found[0]?.line).toBeNull();
  });

  it('AC-26c flags an action not pinned to a full sha', () => {
    const text = edit(`actions/checkout@${CI_ACTION_PINS[0]?.sha}`, 'actions/checkout@v4');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'unpinned_action');
    /** One violation on the uses line. */
    expect(found).toHaveLength(1);
    /** The unpinned action is reported on its uses line. */
    expect(found[0]?.line).toBe(lineOfBase('actions/checkout@'));
  });

  it('AC-26d flags a foreign secret in dot and bracket forms and a bare secrets context', () => {
    const dot = edit('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}', 'GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          X: ${{ secrets.AWS_KEY }}');
    const bracket = edit('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}', "GITHUB_TOKEN: ${{ secrets['AWS_KEY'] }}");
    const bare = edit('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}', 'GITHUB_TOKEN: ${{ toJSON(secrets) }}');
    /** Every form is one violation. */
    for (const text of [dot, bracket, bare]) {
      /** Each foreign secret form yields exactly one violation. */
      expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'foreign_secret')).toHaveLength(1);
    }
    /** The foreign secret is reported on the line it appears on. */
    expect(checkWorkflow(dot, 'github_review').find((v) => v.rule === 'foreign_secret')?.line).toBe(lineOfBase('GITHUB_TOKEN: ${{') + 1);
  });

  it('AC-26e flags github.event and github.head_ref inside a run value', () => {
    const event = edit('            node .devdigest/runner/index.js', '            echo "${{ github.event.pull_request.title }}"');
    const spaced = edit('            node .devdigest/runner/index.js', "            echo ${{ github [ 'head_ref' ] }}");
    const headRef = edit('            node .devdigest/runner/index.js', '            echo ${{ github.head_ref }}');
    /** Dot, bracket and head_ref forms are each flagged once. */
    for (const text of [event, spaced, headRef]) {
      /** Each untrusted interpolation form yields exactly one violation. */
      expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toHaveLength(1);
    }
  });

  it("AC-26e flags a run value that is an alias of an anchored github.event expression", () => {
    const anchored = edit("          PR_NUMBER: ${{ github.event.pull_request.number }}", "          PR_NUMBER: ${{ github.event.pull_request.number }}\n          TITLE: &title \"${{ github.event.pull_request.title }}\"");
    const text = anchored.replace(/        run: \|\n(?:          .*\n)+/, "        run: *title\n");
    /** The fixture really contains the run alias being tested. */
    expect(text).toContain("run: *title");
    /** The alias is followed, so the hidden expression is reported once. */
    expect(checkWorkflow(text, "github_review").filter((v) => v.rule === "untrusted_interpolation")).toHaveLength(1);
  });

  it("AC-26e leaves a run alias of a clean string alone", () => {
    const anchored = edit("          PR_NUMBER: ${{ github.event.pull_request.number }}", "          PR_NUMBER: ${{ github.event.pull_request.number }}\n          CMD: &cmd node .devdigest/runner/index.js");
    const text = anchored.replace(/        run: \|\n(?:          .*\n)+/, "        run: *cmd\n");
    /** A harmless alias is not a violation. */
    expect(checkWorkflow(text, "github_review").filter((v) => v.rule === "untrusted_interpolation")).toEqual([]);
  });

  it("AC-26b flags job-level permissions that differ from the expected pair", () => {
    const text = edit("    if: github.event.pull_request.head.repo.full_name == github.repository\n", "    if: github.event.pull_request.head.repo.full_name == github.repository\n    permissions: write-all\n");
    const found = checkWorkflow(text, "github_review").filter((v) => v.rule === "permissions");
    /** The job block is reported on its own line, not hidden behind the top-level block. */
    expect(found).toHaveLength(1);
    /** The job-level violation is labelled as job-level. */
    expect(found[0]?.message).toMatch(/Job-level/);
    /** The job-level violation points at the job's permissions line. */
    expect(found[0]?.line).toBe(text.split("\n").findIndex((l) => l.includes("permissions: write-all")) + 1);
  });

  it("AC-26b flags a job-level permissions alias that points to a wider map", () => {
    const text = edit("    if: github.event.pull_request.head.repo.full_name == github.repository\n", "    if: github.event.pull_request.head.repo.full_name == github.repository\n    permissions: *wide\n").replace("          PR_NUMBER: ${{ github.event.pull_request.number }}", "          PR_NUMBER: ${{ github.event.pull_request.number }}");
    const anchored = text.replace("permissions:\n  contents: read\n  pull-requests: write\n", "permissions:\n  contents: read\n  pull-requests: write\nx-wide: &wide\n  contents: write\n");
    /** An alias to a different map is a violation as well. */
    expect(checkWorkflow(anchored, "github_review").filter((v) => v.rule === "permissions").length).toBeGreaterThanOrEqual(1);
  });

  it("AC-26b accepts a job-level permissions block equal to the expected pair", () => {
    const text = edit("    if: github.event.pull_request.head.repo.full_name == github.repository\n", "    if: github.event.pull_request.head.repo.full_name == github.repository\n    permissions:\n      contents: read\n      pull-requests: write\n");
    /** The exact pair adds no violation. */
    expect(checkWorkflow(text, "github_review").filter((v) => v.rule === "permissions")).toEqual([]);
  });

  it('AC-26a flags a pull_request_target trigger reached through an alias of the on value', () => {
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'x-t: &t\n  pull_request_target:\n    types: [opened]\non: *t');
    /** The fixture really keeps the trigger behind an alias. */
    expect(text).toContain('on: *t');
    /** The alias is followed, so the forbidden trigger is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target')).toHaveLength(1);
  });

  it('AC-26a flags a pull_request_target trigger merged into on with a merge key', () => {
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'x-t: &t\n  pull_request_target:\n    types: [opened]\non:\n  <<: *t\n  pull_request:\n    types: [opened]');
    /** The merged-in key is read like an own key, so the forbidden trigger is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target')).toHaveLength(1);
  });

  it('AC-26a flags a pull_request_target item of an on list that is an alias', () => {
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'x-e: &e pull_request_target\non: [pull_request, *e]');
    /** An aliased list item is followed, so the forbidden trigger is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target')).toHaveLength(1);
  });

  it('AC-26b flags job permissions that arrive through a merge key', () => {
    const text = edit('jobs:\n', 'x-p: &p\n  permissions:\n    contents: write\njobs:\n').replace('    runs-on: ubuntu-latest', '    <<: *p\n    runs-on: ubuntu-latest');
    /** The fixture really merges the wider permissions into the job. */
    expect(text).toContain('<<: *p');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'permissions');
    /** The merged permissions are read as the job's own and rejected. */
    expect(found).toHaveLength(1);
    /** The violation is labelled as job-level. */
    expect(found[0]?.message).toMatch(/Job-level/);
  });

  it('AC-26b flags top-level permissions that arrive through a merge key', () => {
    const text = edit('permissions:\n  contents: read\n  pull-requests: write\n', 'x-p: &p\n  contents: write\n  pull-requests: write\npermissions: *p\n');
    /** An aliased top-level block with a wider scope is rejected. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'permissions')).toHaveLength(1);
  });

  it('AC-26f accepts a fork guard that the job receives through a merge key', () => {
    const text = edit('jobs:\n', 'x-g: &g\n  if: github.event.pull_request.head.repo.full_name == github.repository\njobs:\n')
      .replace('    if: github.event.pull_request.head.repo.full_name == github.repository\n', '    <<: *g\n');
    /** The fixture really takes the guard from the merge key. */
    expect(text).toContain('<<: *g');
    /** The merged guard counts, so no fork guard violation is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'fork_guard')).toEqual([]);
  });

  it('AC-26e flags the whole github context and its untrusted properties inside a run value', () => {
    const whole = edit('            node .devdigest/runner/index.js', "            echo '${{ toJSON(github) }}'");
    const bare = edit('            node .devdigest/runner/index.js', '            echo ${{ github }}');
    const ref = edit('            node .devdigest/runner/index.js', '            echo ${{ github.event.pull_request.title }}');
    for (const text of [whole, bare, ref]) {
      /** Each form that can carry pull request text is flagged once. */
      expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toHaveLength(1);
    }
  });

  it('AC-26e allows author-independent github properties inside a run value', () => {
    const text = edit('            node .devdigest/runner/index.js', '            echo ${{ github.repository }} ${{ github.run_id }} ${{ github[\'sha\'] }}');
    /** Properties no pull request author controls are not reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toEqual([]);
  });

  it('AC-26a fails closed when a merge chain is too deep to read for the on value', () => {
    const chain = ['x-a0: &a0\n  pull_request_target: null'];
    for (let i = 1; i <= 9; i += 1) chain.push(`x-a${i}: &a${i}\n  <<: *a${i - 1}`);
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', `${chain.join('\n')}\non:\n  <<: *a9`);
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target');
    /** A chain deeper than the limit must not produce an empty result: the rule reports it cannot verify. */
    expect(found.length).toBeGreaterThanOrEqual(1);
    /** The violation says the workflow could not be verified. */
    expect(found[0]?.message).toMatch(/Could not verify/);
  });

  it('AC-26b fails closed when a merge chain is too deep to read for job permissions', () => {
    const chain = ['x-p0: &p0\n  permissions:\n    contents: write'];
    for (let i = 1; i <= 9; i += 1) chain.push(`x-p${i}: &p${i}\n  <<: *p${i - 1}`);
    const text = edit('jobs:\n', `${chain.join('\n')}\njobs:\n`).replace('    runs-on: ubuntu-latest', '    <<: *p9\n    runs-on: ubuntu-latest');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'permissions');
    /** The hidden job-level permissions are not silently trusted: a permissions violation is reported. */
    expect(found.length).toBeGreaterThanOrEqual(1);
    /** The violation says the workflow could not be verified. */
    expect(found.some((v) => /Could not verify/.test(v.message))).toBe(true);
  });

  it('AC-26e flags a run value whose expression holds }} inside a string literal', () => {
    const text = edit('            node .devdigest/runner/index.js', "            echo ${{ format('}}', github.head_ref) }}");
    /** The text after the quoted }} is still scanned, so the head_ref reference is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toHaveLength(1);
  });

  it('AC-26e flags a run value with an unterminated expression', () => {
    const text = edit('            node .devdigest/runner/index.js', '            echo ${{ github.sha');
    /** An expression that cannot be split unambiguously counts as untrusted. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toHaveLength(1);
  });

  it('AC-26e leaves a quoted string without }} in a run expression alone', () => {
    const text = edit('            node .devdigest/runner/index.js', "            echo ${{ format('{0}', github.sha) }}");
    /** A normal quoted literal does not make the expression ambiguous. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toEqual([]);
  });

  it('AC-26d finds a foreign secret that follows }} inside a string literal', () => {
    const text = edit('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}', "GITHUB_TOKEN: ${{ format('}}') && secrets.FOO }}");
    /** The secret after the quoted }} is still scanned, so it is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'foreign_secret').length).toBeGreaterThanOrEqual(1);
  });

  it('AC-26a reads an alias key that names pull_request_target', () => {
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', 'x-k: &k pull_request_target\non:\n  *k : {}');
    /** The alias key is followed to its scalar, so the forbidden trigger is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target')).toHaveLength(1);
  });

  it('AC-26e reads an alias key that names run', () => {
    const text = edit('jobs:\n', 'x-k:\n  &k run: ok\njobs:\n').replace('          PR_NUMBER: ${{ github.event.pull_request.number }}', '          PR_NUMBER: ${{ github.event.pull_request.number }}\n          *k : ${{ github.head_ref }}');
    /** The fixture really uses an alias key. */
    expect(text).toContain('*k : ${{ github.head_ref }}');
    /** The alias key is followed to run, so the head_ref interpolation is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toHaveLength(1);
  });

  it('AC-26c reads an alias key that names uses', () => {
    const text = edit('jobs:\n', `x-u:\n  &u uses: actions/checkout@${'a'.repeat(40)}\njobs:\n`).replace('          PR_NUMBER: ${{ github.event.pull_request.number }}', '          PR_NUMBER: ${{ github.event.pull_request.number }}\n          *u : evil/action@v1');
    /** The alias key is followed to uses, so the unpinned action is reported. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'unpinned_action')).toHaveLength(1);
  });

  it('AC-26 fails closed on a key that is a collection or an alias to one', () => {
    const complex = edit('jobs:\n', 'x-c:\n  ? [a, b]\n  : value\njobs:\n');
    const aliased = edit('jobs:\n', 'x-m: &m {a: 1}\nx-d:\n  *m : value\njobs:\n');
    for (const text of [complex, aliased]) {
      const rules = new Set(checkWorkflow(text, 'github_review').filter((v) => /Could not verify/.test(v.message)).map((v) => v.rule));
      /** An unreadable key reports a could-not-verify violation for every rule a key lookup could hide. */
      expect([...rules].sort()).toEqual(['fork_guard', 'permissions', 'pull_request_target', 'unpinned_action', 'untrusted_interpolation']);
    }
  });

  it('AC-26d flags secrets: inherit on a job', () => {
    const text = edit('    runs-on: ubuntu-latest', '    secrets: inherit\n    runs-on: ubuntu-latest');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'foreign_secret');
    /** Passing every secret with inherit is reported once. */
    expect(found).toHaveLength(1);
    /** The violation points at the secrets key line. */
    expect(found[0]?.line).toBe(text.split('\n').findIndex((l) => l.includes('secrets: inherit')) + 1);
  });

  it('AC-26d flags a secrets map on a job even when it names only allowed secrets', () => {
    const text = edit('    runs-on: ubuntu-latest', '    secrets:\n      GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n    runs-on: ubuntu-latest');
    /** Any secrets key of a job is reported, whatever it holds. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'foreign_secret')).toHaveLength(1);
  });

  it('AC-26d flags a secrets key that the job receives through a merge key', () => {
    const text = edit('jobs:\n', 'x-s: &s\n  secrets: inherit\njobs:\n').replace('    runs-on: ubuntu-latest', '    <<: *s\n    runs-on: ubuntu-latest');
    /** The merged-in secrets key is read like an own key. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'foreign_secret')).toHaveLength(1);
  });

  it('AC-26 stops a merge fan-out at the visit limit and reports it cannot verify', () => {
    const chain = ['x-a0: &a0\n  pull_request_target: null'];
    for (let i = 1; i <= 8; i += 1) chain.push(`x-a${i}: &a${i}\n  <<: [${Array(6).fill(`*a${i - 1}`).join(', ')}]`);
    const text = edit('on:\n  pull_request:\n    types: [opened, synchronize]', `${chain.join('\n')}\non:\n  <<: *a8`);
    const started = Date.now();
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'pull_request_target');
    /** The lookup returns promptly instead of walking about 1.7 million visits. */
    expect(Date.now() - started).toBeLessThan(2000);
    /** The cut-off is reported as a could-not-verify violation, not as an empty result. */
    expect(found.some((v) => /Could not verify/.test(v.message))).toBe(true);
  });

  it('AC-26e allows github.event in env values', () => {
    /** The generated PR_NUMBER env value is not a violation. */
    expect(BASE).toContain('PR_NUMBER: ${{ github.event.pull_request.number }}');
    /** The expected env interpolation is not reported as untrusted. */
    expect(checkWorkflow(BASE, 'github_review').filter((v) => v.rule === 'untrusted_interpolation')).toEqual([]);
  });

  it('AC-26f flags a missing fork guard on the job line', () => {
    const text = edit('    if: github.event.pull_request.head.repo.full_name == github.repository\n', '');
    const found = checkWorkflow(text, 'github_review').filter((v) => v.rule === 'fork_guard');
    /** One violation on the job id. */
    expect(found).toHaveLength(1);
    /** The fork guard violation is reported on the job id line. */
    expect(found[0]?.line).toBe(lineOfBase('devdigest-review:'));
  });

  it('AC-26f accepts the generated guard with other spacing and with the wrapper', () => {
    const forms = [
      '${{ github.event.pull_request.head.repo.full_name == github.repository }}',
      'github.event.pull_request.head.repo.full_name   ==   github.repository',
      '${{github.event.pull_request.head.repo.full_name==github.repository}}',
    ];
    for (const form of forms) {
      const text = edit('if: github.event.pull_request.head.repo.full_name == github.repository', `if: ${form}`);
      /** The generated guard, whatever its whitespace or wrapper, leaves no fork_guard violation. */
      expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'fork_guard'), form).toEqual([]);
    }
  });

  it('AC-26f rejects every job condition that is not the generated guard', () => {
    const forms = [
      '${{ github.repository == github.event.pull_request.head.repo.full_name }}',
      'github.event.pull_request.head.repo.id == github.event.pull_request.base.repo.id',
      "github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'bot'",
      "${{ !(github.event_name == 'x' && github.event.pull_request.head.repo.full_name == github.repository && true) }}",
      "contains('&& github.event.pull_request.head.repo.full_name == github.repository &&', '')",
      'GITHUB.EVENT.PULL_REQUEST.HEAD.REPO.FULL_NAME == GITHUB.REPOSITORY',
    ];
    for (const form of forms) {
      const text = edit('if: github.event.pull_request.head.repo.full_name == github.repository', `if: ${JSON.stringify(form)}`);
      /** Only the generated guard is accepted, so each variant is reported as a fork_guard violation. */
      expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'fork_guard'), form).toHaveLength(1);
    }
  });

  it('AC-26f rejects a guard that an or-branch defeats', () => {
    const text = edit(
      'if: github.event.pull_request.head.repo.full_name == github.repository',
      'if: github.event.pull_request.head.repo.full_name == github.repository || true',
    );
    /** An || can skip the guard. */
    expect(checkWorkflow(text, 'github_review').filter((v) => v.rule === 'fork_guard')).toHaveLength(1);
  });

  it('D14 unreadable YAML reports permissions and fork_guard with the parser message and still scans raw text', () => {
    const text = 'on: pull_request_target\nx: [\n  secrets: ${{ secrets.AWS }}\n';
    const found = checkWorkflow(text, 'github_review');
    const rules = found.map((v) => v.rule);
    /** The two structural rules fire, plus the raw-text rules. */
    expect(rules).toContain('permissions');
    /** Unreadable YAML still reports fork_guard. */
    expect(rules).toContain('fork_guard');
    /** Unreadable YAML still reports pull_request_target from the raw text. */
    expect(rules).toContain('pull_request_target');
    /** Unreadable YAML still reports a foreign secret from the raw text. */
    expect(rules).toContain('foreign_secret');
    /** The permissions violation explains that the YAML is not valid. */
    expect(found.find((v) => v.rule === 'permissions')?.message).toMatch(/not valid YAML/);
  });

  it('D14 flags an interpolation in a run block of unreadable YAML', () => {
    const text = 'jobs:\n  a:\n    steps:\n      - run: |\n          echo ${{ github.head_ref }}\n   bad: [\n';
    /** The raw scan finds it inside the block scalar. */
    expect(checkWorkflow(text, 'github_review').some((v) => v.rule === 'untrusted_interpolation')).toBe(true);
  });
});
