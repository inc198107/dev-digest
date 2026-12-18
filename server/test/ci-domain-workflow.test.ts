import { CiPostAs } from '@devdigest/shared';
import type { CiTriggerEvent } from '@devdigest/shared';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CI_ACTION_PINS, CI_WORKFLOW_TEMPLATE_VERSION } from '../src/modules/ci/constants.js';
import { checkWorkflow } from '../src/modules/ci/domain/workflow-check.js';
import { generateWorkflow } from '../src/modules/ci/domain/workflow.js';

/**
 * Generates a workflow with the default pins and template version.
 *
 * @param postAs Posting mode.
 * @param triggers Triggers.
 * @returns The workflow text.
 */
function gen(postAs: 'github_review' | 'pr_comment' | 'none' = 'github_review', triggers: CiTriggerEvent[] = ['opened', 'synchronize']): string {
  return generateWorkflow({ agentSlug: 'code-reviewer', postAs, triggers, templateVersion: CI_WORKFLOW_TEMPLATE_VERSION, pins: CI_ACTION_PINS });
}

/** Loosely typed view of the parsed workflow. */
type Parsed = {
  name: string;
  on: { pull_request: { types: string[] } };
  permissions: Record<string, string>;
  jobs: Record<string, any>;
};

describe('ci workflow generator (AC-53..AC-67)', () => {
  const text = gen();
  const wf = parse(text) as Parsed;
  const job = wf.jobs['devdigest-review'];

  it('AC-53 is named DevDigest Review and triggers only on pull_request with the selected types', () => {
    /** One trigger, in canonical order, reopened only when chosen. */
    expect(wf.name).toBe('DevDigest Review');
    /** The only trigger is pull_request. */
    expect(Object.keys(wf.on)).toEqual(['pull_request']);
    /** The selected trigger types are emitted. */
    expect(wf.on.pull_request.types).toEqual(['opened', 'synchronize']);
    /** Trigger types come out in canonical order whatever the input order. */
    expect((parse(gen('github_review', ['reopened', 'synchronize', 'opened'])) as Parsed).on.pull_request.types).toEqual([
      'opened',
      'synchronize',
      'reopened',
    ]);
  });

  it('AC-54 declares exactly contents: read and pull-requests: write', () => {
    /** The permission block has two keys. */
    expect(wf.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
  });

  it('AC-55 uses pull-requests: read when posting is none', () => {
    /** Read-only token for the exit-code-only mode. */
    expect((parse(gen('none')) as Parsed).permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
  });

  it('AC-56 has one job devdigest-review with runner, timeout and a PR-keyed concurrency group', () => {
    /** One job and its settings. */
    expect(Object.keys(wf.jobs)).toEqual(['devdigest-review']);
    /** The job runs on ubuntu-latest. */
    expect(job['runs-on']).toBe('ubuntu-latest');
    /** The job times out after 15 minutes. */
    expect(job['timeout-minutes']).toBe(15);
    /** A newer run cancels the one in progress. */
    expect(job.concurrency['cancel-in-progress']).toBe(true);
    /** The concurrency group is keyed by the PR number. */
    expect(job.concurrency.group).toContain('github.event.pull_request.number');
  });

  it('AC-57 runs only when the head repository is the base repository', () => {
    /** The job condition is the fork guard. */
    expect(job.if).toBe('github.event.pull_request.head.repo.full_name == github.repository');
  });

  it('AC-58 checks out the base sha without persisting credentials and never the head', () => {
    const checkout = job.steps[0];
    /** Base commit, no credentials, no head or merge ref anywhere. */
    expect(checkout.with.ref).toBe('${{ github.event.pull_request.base.sha }}');
    /** The checkout does not persist credentials. */
    expect(checkout.with['persist-credentials']).toBe(false);
    /** The workflow never references the head sha, PR refs or merge refs. */
    expect(text).not.toMatch(/head\.sha|refs\/pull|merge/);
  });

  it('AC-59 sets up Node.js 22', () => {
    /** The setup-node step pins version 22. */
    expect(job.steps[1].with['node-version']).toBe(22);
  });

  it('AC-60 skips the runner with a notice when no manifest exists', () => {
    const run: string = job.steps[2].run;
    /** The runner is guarded by an ls on the manifests and the notice text is present. */
    expect(run).toContain('ls .devdigest/agents/*.yaml');
    /** The notice tells the user DevDigest is not installed on the base branch yet. */
    expect(run).toContain('::notice::DevDigest is not installed on the base branch yet');
  });

  it('AC-61 runs the runner with the four env values', () => {
    const step = job.steps[2];
    /** Key, token, PR number and posting mode. */
    expect(step.run).toContain('node .devdigest/runner/index.js');
    /** The runner step receives exactly the four env values. */
    expect(step.env).toEqual({
      OPENROUTER_API_KEY: '${{ secrets.OPENROUTER_API_KEY }}',
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
      PR_NUMBER: '${{ github.event.pull_request.number }}',
      DEVDIGEST_POST_AS: 'github_review',
    });
    /** The pr_comment mode is passed through to the runner. */
    expect((parse(gen('pr_comment')) as Parsed).jobs['devdigest-review'].steps[2].env.DEVDIGEST_POST_AS).toBe('pr_comment');
    /** The none mode is passed through to the runner. */
    expect((parse(gen('none')) as Parsed).jobs['devdigest-review'].steps[2].env.DEVDIGEST_POST_AS).toBe('none');
  });

  it('AC-62 pins every uses to a 40-character sha followed by a release comment', () => {
    const uses = text.split('\n').filter((l) => l.includes('uses:'));
    /** Three actions, each with a full sha and a tag comment. */
    expect(uses).toHaveLength(3);
    /** Every uses line is pinned to a full sha with a release tag comment. */
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  it('AC-63 has no expression inside any run value', () => {
    const runs = job.steps.map((s: { run?: string }) => s.run).filter(Boolean) as string[];
    /** run text never carries an expression. */
    expect(runs.length).toBeGreaterThan(0);
    /** No run value contains an expression. */
    for (const run of runs) expect(run).not.toContain('${{');
  });

  it('AC-64 uploads the result file for 30 days even after failure and without failing when absent', () => {
    const upload = job.steps[3];
    /** Artifact name, path, retention, always-run condition and ignore-if-missing. */
    expect(upload.if).toBe('${{ !cancelled() }}');
    /** The upload step keeps the result artifact for 30 days and ignores a missing file. */
    expect(upload.with).toEqual({
      name: 'devdigest-result',
      path: 'devdigest-result.json',
      'retention-days': 30,
      'if-no-files-found': 'ignore',
    });
  });

  it('AC-65 references no secret other than the two allowed', () => {
    const names = [...text.matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]);
    /** Only the key and the job token. */
    expect([...new Set(names)].sort()).toEqual(['GITHUB_TOKEN', 'OPENROUTER_API_KEY']);
  });

  it('AC-66 starts with a comment naming DevDigest, the template version and the agent slug only', () => {
    const first = text.split('\n')[0] ?? '';
    /** The header carries the slug; no display name or prompt text. */
    expect(first.startsWith('#')).toBe(true);
    /** The header names DevDigest. */
    expect(first).toContain('DevDigest');
    /** The header names the template version. */
    expect(first).toContain(`template v${CI_WORKFLOW_TEMPLATE_VERSION}`);
    /** The header names the agent slug. */
    expect(first).toContain('agent code-reviewer');
    /** The display name of the agent never appears in the workflow. */
    expect(text).not.toContain('Code Reviewer');
  });

  it('AC-67 every post_as and reopened combination passes the workflow check', () => {
    for (const postAs of CiPostAs.options) {
      for (const triggers of [['opened', 'synchronize'], ['opened', 'synchronize', 'reopened']] as CiTriggerEvent[][]) {
        /** Six combinations, zero violations each. */
        expect(checkWorkflow(gen(postAs, triggers), postAs)).toEqual([]);
      }
    }
  });
});
