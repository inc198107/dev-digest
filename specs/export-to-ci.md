# Spec: Export to CI
Spec ID: SPEC-07
Status: implemented
Supersedes: `specs/devdigest-mcp.md`, one rule only: "for `status = done` the `review` field is not null"
(`specs/devdigest-mcp.md:74`, `:279`) now applies to runs with `source = local`. A CI run returns
`review: null` (AC-146). The rest of that spec is unchanged.

## Problem and user
An agent author tunes a reviewer agent in the studio (model, system prompt, skills, gate policy) and
wants the same agent to review every pull request of a repository automatically, without the studio
running. Today nothing connects the two. The runner exists as a package (`agent-runner/`), but:
- nothing turns an agent into the files the runner reads;
- nothing generates a workflow;
- nothing brings a CI result back to the studio.

The comments in the runner point to a server module that does not exist
(`agent-runner/src/manifest.ts:10`, `agent-runner/src/index.ts:5-6`). The CI tables exist but are
never written (`server/src/db/schema/ci.ts:4-26`), and `agent_runs.source = 'ci'` is never set
(`server/src/db/schema/runs.ts:24`). The studio is local-first, so GitHub cannot push results to it:
the studio has to pull them and must not trust them blindly. With the `pull_request` trigger, a
same-repository PR runs its own copy of the workflow and could post a forged result.

## Goals / Non-goals
- Goal: an Export Wizard (Target → Preview → Configure → Install) opened by "Add to CI" on the
  agent's CI tab. It serializes the agent into `.devdigest/` files plus a hardened GitHub Actions
  workflow and opens a PR from branch `devdigest/ci` (or downloads a zip). Groups A–E.
- Goal: a generated workflow that follows the lab's security rules:
  - least-privilege token;
  - the secret only from Actions secrets;
  - no secrets for fork PRs;
  - no `pull_request_target`;
  - untrusted text never reaches a shell;
  - actions pinned by commit SHA.

  The runner, manifest and skills come from the PR's base commit. Group F.
- Goal: a runner result file (version 2) that carries provenance: repository id, PR, head SHA, run
  id and attempt, verdict, agent version, model, skill versions and runner version. Group G.
- Goal: a pull-based, verified ingest. A CI result counts only when GitHub's run metadata, the result
  file and the exported files agree. Verified runs are written to `agent_runs` (`source = 'ci'`),
  `run_traces` and `ci_runs`. Group H.
- Goal: a CI Runs page (repository, PR, commit, agent, verdict, findings, cost, duration, status,
  job link). Group I.
- Goal: an agent CI tab (installations, workflow version, up-to-date state, history, "Fail CI on").
  Group J.
- Goal: rules that let this feature be built in parallel with SPEC-06 in its own worktree: ownership,
  frozen shared contracts, merge order and verification (see "Modules and external contract").
- Non-goal: CircleCI, Jenkins and Generic CLI targets (lab plan D8). The contract enum `CiTarget`
  keeps its values; the API accepts only `gha`.
- Non-goal: configuring rulesets, branch protection, required checks or Actions secrets on GitHub.
  The user does that; the wizard explains how (AC-36, AC-50).
- Non-goal: individual CI findings in the studio. Findings stay in the GitHub review. No `reviews` or
  `findings` rows are written, and the PR page, Smart Diff and MCP `get_findings` are unchanged.
- Non-goal: more than one agent per repository, or one workflow file per agent.
- Non-goal: building the runner bundle from the studio. The user runs `cd agent-runner && pnpm build`.
- Non-goal: push-based ingest (webhooks, a GitHub App, an endpoint reachable from GitHub), and
  background polling.
- Non-goal: removing an installation or the workflow from the studio (AC-134 explains how to stop CI).
- Non-goal: a published `devdigest/review-action@v1` action. The mockup's `uses:` line stays a
  placeholder; the workflow runs the bundled runner.
- Non-goal: repo-intel context, PR intent, project-context documents and memory in CI reviews. The
  runner has none of them, so a CI review can differ from a studio review of the same PR.
- Non-goal: exporting `output_schema` and `repo_intel` agent settings (the runner does not use them).
- Non-goal: editing the manifest or skill files in the wizard, and choosing a base branch other than
  the repository's default branch.
- Non-goal: the agent Stats tab (artboard `agent-stats`), an MCP tool for CI runs, and an e2e flow:
  the flow needs a real GitHub repository and is verified manually on the demo repository.
- Non-goal: changing the grounding gate, the score formula, `INJECTION_GUARD`, the agent version-bump
  rules or applied migrations.

## User stories
- As an agent author, I want to export my tuned agent to a repository's GitHub Actions through a PR I
  can review, so that it reviews every PR without the studio running and never writes to `main`.
- As a repository owner, I want the exported workflow to have least privileges, secrets only from
  Actions secrets, and no way for a PR to swap the runner, so that adding the agent does not open a
  security hole.
- As an agent author, I want CI results in the studio with the repository, PR, commit and job link,
  and with forged or altered results marked "Unverified", so that I can trust what I see.
- As an agent author, I want the agent's CI tab to show where the agent is installed, whether the
  installed config is out of date, and its CI history, so that I know when to send "Update CI config".

## Acceptance criteria (EARS)
**A. Entry points (agent CI tab)**
- AC-1 (Ubiquitous): The agent editor shall show a "CI" tab after the "Evals" tab, selected by the
  URL `/agents/:id?tab=ci`.
- AC-2 (State-driven): WHILE the agent has no CI installation, the CI tab shall show the empty state
  "Not in CI yet" with the body "Deploy this agent to run automatically on every pull request in a
  repo's CI pipeline." and an "Add to CI" action.
- AC-3 (Event-driven): WHEN the user activates "Add to CI" (empty state or header) or "Add
  repository", the CI tab shall open the Export Wizard on its Target step with an empty repository
  field.
- AC-4 (Unwanted behaviour): IF the agent is disabled, THEN the CI tab shall render "Add to CI",
  "Add repository", "Update CI config" and every row's "Update" disabled, with the visible reason
  "Enable the agent to export it to CI".
- AC-5 (Unwanted behaviour): IF the agent's provider is not `openrouter`, THEN the CI tab shall render
  the actions of AC-4 disabled, with the visible reason "The CI runner supports OpenRouter agents
  only".

**B. Export Wizard: Target**
- AC-6 (Ubiquitous): The Export Wizard shall be a modal titled "Export to CI", with the subtitle
  "Run <agent name> automatically on pull requests" and the steps Target, Preview, Configure,
  Install.
- AC-7 (Ubiquitous): The Target step shall show one CI target, "GitHub Actions" ("Runs on
  pull_request events"), already selected, and shall not show CircleCI, Jenkins or Generic CLI.
- AC-8 (Ubiquitous): The Target step shall show a "Target repository" field for `owner/name`.
- AC-9 (Unwanted behaviour): IF the field value is not `owner/name` with each part made only of
  letters, digits, `-`, `_` and `.`, THEN the Target step shall show an inline format error and send
  no request.
- AC-10 (Event-driven): WHEN the user confirms a well-formed repository (Enter or leaving the field),
  the Target step shall show the default branch and the visibility (public or private) that the
  repository check returns.
- AC-11 (Unwanted behaviour): IF no GitHub token is configured, THEN the Target step shall show "Add a
  GitHub token in Settings → API Keys" with a link to `/settings/api-keys`.
- AC-12 (Unwanted behaviour): IF GitHub reports the repository as missing or not accessible with the
  user's token, THEN the Target step shall show "Repository not found or not accessible with your
  GitHub token".
- AC-13 (Unwanted behaviour): IF the user's token cannot push to the repository, THEN the Target step
  shall show "Your GitHub token cannot push to <repo>".
- AC-14 (Unwanted behaviour): IF another agent of the workspace is installed in the repository, THEN
  the Target step shall show "<repo> already runs <agent name>" with a link to that agent's CI tab.
- AC-15 (State-driven): WHILE this agent is already installed in the repository, the wizard shall be
  in update mode and its Install action shall read "Update CI config".
- AC-16 (State-driven): WHILE the repository check is running, has failed, or reports a condition of
  AC-11 to AC-14, the Target step shall keep Continue disabled.

**C. Export Wizard: Preview**
- AC-17 (Ubiquitous): The Preview step shall list under "FILES TO CREATE", in this order:
  1. `.devdigest/agents/<agent-slug>.yaml`;
  2. one `.devdigest/skills/<skill-slug>.md` per skill linked to the agent, in link order;
  3. `.devdigest/memory.jsonl`;
  4. the runner files: every file of the built runner directory, at its relative path under
     `.devdigest/runner/`, sorted by path. Today's build (`cd agent-runner && pnpm build`, ncc)
     produces `index.js`, one lazily loaded chunk (`<n>.index.js`, its name can change between
     builds) and `package.json` (`{"type":"module"}`, without which Node does not load the ESM
     bundle in a repository that is not an ES module package);
  5. `.github/workflows/devdigest-review.yml`.
- AC-18 (Ubiquitous): A slug shall be built from the name as follows:
  - the name is lowercased;
  - every run of characters other than `a-z` and `0-9` becomes one `-`;
  - leading and trailing `-` are removed;
  - an empty result becomes `agent` or `skill`;
  - when two skills get the same slug, the second and later ones get `-2`, `-3`, … in link order.
- AC-19 (Ubiquitous): The Preview step shall select the workflow file when it opens.
- AC-20 (Ubiquitous): The manifest file shall be YAML that round-trips. Read by the runner's manifest
  loader and validated with `AgentManifest`, it shall yield exactly the agent's current name,
  provider, model, system prompt, strategy, `ci_fail_on`, version, skill slugs in link order and
  skill versions. Every text value shall be kept byte for byte, including newlines, quotes, `#`, `:`
  and leading spaces.
- AC-21 (Ubiquitous): Each skill file shall contain exactly the skill block the studio sends to the
  model for that skill: `### Skill: <name>`, the description as a quote line, then the body
  (`server/src/modules/skills/domain.ts:220-223`, `server/src/modules/reviews/run-executor.ts:293`).
  CI and studio reviews then receive the same skill text (`agent-runner/src/run.ts:15-18`).
- AC-22 (Ubiquitous): `.devdigest/memory.jsonl` shall be an empty file (0 bytes).
- AC-23 (Ubiquitous): Each runner file entry shall show its size and SHA-256, read from the
  configured runner build directory (default: the sibling `agent-runner/dist/`), and no file content.
- AC-24 (Unwanted behaviour): IF the configured runner build directory is missing, or does not contain
  both `index.js` and `package.json`, THEN the Preview step shall show "Runner not built — run
  `cd agent-runner && pnpm build`".
- AC-154 (Ubiquitous): The runner digest shall be the SHA-256 of a text made of one line per runner
  file, sorted by relative path, each line being the file's SHA-256 in lowercase hex, two spaces and
  the relative path, ending with a newline (the `sha256sum` output format).
- AC-25 (Ubiquitous): The Preview step shall let the user edit only the workflow file. Every other
  file shall carry a "read-only" label and reject edits.
- AC-26 (Ubiquitous): The workflow check shall report one violation, with its line number when there
  is one, for each of these conditions in the workflow text:
  - (a) a `pull_request_target` trigger;
  - (b) top-level `permissions` other than exactly `contents: read` and `pull-requests: write` (or
    `contents: read` and `pull-requests: read` when the posting mode is "None");
  - (c) a `uses:` reference not pinned to a 40-character commit SHA;
  - (d) a secret other than `OPENROUTER_API_KEY` or `GITHUB_TOKEN`;
  - (e) a `${{ github.event.* }}` or `${{ github.head_ref }}` expression inside a `run:` value;
  - (f) a missing fork guard (the job condition that the PR head repository is the base repository).
- AC-27 (Event-driven): WHEN the user edits the workflow, the Preview step shall run the workflow
  check and list every violation under the editor.
- AC-28 (State-driven): WHILE the workflow has at least one violation, the Install step shall keep
  Install disabled with the reason "Fix the workflow problems in Preview".
- AC-163 (Unwanted behaviour): IF the edited workflow is longer than 20,000 characters, THEN the
  Preview step shall show "The workflow is longer than 20,000 characters" under the editor.
- AC-164 (State-driven): WHILE the edited workflow is longer than 20,000 characters, the Install step
  shall keep Install disabled with the reason "Fix the workflow problems in Preview".
- AC-29 (Event-driven): WHEN the user activates "Reset to generated", the Preview step shall restore
  the generated workflow and clear its violations.
- AC-30 (State-driven): WHILE the workflow differs from the generated one, the Preview step shall offer
  "Show changes". It shows a line diff (added and removed lines) between the generated and the edited
  workflow.
- AC-31 (Optional feature): WHERE the target repository is public, the Preview step shall show the
  notice "<repo> is public: the system prompt and skills in these files will be readable by anyone."

**D. Export Wizard: Configure**
- AC-32 (Ubiquitous): The Configure step shall show these trigger chips:
  - `pull_request:opened` and `pull_request:synchronize`, always selected and not toggleable;
  - `pull_request:reopened`, toggleable and off when the wizard opens.
- AC-33 (Ubiquitous): The Configure step shall show "Post results as" with "GitHub review" (selected
  when the wizard opens, badge "recommended"), "PR comment" and "None (exit code only)".
- AC-34 (Ubiquitous): The Configure step shall show "Secrets expected" with two entries:
  - `OPENROUTER_API_KEY`: "set", "not set" or "unknown", read from the repository's Actions secret
    names;
  - `GITHUB_TOKEN`: "Auto-provided by Actions", with the state "ready".
- AC-35 (Unwanted behaviour): IF the user's token cannot list the repository's Actions secret names,
  THEN `OPENROUTER_API_KEY` shall show "unknown" with "DevDigest cannot read this repository's secret
  names; check them on GitHub."
- AC-36 (Ubiquitous): The Configure step shall show a merge-blocking note. It contains:
  - the agent's current "Fail CI on" value;
  - the check name `devdigest-review` with a Copy action;
  - the text that only a GitHub ruleset blocks merges and stops a PR from bypassing the check: a
    required status check `devdigest-review` plus code-owner review on `.devdigest/**` and
    `.github/workflows/**`;
  - the text that DevDigest does not configure rulesets.
- AC-37 (Event-driven): WHEN the user changes a trigger or the posting mode, the wizard shall
  regenerate the workflow for the new options.
- AC-38 (Unwanted behaviour): IF the workflow has user edits when the user changes a trigger or the
  posting mode, THEN the wizard shall ask "Regenerate the workflow and lose your edits?" before it
  applies the change. Confirming applies the change and regenerates the workflow (AC-37). Cancelling
  is AC-153.
- AC-153 (Event-driven): WHEN the user cancels the confirmation of AC-38, the wizard shall keep the
  edited workflow and the previous value of the trigger or posting mode.

**E. Export Wizard: Install**
- AC-39 (Ubiquitous): The Install step shall offer "Open a PR with these files" (selected, badge
  "recommended") and "Copy files as a zip".
- AC-40 (Ubiquitous): The "Open a PR" option shall read "DevDigest opens a PR in <repo> titled “Add
  DevDigest CI review” with the <N> generated files", where N is the number of files listed in
  Preview.
- AC-41 (Unwanted behaviour): IF the runner is not built (AC-24), THEN the Install step shall keep
  Install disabled with the message of AC-24.
- AC-42 (Event-driven): WHEN the user activates Install with "Open a PR", the API shall write all
  Preview files, with the workflow as edited, as one commit on branch `devdigest/ci`. It creates the
  branch from the head of the repository's default branch when the branch does not exist.
- AC-43 (Ubiquitous): Install shall never write to any branch other than `devdigest/ci`.
- AC-44 (Event-driven): WHEN no open PR has `devdigest/ci` as its head, Install shall open a PR from
  `devdigest/ci` into the default branch titled "Add DevDigest CI review".
- AC-45 (State-driven): WHILE an open PR has `devdigest/ci` as its head, Install shall add the commit
  to that branch and reuse that PR instead of opening another.
- AC-46 (Unwanted behaviour): IF `devdigest/ci` exists without an open PR, THEN Install shall add its
  commit on top of the existing branch and open a new PR as in AC-44. This covers a retry after a
  failed PR creation and a branch left over from a merged or closed install PR.
- AC-47 (Event-driven): WHEN the commit and the PR succeed, the API shall store or update the
  installation (a new installation gets status `pending`) with the PR number and URL. It shall also
  append an exported version holding:
  - agent version and workflow template version;
  - posting mode and triggers;
  - the runner digest (AC-154);
  - the git blob SHA of every exported file, every runner file included;
  - the git blob SHA of the generated (unedited) workflow.
- AC-155 (Event-driven): WHEN an update export's manifest path differs from the manifest path of the
  installation's latest exported version (the agent was renamed), the install commit shall delete
  the earlier manifest file from `devdigest/ci`. The runner fails when `.devdigest/agents/` holds more
  than one manifest (`agent-runner/src/manifest.ts:36-44`).
- AC-48 (Unwanted behaviour): IF a GitHub write fails, THEN the API shall store nothing in the
  database, and the Install step shall show the error inline with a Retry action.
- AC-49 (State-driven): WHILE Install runs, the Install action shall read "Installing…" and be
  disabled.
- AC-50 (Event-driven): WHEN Install succeeds, the Install step shall show a success view with a link
  to the PR and this checklist:
  1. review the PR's permissions, triggers and secrets;
  2. add `OPENROUTER_API_KEY` in the repository's Actions secrets, with a link to
     `https://github.com/<repo>/settings/secrets/actions`;
  3. merge the PR;
  4. optionally add a ruleset that requires the check `devdigest-review` and code-owner review on
     `.devdigest/**` and `.github/workflows/**`.
- AC-51 (Event-driven): WHEN the user activates Install with "Copy files as a zip", the browser shall
  download `devdigest-ci-<agent-slug>.zip`. It holds exactly the Preview files at their paths, with
  the workflow as edited.
- AC-52 (Ubiquitous): The zip download shall write nothing to GitHub and nothing to the database: it
  records no installation and no exported version, so runs of files added by hand are not ingested.

**F. Generated workflow**
- AC-53 (Ubiquitous): The generated workflow shall be named "DevDigest Review" and trigger only on
  `pull_request` with the selected types (`opened`, `synchronize`, and `reopened` when chosen).
- AC-54 (Ubiquitous): The generated workflow shall declare top-level `permissions` of exactly
  `contents: read` and `pull-requests: write`.
- AC-55 (Optional feature): WHERE the posting mode is "None (exit code only)", the generated workflow
  shall declare `pull-requests: read` instead of `pull-requests: write`.
- AC-56 (Ubiquitous): The generated workflow shall have one job `devdigest-review` with these
  settings:
  - `runs-on: ubuntu-latest`;
  - `timeout-minutes: 15`;
  - a concurrency group keyed by the PR number, with `cancel-in-progress: true`.
- AC-57 (Ubiquitous): The job shall run only when the PR head repository is the base repository, so
  the job is skipped for fork PRs.
- AC-58 (Ubiquitous): The job shall check out the PR's base commit
  (`github.event.pull_request.base.sha`) without persisting credentials. It shall never check out
  the PR head or merge commit.
- AC-59 (Ubiquitous): The job shall set up Node.js 22.
- AC-60 (Unwanted behaviour): IF the checked-out base commit has no `.devdigest/agents/*.yaml`, THEN
  the job shall finish successfully without running the runner and log the notice "DevDigest is not
  installed on the base branch yet".
- AC-61 (Ubiquitous): The job shall run `node .devdigest/runner/index.js` with these `env:` values:
  - `OPENROUTER_API_KEY` from `secrets.OPENROUTER_API_KEY`;
  - `GITHUB_TOKEN` from the job token;
  - `PR_NUMBER` from the event;
  - `DEVDIGEST_POST_AS` set to the chosen posting mode.
- AC-62 (Ubiquitous): Every `uses:` in the generated workflow shall be pinned to a full 40-character
  commit SHA, followed by a comment naming the release.
- AC-63 (Ubiquitous): No `run:` value in the generated workflow shall contain a `${{ … }}` expression.
- AC-64 (Ubiquitous): The job shall upload `devdigest-result.json` as artifact `devdigest-result`,
  kept for 30 days. The upload shall also run when the review step failed, and shall not fail when
  the file is absent.
- AC-65 (Ubiquitous): The generated workflow shall reference no secret other than
  `OPENROUTER_API_KEY` and `GITHUB_TOKEN`.
- AC-66 (Ubiquitous): The generated workflow shall start with a comment naming DevDigest, the workflow
  template version and the agent slug. It shall contain no agent display name, system prompt or skill
  text.
- AC-67 (Ubiquitous): The generated, unedited workflow shall produce zero violations in the workflow
  check of AC-26.

**G. Runner (`agent-runner`)**
- AC-68 (Ubiquitous): The runner shall write `devdigest-result.json` that validates against
  `CiResultArtifact` version 2 (Appendix, item 1).
- AC-69 (Ubiquitous): The runner shall take the repository id from `GITHUB_REPOSITORY_ID`, the run id
  from `GITHUB_RUN_ID`, the run attempt from `GITHUB_RUN_ATTEMPT` and the head SHA from the event's
  `pull_request.head.sha`.
- AC-70 (Unwanted behaviour): IF a value of AC-69 is missing or malformed, THEN the runner shall fail
  hard: exit code 1, no result file, nothing posted.
- AC-71 (Ubiquitous): The verdict in the result file shall be the deterministic event computed from
  the grounded findings and `ci_fail_on`:
  - no findings: `APPROVE`;
  - gate tripped: `REQUEST_CHANGES`;
  - otherwise: `COMMENT`.

  This holds also when the posted review is downgraded from APPROVE to COMMENT
  (`reviewer-core/src/output/to-review.ts:154-161`, `agent-runner/src/github.ts:65-70`).
- AC-72 (Ubiquitous): The runner shall copy the manifest's `version` and `skill_versions` into the
  result file, as `null` when the manifest lacks them.
- AC-73 (Ubiquitous): The values of `OPENROUTER_API_KEY` and `GITHUB_TOKEN` shall not appear in the
  result file, the posted review or comment, or the runner's stdout and stderr.
- AC-74 (Ubiquitous): The runner shall exit with code 1 when the gate triggers or on a hard failure,
  and with 0 otherwise (unchanged, `agent-runner/README.md:105-112`).

**H. Ingest (pull-based, verified)**
- AC-75 (Event-driven): WHEN the CI Runs page opens, the client shall request one refresh of all
  installations of the workspace.
- AC-76 (Event-driven): WHEN the agent CI tab opens, the client shall request one refresh of that
  agent's installations.
- AC-77 (Event-driven): WHEN the user activates Refresh on either page, the client shall request a
  refresh of the same scope.
- AC-78 (Ubiquitous): The client shall not refresh CI data in the background (no polling).
- AC-79 (Event-driven): WHEN a refresh checks an installation, the API shall set its status by this
  rule:
  - `active` if `.github/workflows/devdigest-review.yml` exists on the default branch;
  - otherwise `pending` if the installation's PR is open;
  - otherwise `removed` if the installation was `active` before;
  - otherwise `closed`.
- AC-80 (Event-driven): WHEN a refresh checks an installation, the API shall update the repository's
  full name from GitHub by repository id, so a renamed repository keeps its installation and runs.
- AC-81 (Event-driven): WHEN a refresh checks an installation, the API shall record whether
  `OPENROUTER_API_KEY` is set, not set or unknown in that repository's Actions secrets.
- AC-82 (Ubiquitous): A refresh shall consider, per installation, the 30 newest runs of
  `.github/workflows/devdigest-review.yml` with event `pull_request` created at or after the
  installation time. It shall skip runs whose latest attempt is already stored in a final state.
- AC-83 (State-driven): WHILE a considered run is queued or in progress, the API shall list it as
  Running.
- AC-84 (Unwanted behaviour): IF a completed run has conclusion `skipped`, or conclusion `success` and
  no result file, THEN the API shall not list it and shall remove an earlier Running entry for it.
- AC-85 (Unwanted behaviour): IF a completed run has any other conclusion and no result file, THEN the
  API shall list it as Failed, write no `agent_runs` row, and record the reason:
  - "Cancelled — a newer run replaced it" when the conclusion is `cancelled`;
  - otherwise "No result file — see the job log".
- AC-86 (Unwanted behaviour): IF the run's result file has expired, THEN the API shall list the run as
  Failed with the reason "Result file expired (kept 30 days)".
- AC-87 (Unwanted behaviour): IF the result file fails to load, THEN the API shall list the run as
  Unverified with the reason "Invalid result file" and write no `agent_runs` row. It fails to load
  when it:
  - is larger than 256 KiB zipped or unpacked;
  - is not a readable zip;
  - is not JSON;
  - does not validate against `CiResultArtifact` version 2.
- AC-88 (Unwanted behaviour): IF any of these metadata checks fails, THEN the API shall list the run
  as Unverified with a reason naming the first failed check, and write no `agent_runs` row:
  - the result file and GitHub's run metadata agree on the repository id (which also equals the
    installation's), the PR number (a PR GitHub associates with the run in that repository), the
    head SHA, the run id and the run attempt;
  - the run's workflow path is `.github/workflows/devdigest-review.yml`;
  - the run's event is `pull_request`;
  - the run's head repository is the base repository.
- AC-89 (Unwanted behaviour): IF no exported version of the installation has its workflow file, every
  runner file, manifest and skill files all byte-identical (git blob SHA) to the files at the same
  paths at the run's head SHA, THEN the API shall list the run as Unverified and write no `agent_runs` row.
  The reason names the first path of the latest exported version that is missing or differs.
- AC-90 (Event-driven): WHEN a run passes AC-87 to AC-89, the API shall write one `agent_runs` row,
  one `run_traces` row and one `ci_runs` row with verification `verified`, in one transaction (all
  or none).
- AC-91 (Ubiquitous): The `agent_runs` row of a verified CI run shall have:
  - source `ci`, status `done`;
  - no PR link, no batch, `multi_agent_run_id` null;
  - the installation's agent and the run's start time;
  - provider, model, duration, tokens, cost, findings count, blockers, score and grounding summary
    from the result file.
- AC-92 (Ubiquitous): The `run_traces` row of a verified CI run shall hold `config` and the run stats,
  and no prompt text, diff or model output. `config` contains:
  - source `ci`, agent name, agent version, provider, model and PR number;
  - `commit_sha`: the head SHA;
  - `dependencies`: runner version, the matched exported version's runner digest (AC-154), and the
    skill slugs with their versions;
  - `ci`: repository, PR number, run id, run attempt, run URL and workflow template version.
- AC-93 (Ubiquitous): The API shall keep one CI entry per GitHub run id, showing the latest attempt.
  When a newer attempt reaches a final state, the API shall replace the earlier attempt's entry and
  delete its `agent_runs` row in the same transaction.
- AC-94 (Ubiquitous): The API shall process each run in its own transaction, so a failure on one run
  leaves the runs already stored intact.
- AC-95 (Unwanted behaviour): IF GitHub fails for one installation (not found, forbidden or
  unavailable), THEN the refresh result shall carry an error for that repository with its code and
  message, and the API shall still process the other installations.
- AC-96 (Unwanted behaviour): IF GitHub reports the rate limit as exhausted, THEN the API shall stop
  the refresh, keep what it already stored, and return the error code `rate_limited` with the reset
  time.
- AC-97 (State-driven): WHILE a refresh runs for a workspace, the API shall start another refresh of
  that workspace only after the running one finishes.
- AC-98 (Ubiquitous): The API shall store at most one CI run per workspace and GitHub run id.
- AC-99 (Event-driven): WHEN a refresh finishes, the response shall carry the refresh time and the
  counts of ingested, unverified, failed and running runs. The client shall show "Last refreshed
  <relative time>".

**I. CI Runs page (`/ci-runs`)**
- AC-100 (Ubiquitous): The sidebar shall show "CI Runs" in a GLOBAL section, linking to `/ci-runs`.
- AC-101 (Ubiquitous): The CI Runs header shall show "CI Runs", the subtitle "Agent reviews executed
  inside CI · not local runs", "Last refreshed …" and a Refresh button. It shall show no
  "auto-refresh on" indicator.
- AC-102 (State-driven): WHILE a refresh runs, the Refresh button shall be disabled and read
  "Refreshing…".
- AC-103 (Ubiquitous): The CI Runs table shall have the columns Time, Repository, Pull request,
  Commit, Agent, Verdict, Findings, Cost, Duration, Status and Job, in this order.
- AC-104 (Ubiquitous): The table shall sort by run start time, newest first, ties by GitHub run id
  descending. It shall show 50 rows, with a "Load more" action that appends the next 50.
- AC-105 (Ubiquitous): Time shall read `YYYY-MM-DD HH:mm` in the browser's time zone.
- AC-106 (Ubiquitous): Repository shall read `owner/name` and link to the repository on GitHub.
- AC-107 (Ubiquitous): Pull request shall read `#<number> <title>` as plain text on one line, cut with
  an ellipsis, with the full title as tooltip and accessible name, linking to the PR on GitHub.
- AC-108 (Ubiquitous): Commit shall show the first 7 characters of the head SHA, linking to that
  commit on GitHub, or "—" when unknown.
- AC-109 (Ubiquitous): Agent shall show the agent name and "v<agent version>". For a deleted agent it
  shall show the name from the result file followed by "(deleted)".
- AC-110 (Ubiquitous): Verdict shall show text and icon: "Approved", "Commented" or "Changes
  requested", or "—" when the run has no result.
- AC-111 (Ubiquitous): Findings shall show, for each non-zero severity in the order CRITICAL, WARNING,
  SUGGESTION, the severity icon and the count, with the accessible label "<n> critical, <n> warning,
  <n> suggestion". It shall show "—" when all counts are zero or unknown.
- AC-112 (Ubiquitous): Cost shall use the studio's cost format (`formatUsd`,
  `client/src/vendor/ui/primitives/CostBadge.tsx:14-22`), "—" when unknown.
- AC-113 (Ubiquitous): Duration shall show the review duration in seconds with one decimal and the
  suffix "s", or "—" when unknown.
- AC-114 (Ubiquitous): Status shall show text and icon: "Running", "Completed", "Failed" or
  "Unverified". Failed and Unverified shall also show their reason as secondary text.
- AC-115 (Ubiquitous): Job shall be a "Job" link to the GitHub Actions run page, opening in a new tab
  with `rel="noopener noreferrer"`.
- AC-116 (Ubiquitous): The page shall offer the filters Agent, Repository and Status (Running,
  Completed, Failed, Unverified), kept in the URL as `agent`, `repo` and `status`.
- AC-156 (Ubiquitous): The CI Runs page shall offer a time-range filter with the presets "Last 24
  hours", "Last 7 days", "Last 30 days" and "All time".
- AC-157 (Ubiquitous): The page shall keep the selected time range in the URL as `range` (`24h`,
  `7d`, `30d`, `all`), so that a reload or an opened link shows the same range.
- AC-158 (Unwanted behaviour): IF the URL has no `range` value or an unknown one, THEN the page shall
  select "Last 7 days".
- AC-159 (Event-driven): WHEN the user selects a time range or another filter, the page shall request
  the first page of runs for the selected range and filters from the API and show only the runs the
  API returns.
- AC-160 (Ubiquitous): `GET /ci/runs` shall return, for `range` = `24h`, `7d` or `30d`, only runs whose
  start time is at most 24 hours, 7 days or 30 days before the request time. For `range` = `all` or
  no `range`, it shall apply no time limit.
- AC-161 (State-driven): WHILE the workspace has at least one CI run and no run matches the selected
  time range and filters, the page shall show "No CI runs match the selected time range and filters"
  in place of the table, with the filters still shown, instead of the states of AC-119 and AC-120.
- AC-117 (Event-driven): WHEN the user activates a row (click or Enter), the page shall open a details
  drawer showing:
  - agent and version, provider, model;
  - runner version and runner digest;
  - skills with versions;
  - repository, PR, full head SHA, run id and attempt;
  - verification result and reason;
  - severity counts, blockers, tokens, cost and duration;
  - the job link.
- AC-118 (State-driven): WHILE the first page of runs loads, the table shall show skeleton rows.
- AC-119 (State-driven): WHILE the workspace has no installation and no CI run, the page shall show
  the empty state "No CI runs yet", "Once you export an agent to CI, every automated review shows up
  here." and the action "Set up CI for an agent" linking to `/agents`.
- AC-120 (State-driven): WHILE the workspace has an installation but no CI run, the page shall show "No
  CI runs yet" with "Runs appear here after the DevDigest workflow runs on a pull request and you
  refresh."
- AC-121 (Unwanted behaviour): IF the refresh result carries errors, THEN the page shall show one inline
  message per repository ("Could not refresh <repo>: <message>") with a Retry action, above the table,
  and keep the table.
- AC-122 (Unwanted behaviour): IF the runs list request fails, THEN the page shall show an error state
  with a Retry action.
- AC-123 (Unwanted behaviour): IF a refresh fails because no GitHub token is configured, THEN the page
  shall show "Add a GitHub token in Settings → API Keys to load CI runs" with a link, and still list
  the stored runs.

**J. Agent CI tab**
- AC-124 (State-driven): WHILE the agent has at least one installation, the CI tab shall show:
  - the heading "CI deployment";
  - the badge "Active in <N> repos", where N is the number of installations with status `active`;
  - "Update CI config" and "Add to CI".
- AC-125 (Ubiquitous): The CI tab shall show "Fail CI on" as a segmented control with Never,
  Critical, Warning + and Any, with the agent's current `ci_fail_on` selected. Its help text reads
  "Exit non-zero when a finding at or above this severity lands. Takes effect in CI after the “Update
  CI config” PR is merged. Pair with a required status check to block merges."
- AC-126 (Event-driven): WHEN the user selects a "Fail CI on" value, the client shall save it as the
  agent's `ci_fail_on` through `PUT /agents/:id`, the field the Config tab also edits
  (`client/src/app/agents/[id]/_components/AgentEditor/_components/ConfigTab/ConfigTab.tsx:117-121`).
- AC-127 (Ubiquitous): Each installation row shall show:
  - the repository, linked to GitHub;
  - a "GitHub Actions" badge;
  - the installation status: "Pending PR" (with a link to the PR), "Active", "Closed" or "Removed";
  - the last run's status and relative time;
  - the installed agent version and workflow template version;
  - "Up to date" or "Out of date".
- AC-128 (Unwanted behaviour): IF an installation's `OPENROUTER_API_KEY` state is "not set", THEN its
  row shall show "OPENROUTER_API_KEY is not set in this repository's Actions secrets" with a link to
  the repository's Actions secrets page.
- AC-129 (Ubiquitous): An installation shall be "Up to date" when both hold:
  - its latest exported version has the same manifest, skill files and runner files (same paths and
    contents) as the ones generated now;
  - the workflow generated now for its options equals the generated workflow of that export.

  Otherwise it is "Out of date". User edits to the workflow do not count; skill-only changes count.
- AC-130 (Unwanted behaviour): IF the runner is not built (AC-24), THEN every installation row shall
  show "Unknown — runner not built" instead of "Up to date" or "Out of date".
- AC-131 (Event-driven): WHEN the user activates "Update" on an Out-of-date row, the CI tab shall open
  the Export Wizard in update mode for that repository.
- AC-132 (State-driven): WHILE at least one installation is Out of date, "Update CI config" shall be
  enabled and shall open the Export Wizard in update mode, with a choice among the out-of-date
  repositories. Otherwise it shall be disabled with the reason "All installations are up to date".
- AC-133 (Ubiquitous): The CI tab shall list the agent's CI runs with the columns, order, paging and
  details drawer of the CI Runs page, plus a link "Open in CI Runs" to `/ci-runs?agent=<id>`.
- AC-134 (Ubiquitous): The CI tab shall show the note "Disabling or deleting this agent in DevDigest
  does not stop CI. To stop it, delete .github/workflows/devdigest-review.yml in the repository."
  Each installation row shall link to that file on GitHub.

**K. API scope, errors and limits**
- AC-135 (Ubiquitous): Every route of this feature shall resolve the workspace and answer 404
  `not_found` for an agent, installation or CI run of another workspace.
- AC-136 (Ubiquitous): The repository check route shall allow 30, the preview route 30, the zip route
  30, the install route 5 and the refresh route 6 requests per minute, and each shall answer 429 in
  the error envelope above that.
- AC-137 (Unwanted behaviour): IF no GitHub token is configured, THEN the repository check, preview,
  install and refresh routes shall answer 422 `validation_error` with
  `details.reason = 'github_token_missing'`.
- AC-138 (Unwanted behaviour): IF the agent is disabled or its provider is not `openrouter`, THEN the
  preview, install and zip routes shall answer 422 with `details.reason` `agent_disabled` or
  `provider_not_supported`.
- AC-139 (Unwanted behaviour): IF `target` is not `gha`, THEN the preview, install and zip routes shall
  answer 422 `validation_error`.
- AC-140 (Unwanted behaviour): IF the submitted workflow has violations (AC-26), THEN the install and
  zip routes shall answer 422 `validation_error` with the violations in `details.violations`.
- AC-141 (Unwanted behaviour): IF another agent of the workspace is installed in the repository, THEN
  the install route shall answer 409 `conflict` with `details.reason = 'other_agent_installed'` and
  that agent's id and name.
- AC-142 (Unwanted behaviour): IF an install for the same workspace and repository is running, THEN a
  second install request shall answer 409 `conflict` with `details.reason = 'install_in_progress'`
  and make no GitHub write.
- AC-143 (Unwanted behaviour): IF the runner is not built (AC-24), THEN the install and zip routes
  shall answer 422 with `details.reason = 'runner_bundle_missing'`.
- AC-162 (Unwanted behaviour): IF the `workflow` field is longer than 20,000 characters, THEN the
  preview, install and zip routes shall answer 422 `validation_error`, with a `details` issue whose
  path is `workflow` and whose maximum is 20,000.
- AC-144 (Unwanted behaviour): IF GitHub refuses to write the workflow file because the token lacks
  permission, THEN the install route shall answer 422 with
  `details.reason = 'github_workflow_scope_missing'`. The Install step then shows "Your GitHub token
  cannot change workflow files. Give it the `workflow` scope (classic token) or “Workflows: Read and
  write” (fine-grained token) and retry."
- AC-145 (Unwanted behaviour): IF GitHub answers 5xx or cannot be reached, THEN the route shall answer
  502 `external_service_error`, and the client shall show the message inline with a Retry action.

**L. Compatibility with other features**
- AC-146 (Event-driven): WHEN a client requests `GET /runs/:id` for a CI run, the API shall answer 200
  with status `done`, `review: null`, and null `pr_id`, `repo_full_name` and `pr_number`.
- AC-147 (Ubiquitous): CI ingest shall create no `reviews` or `findings` rows and set no
  `agent_runs.pr_id`, so the PR page run history, the PR-list cost and Smart Diff do not change.

**M. Accessibility**
- AC-148 (Ubiquitous): The Export Wizard shall trap focus while open, start focus on the first control
  of the current step, and return focus to the action that opened it when it closes.
- AC-149 (Event-driven): WHEN the user presses Esc or the close button while the workflow has unsaved
  edits, the wizard shall ask for confirmation before closing.
- AC-150 (Ubiquitous): The wizard's step indicator shall mark the current step with
  `aria-current="step"`.
- AC-151 (Ubiquitous): Every disabled Continue, Install, Add to CI, Add repository, Update and Update
  CI config action shall show its reason as visible text, linked as its accessible description.
- AC-152 (Ubiquitous): Severity, verdict, run status, installation status and secret state shall each
  be shown with text, never by colour alone.

## Edge cases
- **Agent with no linked skills:** no skill files are generated, and the manifest has `skills: []`
  (AC-17, AC-20).
- **System prompt with YAML-special text** (`:`, `#`, quotes, leading spaces, many lines): it
  round-trips exactly (AC-20).
- **Two skills whose names give the same slug, or a name made only of symbols:** AC-18.
- **A second agent exported to a repository that already runs one:** blocked (AC-14, AC-141).
- **Re-exporting the same agent:** this is update mode on the same branch and PR (AC-15, AC-45).
- **Agent renamed between two exports:** the manifest slug changes, and the update commit deletes the
  earlier manifest (AC-155).
- **Files of an earlier export that the new export does not contain** (an unlinked skill, a runner
  chunk from an older build): the install commit does not delete them, except the manifest
  (AC-155). The runner does not load them, because it loads the skills the manifest lists and the
  chunks `index.js` references, and the ingest check ignores them (AC-89 compares exported files
  only).
- **`devdigest/ci` exists without an open PR** (left over, or after a failed install): AC-46.
- **Files from the zip added to a repository by hand:** no installation exists, so their runs are
  not ingested and not listed (AC-52). "Open a PR" is the way to get CI runs into the studio.
- **API restart during Install:** GitHub may already hold the branch or commit, but nothing is stored
  (AC-48). A retry reuses the branch (AC-45, AC-46).
- **API restart during a refresh:** runs already committed stay (AC-94), and the next refresh
  continues from GitHub (AC-82). Neither Install nor refresh uses the in-memory RunBus or job queue.
- **Double-click on Install, or two tabs installing to one repository:** AC-142.
- **Double-click on Refresh, or both pages open:** AC-97 and AC-98.
- **Gate failure** (exit code 1): the result file is still uploaded (AC-64), and the run is Completed
  with the verdict "Changes requested".
- **Fork PR:** the job is skipped (AC-57), and the run is not listed (AC-84).
- **The install PR's own run:** it finds no manifest on the base branch (AC-60), and the run is not
  listed (AC-84).
- **A PR that swaps the runner, manifest, skills or workflow:** its own run still uses the base
  commit's files (AC-58). If the PR edits the workflow, the run is listed Unverified (AC-89). The
  GitHub check itself can still be bypassed by such a PR unless the user configures a ruleset
  (AC-36).
- **A PR branch created before the installation was merged:** the exported files are missing at its
  head SHA, so its runs are Unverified (AC-89). The recovery is to update the branch from the
  default branch.
- **Exported files edited directly on GitHub after the merge:** later runs are Unverified (AC-89)
  until "Update CI config" exports a matching version.
- **Re-run of a job (new attempt):** AC-93.
- **A run superseded by a newer push:** it is cancelled by the concurrency group (AC-56) and listed as
  Failed with the reason "Cancelled — a newer run replaced it" (AC-85).
- **More than 30 runs between two refreshes:** the older runs are never ingested (AC-82). This is a
  known limitation.
- **Result file expired before a refresh:** AC-86.
- **Oversized, malformed or wrong-schema result file:** AC-87.
- **Diff refused by GitHub, LLM or OpenRouter failure in CI, or a missing secret:** the runner fails
  hard and the run is Failed (AC-85). A missing secret is also shown on the CI tab (AC-128).
- **GitHub rate limit:** AC-96.
- **Token without the `workflow` scope:** AC-144.
- **Token that cannot read secret names:** AC-35.
- **Repository renamed or transferred:** matched by repository id (AC-80).
- **Repository deleted, or token access lost:** a per-repository error, and the stored runs stay
  (AC-95, AC-121).
- **Agent deleted:** its installations are deleted by the existing cascade
  (`server/src/db/schema/ci.ts:6-8`). Its CI runs stay, showing "(deleted)" (AC-109). CI keeps running
  in GitHub (AC-134).
- **Agent disabled or its provider changed after export:** the actions are disabled (AC-4, AC-5), and
  the installed workflow keeps running.
- **Agent edited, or skills changed, after export:** the installation shows Out of date (AC-129).
- **Runner not built, or built without `package.json`:** AC-24, AC-41, AC-130 and AC-143.
- **Runner rebuilt with changes, or with a chunk file of another name:** the runner files and the
  runner digest change, so installations show Out of date (AC-129, AC-154).
- **Leftover files in the runner build directory from an older build:** every file in the directory
  is exported (AC-17). A clean rebuild removes them.
- **Seed repository `acme/payments-api`** does not exist on GitHub, so the repository check fails
  (AC-12). Seeds and e2e flows are unchanged.
- **Another workspace's ids:** AC-135.
- **Long PR titles, agent names and model ids:** cut with an ellipsis, full text in the tooltip
  (AC-107). The drawer wraps long text.
- **Stale data:** the page shows stored runs with "Last refreshed" (AC-99), and nothing refreshes in
  the background (AC-78).
- **Runs only outside the selected time range** (for example, all runs older than 7 days): the page
  shows AC-161, not "No CI runs yet".
- **Changing the time range or a filter after "Load more":** the list starts again from the first
  page (AC-159).
- **Edited workflow longer than 20,000 characters:** blocked in the wizard (AC-163, AC-164) and in
  the API (AC-162).
- **Migration and backfill:** `ci_installations` and `ci_runs` have never been written by code or
  seed, so no backfill is needed (Appendix, item 3).
- **i18n:** see Non-functional requirements.

## Non-functional requirements
- **Secrets:**
  - The user's GitHub token is never part of an API response, a log line, a database row, a
    generated file or a commit.
  - GitHub's signed artifact download URLs are neither stored nor logged.
  - The studio never handles the value of `OPENROUTER_API_KEY`; it only checks whether a secret with
    that name exists (AC-34, AC-81).
- **No LLM call:** no studio route of this feature calls a model. The only model calls happen in the
  target repository's CI (see Inputs and provenance).
- **GitHub calls:** every GitHub request of this feature has a timeout and does not wait for a
  rate-limit reset inside the request (`server/INSIGHTS.md:60`). `GET /ci/runs` and
  `GET /agents/:id/ci` read only the database.
- **Strings:** every user-facing string of the wizard, the CI Runs page and the CI tab comes from the
  `ci` next-intl namespace (`client/messages/en/ci.json`), plus the tab label in `agents`. Unused
  legacy keys are removed, including `exportWizard.blockMergeDesc` ("Requires a GitHub App",
  `client/messages/en/ci.json:70-71`) and `publishDialog`.
- **Contract parity and boundaries:**
  - Both copies of every changed `@devdigest/shared` contract stay identical, and the shared-parity
    check covers the CI and trace contracts changed here.
  - The onion boundary check passes with no new baseline entries.
- **Accessibility:** AC-148 to AC-152. Keyboard: every action is reachable and operable with Tab,
  Enter and Space.

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Agent config (name, provider, model, system prompt, strategy, `ci_fail_on`, version) | reused: agents row | DB `agents` (`server/src/db/schema/agents.ts:8-36`) | read at preview, install and up-to-date check | 404 (AC-135) |
| Linked skills (order, name, description, body, version) | reused: skill block format | DB `agent_skills`, `skills`; `formatSkillBlock` | read at preview and install | no skill files (AC-17) |
| Runner files and runner digest | deterministic: local build output (every file of the build directory) | the configured runner build directory (default `agent-runner/dist/`) | read at preview, install and up-to-date check | AC-24, AC-41, AC-130, AC-143 |
| Workflow | deterministic: generator in the server `ci` module | user options (triggers, posting mode) | generated per request | — |
| `.devdigest/memory.jsonl` | deterministic: empty file | — (the `memory` table has no writer) | — | — |
| Repository metadata (id, default branch, visibility, push permission) | deterministic: GitHub REST | user's GitHub token | each repository check and refresh | AC-11 to AC-13 |
| Secret presence (`OPENROUTER_API_KEY`) | deterministic: GitHub REST (names only) | user's GitHub token | repository check and refresh | "unknown" (AC-35) |
| Installation state and exported versions | deterministic | DB `ci_installations` + GitHub PR state and default-branch file | install, refresh | empty state (AC-2) |
| CI run metadata (status, conclusion, head SHA, event, path, PR, title, run URL, times) | deterministic: GitHub REST | user's GitHub token | refresh | per-repository error (AC-95) |
| Review result (verdict, counts, cost, tokens, duration, score, grounding, provenance) | new: the agent's review in the target repo's CI, 1 LLM call per PR event (single-pass) or 1 per file plus a reduce (map-reduce), billed to that repo's `OPENROUTER_API_KEY`; 0 LLM calls in the studio | artifact `devdigest-result` (`CiResultArtifact` v2) | refresh | Failed or Unverified (AC-85 to AC-87) |
| Exported file identity at the run's head SHA | deterministic: GitHub REST (git blob SHAs) | user's GitHub token | refresh | Unverified (AC-89) |
| CI runs list (time range, filters, whether the workspace has any run or installation) | deterministic | DB `ci_runs`, `ci_installations` | stored by refresh | empty states (AC-119, AC-120, AC-161) |
| Cost display | reused: `formatUsd` | `@devdigest/ui` | — | "—" |
| "Fail CI on" | reused: agent field | `PUT /agents/:id` | immediate in the studio; in CI after the update PR is merged | — |

## Untrusted inputs
- **Result file:** produced in CI and untrusted. It is:
  - capped at 256 KiB, read with the existing capped zip reader
    (`server/src/adapters/archive/zip.ts:29-56`), and validated with `CiResultArtifact` v2;
  - only trusted after AC-88 and AC-89;
  - rendered as plain text for every string (agent name, model, grounding);
  - checked so that numbers are non-negative integers where the schema says so.
- **GitHub metadata** (PR title from the run's display title, repository names, branch names):
  rendered as plain text only, never as HTML or Markdown. PR titles are cut by layout, with the full
  text in a tooltip (AC-107).
- **Files read at a run's head SHA:** only their git blob SHAs are compared. Their content is never
  parsed or executed.
- **Workflow edited by the user:** handled as text. The studio checks it (AC-26), commits it, and
  never runs it.
- **Agent name, system prompt and skill text:** serialized as YAML or Markdown data (AC-20, AC-21).
  The workflow carries only the slug (AC-66).
- **Repository input:** validated against the `owner/name` pattern before any GitHub call (AC-9), and
  encoded as URL path segments.
- **In CI, PR title, body and diff:** wrapped by reviewer-core with `wrapUntrusted` and
  `INJECTION_GUARD` (unchanged). They never reach a shell line (AC-63) and are never placed into the
  workflow.
- **Verification and failure reasons:** built by the server from fixed text and exported paths only.

## Modules and external contract (optional)
**Modules:**
- **client:** the agent editor CI tab, the Export Wizard, and the `/ci-runs` page. It calls the API
  only.
- **server, new module `ci`:**
  - export: preview, install, zip;
  - the repository check;
  - ingest (refresh), CI runs and agent CI state;
  - writes to `ci_installations`, `ci_runs`, `agent_runs` and `run_traces`.

  It does not change the reviews or pulls modules. Its writes to `agent_runs` and `run_traces` use
  its own write path, because `createAgentRun` hard-codes `source: 'local'` and needs a PR
  (`server/src/modules/reviews/repository/run.repo.ts:139-164`).
- **GitHub REST, with the user's token:** repository metadata, secret names, refs, commits, PRs,
  workflow runs, artifacts and file blob SHAs.
- **agent-runner, executed in the target repository's GitHub Actions:** reads `.devdigest/` from the
  base commit, calls OpenRouter through reviewer-core, posts to the PR, and uploads the result file.
- **reviewer-core:** used unchanged, bundled into the runner.
- **Not involved:** the RunBus, the job queue, repo-intel, and the MCP server (its existing
  `GET /runs/:id` read changes only per AC-146).

```mermaid
sequenceDiagram
  participant C as Client (CI tab, wizard, CI Runs)
  participant A as API (ci module)
  participant D as Postgres
  participant G as GitHub REST
  participant W as GitHub Actions (target repo)
  participant L as OpenRouter
  C->>A: repository check (owner/name, agent)
  A->>G: repository metadata, secret names
  A->>D: installations of the workspace
  A-->>C: repo info, mode install / update / blocked
  C->>A: preview (options, edited workflow)
  A->>D: agent, version, linked skills
  A-->>C: files, runner digest, violations
  C->>A: install
  A->>G: one commit on devdigest/ci, find or open PR
  A->>D: installation + exported version (only after GitHub succeeded)
  A-->>C: installation, PR URL
  W->>W: checkout base commit, run runner
  W->>G: read diff, post review or comment
  W->>L: review call(s)
  W->>G: upload devdigest-result, check status
  C->>A: refresh (workspace or agent)
  A->>G: PR state, workflow runs, artifact zip, file blob SHAs at head SHA
  A->>D: per run, one transaction: agent_runs + run_traces + ci_runs (verified) or ci_runs only
  A-->>C: refresh result (counts, per-repo errors)
  C->>A: list CI runs
  A->>D: read ci_runs
```

What the user sees when a hop fails:
- **client → API network error or 5xx:** a toast for mutations, and inline errors for reads
  (`client/CLAUDE.md`, Error UX).
- **No GitHub token:** inline (AC-11, AC-123).
- **GitHub 404 or 403:** inline with the cause (AC-12, AC-13, AC-35, AC-144).
- **GitHub 5xx:** inline with Retry (AC-145).
- **GitHub rate limit:** AC-96.
- **One repository failing:** AC-95.
- **Runner not built:** AC-24, AC-143.
- **Runner failure in CI:** the run is listed as Failed (AC-85).
- **Forged or altered run:** listed as Unverified (AC-87 to AC-89).

**Routes** (all workspace-scoped, all errors in the envelope `{ error: { code, message, details } }`):
- `GET /ci/repo-check?repo=<owner/name>&agent_id=<uuid>` → `CiRepoCheck`. 404 `not_found` with
  `details.reason = 'repo_not_found'` (AC-12); 30 per minute.
- `POST /agents/:id/export-ci/preview` with body `CiExportInput` → `CiExportPreview`; 30 per minute.
- `POST /agents/:id/export-ci` with body `CiExportInput` → 201 `CiExport`; 5 per minute. Errors as in
  AC-137 to AC-145 and AC-162.
- `POST /agents/:id/export-ci/zip` with body `CiExportInput` → `application/zip`; 30 per minute.
- `GET /agents/:id/ci` → `AgentCiState` (database only).
- `GET /ci/runs` with query `CiRunsQuery` (filters, time range, cursor) → `CiRunsPage` (database
  only).
- `POST /ci/refresh` with body `CiRefreshInput` → `CiRefreshResult`; 6 per minute.
- Existing and unchanged: `PUT /agents/:id` (AC-126), `GET /runs/:id` (AC-146), `GET /runs/:id/trace`.

**Contracts and stored data:** see the Appendix. It is the exact list for the contracts-first commit.

**Client routes:** `/agents/:id?tab=ci`, and
`/ci-runs?agent=<id>&repo=<owner/name>&status=<status>&range=<24h|7d|30d|all>`.

### Parallel work with SPEC-06 (lab Part 1)
- **Worktree and environment:**
  - worktree `../devdigest-ci` on branch `feat/export-to-ci`, created from `lab-L07` after the
    contracts-first commit;
  - its own database `devdigest_ci`, API on port 3021, web on port 3020;
  - `.env`: `DATABASE_URL`, `API_PORT`, `WEB_PORT`, `NEXT_PUBLIC_API_BASE`, `DEVDIGEST_CLONE_DIR`;
  - web started with `pnpm exec next dev -p 3020`.
- **Owned by worktree B** (create and change freely):
  - `server/src/modules/ci/**` (the contracts-first commit leaves a stub `routes.ts`);
  - new adapter files for GitHub Actions, artifacts and secret names under
    `server/src/adapters/github/`;
  - `server/test/ci-*` tests;
  - `client/src/app/ci-runs/**`;
  - the CI tab and Export Wizard components under `client/src/app/agents/[id]/_components/`;
  - `client/src/vendor/ui/ExportWizardSteps.tsx` (AC-150);
  - `client/src/lib/hooks/ci.ts`, imported directly rather than through the barrel;
  - `client/messages/en/ci.json`;
  - `agent-runner/**`, including the files the contracts-first commit changes there (no other
    worktree touches `agent-runner/`). The contracts-first commit already makes the runner build and
    validate `CiResultArtifact` v2 (Appendix, item 9). Everything else in the runner is B's work:
    - reading the provenance values from the CI environment and event (AC-69, AC-70);
    - the verdict (AC-71) and the manifest versions (AC-72);
    - the secret canary (AC-73);
    - the posting-mode wiring from `DEVDIGEST_POST_AS`;
    - removing the stale references to `server/src/modules/ci/*.ts` in comments;
    - updating `agent-runner/CLAUDE.md`, which still describes a single `dist/index.js`;
  - `docs/plans/export-to-ci.md`.
- **Append-only touches of shared files by B:**
  - one getter in `server/src/platform/container.ts`;
  - the CI tab entry in `client/src/app/agents/[id]/_components/AgentEditor/constants.ts` and its
    render branch in `AgentEditor.tsx`;
  - the tab label key `editor.tabs.ci` in `client/messages/en/agents.json`.
- **Never touched by B:**
  - `server/src/modules/reviews/**` and `server/src/modules/pulls/**`;
  - `client/src/app/repos/[repoId]/pulls/**`;
  - `server/src/vendor/shared/contracts/observability.ts` and `platform.ts`, in both copies;
  - `server/src/db/migrations/**` and `server/src/db/schema/**`;
  - `client/src/vendor/ui/nav.ts` and `client/messages/en/shell.json`;
  - `client/src/lib/hooks/index.ts`;
  - every file changed in the contracts-first commit outside `agent-runner/`.
- **Shared contracts:**
  - Only the main session changes them, in the contracts-first commit on `lab-L07` before the
    worktrees start (lab plan D3). After that commit they are frozen.
  - If B finds a missing shared change, B stops that task and reports. The main session adds a
    follow-up commit to `lab-L07`, and both worktrees rebase onto it.
- **Coordination with SPEC-06:**
  - SPEC-06 adds the nullable `agent_runs.multi_agent_run_id` (on delete set null) in the same
    migration 0019, and the finding attribution `agent_id, agent_name, run_id, multi_agent_run_id,
    source`.
  - B's CI rows set `multi_agent_run_id` to null and `source` to `ci` (AC-91).
  - SPEC-06's multi-agent reads exclude `source = 'ci'`, and its time and cost estimate counts only
    `source = 'local'` runs.
  - B writes no findings, so the attribution contract applies to B only through `agent_runs`.
- **Merge order:** A (SPEC-06) merges first. B rebases onto the merged A, reruns every verification
  command below, and then merges.
- **Verification commands (worktree B):**
  ```sh
  cd agent-runner && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test && pnpm build
  cd reviewer-core && npm ci && npm test && npm run typecheck
  cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'
  cd server && pnpm exec vitest run .it.test          # needs Docker
  cd server && pnpm verify:l06
  cd server && bash ../.claude/skills/onion-architecture/scripts/check-boundaries.sh
  cd client && pnpm test && pnpm typecheck
  git diff --name-only lab-L07...feat/export-to-ci     # only owned paths and the append-only touches
  ```
  Also run the evals of every changed `CLAUDE.md`, skill or agent, as described in
  `evals/README.md`.
- **Manual verification on the demo repository (lab Part 3; a separate public repository, lab plan
  D6):**
  1. Export the agent and review the `devdigest/ci` PR (permissions, triggers, secrets).
  2. Add `OPENROUTER_API_KEY`, then merge.
  3. Open a test PR from a branch of the same repository, with "Fail CI on: Critical" and a change
     that yields a CRITICAL finding.
  4. Check that the runner posts the review and that check `devdigest-review` fails. With a ruleset
     requiring that check (set up by the user, only with the user's separate yes, lab plan D8), the
     merge is blocked.
  5. Check that the job log and the downloaded artifact hold no secret value.
  6. Refresh CI Runs: the run is Completed and verified, with its repository, PR, commit SHA and job
     link, and it also appears on the agent's CI tab.
  7. Open a PR that edits `.github/workflows/devdigest-review.yml`: its run is listed as Unverified.

## Design references (optional)
**Artboards** (`docs/design/canvas.jsx`):
- `export` (`canvas.jsx:158`): `docs/design/screen_export.jsx` `ExportWizard`, `FileTreeRow`; step
  indicator `docs/design/components2.jsx` `ExportWizardSteps`.
- `ci-runs` (`canvas.jsx:161`) and `e-ci` (`canvas.jsx:194`): `docs/design/screen_cizruns.jsx`
  `ScreenCIRuns`, `CIFindingsCell`; mock data `docs/design/data2.jsx:108-114` `CI_RUNS`.
- `agent-ci` (`canvas.jsx:98`): `docs/design/screen_agents.jsx:121-160` `CITab`.
- Sidebar GLOBAL section: `docs/design/chrome.jsx:15-20`.
- The user's newer standalone export is byte-identical for these artboards.

**Lab screenshots** (renders of the same design):
- `D:\AgenticEngeneringCource\L07-designs\lab-image-29.png`: Target step;
- `lab-image-30.png`: CI tab with "CI deployment · Active in N repos", Update CI config, Add to CI
  and installation rows;
- `lab-image-31.png`: Preview step;
- `lab-image-32.png`: Configure step, including "Secrets expected" with `OPENROUTER_API_KEY` "not
  set" and `GITHUB_TOKEN` "ready";
- `lab-image-33.png`: Install step.

**Deliberate deviations from the design:**
- **Target step:** only GitHub Actions; the other three cards are not shown (lab plan D8). A target
  repository field is added.
- **Preview file list:** adds the runner files under `.devdigest/runner/` (today `index.js`, one
  chunk file and `package.json`), so the list has more than the design's 5 files. Only the workflow
  is editable.
- **Workflow:** the design's YAML (`screen_export.jsx:18-35`, `lab-image-31.png`) loses to the lab's
  security rules. Specifically:
  - tag pins `@v4` → SHA pins;
  - no `permissions` → explicit least privilege;
  - `devdigest/review-action@v1` and `runner.mjs` with CLI flags → `node .devdigest/runner/index.js`;
  - `OPENAI_API_KEY` → `OPENROUTER_API_KEY`;
  - `node-version: 20` → 22;
  - added: a fork guard, a base checkout and the artifact upload.
- **Configure step:** adds the check name with Copy, and the ruleset text.
- **Install step:** the "GitHub Action setup docs" link (no destination) is replaced by the
  post-install checklist (AC-50).
- **CI Runs:**
  - the Source column and "All sources" filter are dropped (always GitHub Actions);
  - Repository, Commit, Verdict and Job columns are added;
  - "Succeeded" / "No findings" become "Completed", with the verdict in its own column;
  - Running and Unverified statuses are added;
  - "Trace" becomes a details drawer;
  - "auto-refresh on" is dropped;
  - the "Last 7 days" chip (`screen_cizruns.jsx:30`) becomes a time-range filter with four presets,
    "Last 7 days" by default (AC-156 to AC-161).
- **CI tab:**
  - "Fail CI on" has 4 values (the design shows 3, `screen_agents.jsx:129`);
  - rows add installation status, versions, up-to-date state and the secret warning;
  - a CI run history list is added.

**Not covered by the design:**
- loading, error, partial and rate-limit states;
- the runner-not-built, token-missing and scope-missing states;
- the empty state for a time range or filters without runs, and the workflow length limit;
- update mode;
- the success checklist;
- the workflow violations, "Show changes" and the public notice;
- the details drawer;
- Unverified reasons;
- the "disabling does not stop CI" note.

**Existing strings:** `client/messages/en/ci.json` already holds wizard, CI Runs and CI tab strings.
They are reused where they match, replaced where they contradict this spec, and removed when unused.

## Open questions
None. The six questions of the first draft are answered and folded into AC-38, AC-46, AC-52,
AC-136, AC-153 and AC-156 to AC-164.

## Appendix: shared changes for the contracts-first commit (feature B part)
The main session makes these changes in one commit on `lab-L07`, together with SPEC-06's part, before
the worktrees start (lab plan D3). Everything not listed here is made by worktree B. After this
commit every package (server, client, reviewer-core, mcp, agent-runner) typechecks, tests and builds
green on `lab-L07`.

**1. `@devdigest/shared` CI contracts.** Files:
`server/src/vendor/shared/contracts/eval-ci.ts` (canonical) and
`client/src/vendor/shared/contracts/eval-ci.ts` (identical copy), section "Export-to-CI + CI Runs".

New enums:
- `CiTriggerEvent = enum('opened', 'synchronize', 'reopened')`
- `CiPostAs = enum('github_review', 'pr_comment', 'none')`
- `CiVerdict = enum('APPROVE', 'COMMENT', 'REQUEST_CHANGES')`
- `CiVerification = enum('verified', 'unverified')`
- `CiInstallationStatus = enum('pending', 'active', 'closed', 'removed')`
- `CiSecretStatus = enum('set', 'not_set', 'unknown')`
- `CiRunsStatusFilter = enum('running', 'completed', 'failed', 'unverified')`
- `CiRunsRange = enum('24h', '7d', '30d', 'all')`

`AgentManifest` gains:
- `version: int ≥ 1, nullish`
- `skill_versions: record(string → int ≥ 1), nullish`

Older manifests still validate.

`CiExportInput` is replaced by:
- `repo`: string matching `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`, max 200
- `target`: `CiTarget`, default `gha` (routes accept only `gha`)
- `post_as`: `CiPostAs`, default `github_review`
- `triggers`: array of `CiTriggerEvent`, default `['opened', 'synchronize']`; must contain `opened`
  and `synchronize`, with no duplicates
- `base`: string min 1, optional (the server uses the repository's default branch)
- `workflow`: string max 20,000 characters, optional (the edited workflow; over the limit → 422,
  AC-162)

`action` is removed: the zip has its own route.

New objects:
- `CiRepoInfo`: `full_name`, `github_repo_id` (int), `default_branch`, `private` (boolean),
  `can_push` (boolean)
- `CiRepoCheckQuery`: `repo` (same pattern), `agent_id` (uuid)
- `CiRepoCheck`:
  - `repo`: `CiRepoInfo`
  - `mode`: `enum('install', 'update', 'blocked')`
  - `blocked_reason`: `enum('other_agent_installed', 'no_push')`, nullable
  - `installed_agent`: `{ agent_id, agent_name }`, nullable
  - `openrouter_secret`: `CiSecretStatus`
- `CiPreviewFile`:
  - `path`
  - `kind`: `enum('manifest', 'skill', 'memory', 'runner', 'workflow')`
  - `contents`: string, nullable (null for every runner file)
  - `editable`: boolean
  - `size_bytes`: int
  - `sha256`: string
- `CiWorkflowViolation`:
  - `rule`: `enum('pull_request_target', 'permissions', 'unpinned_action', 'foreign_secret',
    'untrusted_interpolation', 'fork_guard')`
  - `line`: int, nullable
  - `message`: string
- `CiExportPreview`:
  - `repo`: `CiRepoInfo`
  - `mode`: `enum('install', 'update')`
  - `base_branch`
  - `branch`: `'devdigest/ci'`
  - `check_name`: `'devdigest-review'`
  - `workflow_version`: int
  - `generated_workflow`: string
  - `files`: `CiPreviewFile[]`
  - `runner`: `{ available: boolean, digest: string | null }` (runner digest per AC-154; the runner
    files themselves are entries of `files` with `kind: 'runner'`)
  - `violations`: `CiWorkflowViolation[]`
  - `openrouter_secret`: `CiSecretStatus`
- `CiExportedVersion`:
  - `exported_at`
  - `agent_version`: int
  - `workflow_version`: int
  - `post_as`
  - `triggers`
  - `runner_digest` (AC-154)
  - `generated_workflow_blob_sha`
  - `manifest_path`
  - `files`: `{ path, blob_sha }[]`, every exported file, every runner file included

`CiInstallation` is replaced by:
- `id`, `agent_id`, `repo`
- `github_repo_id`: int
- `target_type`: `CiTarget`
- `base_branch`, `branch`
- `pr_number`: int, nullable; `pr_url`: nullable
- `status`: `CiInstallationStatus`
- `post_as`: `CiPostAs`
- `triggers`: `CiTriggerEvent[]`
- `agent_version`: int; `workflow_version`: int
- `openrouter_secret`: `CiSecretStatus`, nullable
- `installed_at`, `updated_at`; `last_refreshed_at`: nullable

`CiInstallationView` = `CiInstallation` plus:
- `up_to_date`: boolean, nullable (null when the runner is not built, AC-130)
- `last_run`: `CiRun`, nullable

`AgentCiState`:
- `agent_id`
- `agent_version`: int
- `workflow_version`: int (the current template)
- `exportable`: boolean
- `not_exportable_reason`: `enum('agent_disabled', 'provider_not_supported')`, nullable
- `runner_available`: boolean
- `installations`: `CiInstallationView[]`

`CiExport`: `{ installation: CiInstallation, files: CiPreviewFile[], pr_url: string | null }`.

`CiRunStatus`: the values are unchanged (`succeeded`, `failed`, `no_findings`, `running`).
- Completed = `succeeded` or `no_findings`.
- An Unverified run keeps the status derived from its result file when that file parsed, else
  `failed`.

`CiRun` is replaced by:
- `id`
- `ci_installation_id`: nullable
- `agent_id`: nullable; `agent_run_id`: nullable
- `agent`: nullish (display name)
- `agent_version`: int, nullable
- `repo`
- `github_repo_id`: int
- `pr_number`: int, nullable; `pr_title`: nullable
- `head_sha`: nullable
- `github_run_id`: int
- `run_attempt`: int
- `github_url`: nullable (run page)
- `ran_at`: nullable
- `status`: `CiRunStatus`
- `verdict`: `CiVerdict`, nullable
- `verification`: `CiVerification`, nullable
- `reason`: nullable
- `findings_count`: nullable
- `critical`, `warning`, `suggestion`: nullable
- `blockers`: nullable
- `cost_usd`: nullable
- `duration_s`: nullish
- `tokens_in`, `tokens_out`: nullable
- `provider`, `model`: nullable
- `runner_version`, `runner_digest`: nullable
- `skill_versions`: record, nullable
- `source`: nullable (`'gha'`)

`CiResultArtifact` is replaced by version 2 (all fields required unless marked nullable):
- `schema_version`: literal 2
- `findings_count`, `critical`, `warning`, `suggestion`: int ≥ 0
- `cost_usd`: number ≥ 0, nullable
- `duration_ms`: int ≥ 0
- `agent`: string 1..200
- `version`: string (runner version)
- `pr_number`: int ≥ 1
- `repo`: string (`owner/name` pattern)
- `repo_id`: int ≥ 1
- `head_sha`: 40 hex characters
- `run_id`: int ≥ 1
- `run_attempt`: int ≥ 1
- `verdict`: `CiVerdict`
- `blockers`: int ≥ 0
- `gate_triggered`: boolean
- `ci_fail_on`: `CiFailOn`
- `provider`: `Provider`
- `model`: string 1..200
- `agent_version`: int, nullable
- `skill_versions`: record(string → int), nullable
- `tokens_in`, `tokens_out`: int ≥ 0
- `score`: int 0..100
- `grounding`: string ≤ 100

Query and response objects:
- `CiRunsQuery`:
  - `agent_id`: uuid, optional
  - `repo`: optional
  - `status`: `CiRunsStatusFilter`, optional
  - `range`: `CiRunsRange`, default `all` (the CI Runs page always sends it and defaults to `7d` on
    the client, AC-158; the CI tab history sends none, so it shows all time)
  - `cursor`: string, optional
  - `limit`: int 1..100, default 50
- `CiRunsPage`:
  - `items`: `CiRun[]`
  - `next_cursor`: string, nullable
  - `workspace_has_runs`: boolean (true when the workspace has at least one CI run, whatever the
    filters and range; AC-119, AC-120, AC-161)
  - `workspace_has_installations`: boolean (AC-119, AC-120)
- `CiRefreshInput`: `{ agent_id?: uuid }` (nullish body allowed)
- `CiRefreshError`:
  - `repo`
  - `code`: `enum('not_found', 'forbidden', 'rate_limited', 'unavailable')`
  - `message`
  - `retry_at`: nullable
- `CiRefreshResult`:
  - `refreshed_at`
  - `installations_checked`
  - `ingested`, `unverified`, `failed`, `running`
  - `errors`: `CiRefreshError[]`

**2. Trace contract.** Files: `server/src/vendor/shared/contracts/trace.ts` and
`client/src/vendor/shared/contracts/trace.ts`. `RunTrace.config` gains:
- `commit_sha`: string, nullish
- `dependencies`, nullish:
  - `runner_version`: string
  - `runner_digest`: string, nullable (AC-154)
  - `skills`: `{ slug: string, version: int }[]`
- `ci`, nullish:
  - `repo`: string
  - `pr_number`: int
  - `github_run_id`: int
  - `run_attempt`: int
  - `job_url`: string
  - `workflow_version`: int, nullable

Existing traces still validate.

**3. Database: `server/src/db/schema/ci.ts` and migration 0019.** The migration is shared with
SPEC-06's `agent_runs.multi_agent_run_id`, and is generated with `pnpm db:generate`, never by editing
applied files. GitHub ids are `bigint` (mode number).

`ci_installations` adds:
- `workspace_id`: uuid NOT NULL, references `workspaces.id` on delete cascade
- `github_repo_id`: bigint NOT NULL
- `base_branch`: text NOT NULL
- `branch`: text NOT NULL default `'devdigest/ci'`
- `pr_number`: integer NULL
- `pr_url`: text NULL
- `status`: text NOT NULL default `'pending'`
- `post_as`: text NOT NULL default `'github_review'`
- `triggers`: jsonb NOT NULL default `'["opened","synchronize"]'`
- `agent_version`: integer NOT NULL
- `workflow_version`: integer NOT NULL
- `exported_versions`: jsonb NOT NULL default `'[]'` (array of `CiExportedVersion`)
- `openrouter_secret`: text NULL
- `updated_at`: timestamptz NOT NULL default now()
- `last_refreshed_at`: timestamptz NULL

Indexes on `ci_installations`:
- unique `ci_installations_ws_repo_uq` on `(workspace_id, github_repo_id)`: one agent per repository;
- `ci_installations_agent_idx` on `(agent_id)`.

`ci_runs` adds:
- `workspace_id`: uuid NOT NULL, references `workspaces.id` on delete cascade
- `agent_id`: uuid NULL, references `agents.id` on delete set null
- `agent_run_id`: uuid NULL, references `agent_runs.id` on delete set null
- `agent_name`: text NULL
- `repo`: text NOT NULL
- `github_repo_id`: bigint NOT NULL
- `github_run_id`: bigint NOT NULL
- `run_attempt`: integer NOT NULL
- `head_sha`: text NULL
- `pr_title`: text NULL
- `verdict`: text NULL
- `blockers`: integer NULL
- `critical`, `warning`, `suggestion`: integer NULL
- `duration_ms`: integer NULL
- `tokens_in`, `tokens_out`: integer NULL
- `provider`, `model`: text NULL
- `agent_version`: integer NULL
- `runner_version`: text NULL
- `runner_digest`: text NULL
- `skill_versions`: jsonb NULL
- `verification`: text NULL
- `reason`: text NULL
- `ingested_at`: timestamptz NOT NULL default now()

Indexes on `ci_runs`:
- unique `ci_runs_ws_run_uq` on `(workspace_id, github_run_id)`;
- `ci_runs_ws_ran_at_idx` on `(workspace_id, ran_at)`;
- `ci_runs_agent_idx` on `(agent_id)`.

Existing columns and tables:
- The existing columns of both tables are kept. Nothing is dropped. `agent_runs` gets nothing from
  this spec.
- The NOT NULL columns without defaults are safe only because no code and no seed has ever written
  these tables. Check `select count(*)` = 0 on both tables in `devdigest` before migrating; the
  worktree databases are created from it.

**4. Server config.** File: `server/src/platform/config.ts`. Add the optional setting
`ciRunnerDistDir`, the runner build directory whose every file is exported (AC-17, AC-23):
- read from the env var `DEVDIGEST_RUNNER_DIST_DIR`;
- default `../agent-runner/dist`;
- resolved against the server's working directory, like `cloneDir` (`config.ts:125-127`).

It is not a secret.

**5. Server dependency.** Add `yaml` to `server/package.json` and `server/pnpm-lock.yaml`. Use the
same major version as `agent-runner/package.json:13` (`^2.6.1`). The user approved this dependency
(Q11).

**6. Module registry.** Add an entry `ci` in `server/src/modules/index.ts`, pointing to a stub
`server/src/modules/ci/routes.ts` (an empty Fastify plugin), so worktree B never edits the registry.

**7. Navigation.** In `client/src/vendor/ui/nav.ts`, add a section `GLOBAL` containing
`{ key: "ci-runs", label: "CI Runs", icon: "Workflow", href: "/ci-runs" }`. SPEC-06's multi-agent
entry goes into the same section.
- `client/messages/en/shell.json:28` already has the label `nav.ci-runs`.
- `client/src/components/app-shell/helpers.ts:38` already maps `/ci-runs`.
- Neither file changes.

**8. Not changed by the contracts-first commit for B:**
- `RunStatus` and `RunDetail` (`review-api.ts`);
- `platform.ts` and `observability.ts`;
- `client/src/lib/hooks/index.ts`.

**9. Runner: the minimal `CiResultArtifact` v2 update** (user decision: every package stays green
on `lab-L07` before the worktrees start). Files: `agent-runner/src/artifact.ts`, its tests, and the
smallest call-site change in `agent-runner/src/` that typecheck requires. After this item:
- the runner's artifact builder builds a result file from its inputs that validates against
  `CiResultArtifact` v2, with `schema_version` 2 (part of AC-68);
- the runner's tests cover a valid v2 file and the rejection of a file that lacks a provenance field
  (`repo_id`, `head_sha`, `run_id` or `run_attempt`);
- `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` passes, and the build directory
  holds `index.js`, its chunk file and `package.json`.

Everything else in the runner is worktree B's work (see "Parallel work with SPEC-06"), in particular
taking the provenance values from the real CI environment and event (AC-69, AC-70).
