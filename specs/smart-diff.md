# Smart Diff

**Status:** in progress
**Milestone:** L03 homework
**Modules touched:** server · client

## Goal
The Files changed tab groups a PR's files by role (core, tests, wiring, docs, boilerplate) so a
reviewer reads the important code first, and shows review findings inline: a per-group count of
files with findings, a dot on the file card and the finding itself under its line. The grouping
is a pure function of file paths and never calls a model.

## Scope
- In:
  - `GET /pulls/:id/smart-diff` returning the existing `SmartDiff` shape, built from `pr_files`
    and the stored findings;
  - a pure path classifier (`classifyFile`) with all patterns and the role order in one constants
    file;
  - role groups on Files changed: label, file count, "● N" files with findings, sticky header,
    docs and boilerplate collapsed on open;
  - a dot on a file card, a finding comment under `RIGHT:<start_line>` (severity stripe and label,
    Accept / Dismiss, collapsible), findings outside the patch in an end-of-file block;
  - the Smart / Original order toggle, the "no review yet" empty state, refresh after Run review;
  - the finding comments follow the existing Hide / Show comments toggle.
- Out:
  - `pseudocode_summary` and real split suggestions: only the minimal `split_suggestion`
    (`too_big: false`, `proposed_splits: []`);
  - any model call, background job or new table;
  - the Agent runs tab (unchanged).

## Contract changes
- `@devdigest/shared` (server + client copies, identical): `SmartDiffRole` in
  `contracts/brief.ts` grows from 3 to 5 values: `['core', 'tests', 'wiring', 'docs',
  'boilerplate']`. `SmartDiff` and `SmartDiffResponse` (`review-api.ts`) are otherwise unchanged.
- DB: none, no migration. Data comes from `pr_files` and the existing review / finding tables.
- Routes (module `reviews`):

  | Route | What it does |
  |---|---|
  | `GET /pulls/:id/smart-diff` | `SmartDiffResponse`; 404 when the PR is not in the workspace |

- i18n: new keys in `client/messages/en/prReview.json` → `smartDiff`: `testsLabel`,
  `docsLabel`, `originalOrder`, `smartOrder`, `filesWithFindings`, `noReviewYet` and severity
  labels (`blocker`, `warning`, `suggestion`). Existing `coreLabel`, `wiringLabel`,
  `boilerplateLabel`, `filesCount` stay.

## Behaviour
- **Classifier.** `classifyFile(path): SmartDiffRole`, first matching rule wins, in this order
  (patterns and order live in `reviews/smart-diff/constants.ts`):
  1. **boilerplate**: lock files (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`,
     `*.lock`), `*.snap`, `**/__snapshots__/**`, generated and vendored output
     (`dist/**`, `build/**`, `*.min.js`, `*.generated.*`), migration snapshot metadata
     (`**/migrations/meta/`);
  2. **tests**: `*.test.ts(x)`, `*.it.test.ts`, `*.spec.ts`, `*.test.*`, `*.spec.*`, anything under
     `**/test/**`, `**/tests/**`, `**/__tests__/**`, `e2e/**`;
  3. **wiring**: config and glue: `package.json`, `tsconfig*.json`, `*.config.*` (any extension),
     `.eslintrc*`, `.env*`, dotfiles, `.github/**`, `.claude/**`, `scripts/`, Dockerfile,
     `docker-compose*.yml`, `index.ts` / `index.js` barrels;
  4. **docs**: `**/*.md`, `*.mdx`, anything under `docs/**`, `README*` (also without an
     extension), `CHANGELOG*`, `LICENSE`;
  5. **core**: everything else.
- **Contested cases** (all in the unit table):
  - `__tests__/__snapshots__/x.snap` → boilerplate (boilerplate is checked before tests);
  - `.claude/skills/security/SKILL.md` → wiring (wiring is checked before docs, so agent and
    skill definitions are not "documentation");
  - `e2e/README.md` → tests (decision H2: tests are checked before docs, `e2e/` is a test tree).
- **Groups.** Always in the fixed order core → tests → wiring → docs → boilerplate; `buildSmartDiff` always
  returns all five groups, possibly with empty `files`. Inside a group files keep the GitHub order (the `pr_files` order). Each file
  carries path, additions, deletions and role.
- **Findings source (H1).** The latest review of each agent (the first per `agent_id` in the
  newest-first `reviewsForPull` list); the same rule on the server and in the client helper.
  Dismissed findings (`dismissed_at` not null) are not shown in the diff at all: no line comment,
  no end-of-file block entry, no dot, not counted, consistent with `finding_lines`. Accepted
  findings stay visible with their Accepted tag.
- **Counters.** A group's "● N" is the number of files with at least one non-dismissed finding
  (2 files with 5 findings → "● 2"), not the number of findings. The dot on a file card has no
  number and is separate from the GitHub comment counter.
- **`finding_lines`.** Built from `start_line` of non-dismissed findings, keyed per file path.
- **Findings in the diff.** A finding renders under the line whose key is `RIGHT:<start_line>`
  (same keys as `partitionThreads`): colored stripe, severity label (CRITICAL → blocker,
  WARNING → warning, SUGGESTION → suggestion, colors from `SEV`), title, explanation, Accept /
  Dismiss through `useFindingAction`, collapsible to one line. A finding whose line is not in
  the patch goes to a block at the end of its file. A finding for a file that is not in the PR is
  not rendered in the diff.
- **`split_suggestion`.** `{ too_big: false, total_lines: Σ(additions + deletions),
  proposed_splits: [] }`; no logic beyond the sum.
- **Collapsing and header.** Docs and boilerplate groups are collapsed on open, the other three
  expanded; the group header is sticky while scrolling.
- **Original order.** The toggle shows the flat GitHub order (no groups) and back; findings and
  dots stay. The choice is not persisted.
- **Hide / Show comments.** The existing toggle hides finding comments and GitHub comments
  together; dots and counters stay. In DiffTab the toggle starts in the shown state
  (`showComments` initial value `true`), so finding comments are visible when the tab opens.
  `DiffAnnotationsApi.visible = false` hides the line bar, the caption, the card under the line
  and the unmatched block, but not the file-card dot.
- **Empty state.** With no review for the PR the tab shows a "no review yet" note instead of
  zero counters; grouping still works.
- **Refresh.** When Run review finishes, `["pr-smart-diff", prId]` is invalidated next to the
  existing invalidations; Accept / Dismiss invalidate reviews and smart-diff. No page reload.
- **Edge cases.** No `pr_files` yet → empty `groups`, `files`, `total_lines: 0`, and the tab
  shows its existing empty state; a file with a `null` patch is listed and classified but has
  no lines to annotate (its findings go to the end-of-file block); a PR from another workspace
  → 404 (`getPull` check). Opening the tab reads only the database: no LLM call.

## Acceptance criteria
P1 blocks the hand-in and must be visible in the demo video; P2 and P3 do not block.

**P1**
- [ ] P1.1 Files changed shows five groups core → tests → wiring → docs → boilerplate, each with
      a role label and a file count.
- [ ] P1.2 A lock file lands in boilerplate; docs and boilerplate are collapsed on open.
- [ ] P1.3 After Run review the group header shows the number of files with findings
      (2 files, 5 findings → "● 2").
- [ ] P1.4 A file card with findings has a dot without a number, separate from the GitHub
      comment counter.
- [ ] P1.5 Under the line `RIGHT:start_line` a comment shows severity, title and explanation.
- [ ] P1.6 The Original order toggle restores the GitHub order and switches back.
- [ ] P1.7 A PR with the implementation description and a 1–3 min demo video is open.

**P2**
- [ ] P2.1 Patterns and role order live in one constants file; a unit test checks a "path →
      role" table including the three contested cases.
- [ ] P2.2 The route response passes the `SmartDiff` contract; the enum is extended in both
      copies of `brief.ts`.
- [ ] P2.3 Opening Smart Diff adds no model call to the API log; grouping works before the first
      review.
- [ ] P2.4 A finding line has a colored stripe and a severity label (blocker / warning /
      suggestion).
- [ ] P2.5 Accept / Dismiss in the comment work and change the finding's state.
- [ ] P2.6 A finding whose line is not in the patch shows in a block at the end of the file.
- [ ] P2.7 Finding comments hide with the same toggle as GitHub comments.
- [ ] P2.8 The PR description lists the subagents used and what plan-verifier checked.

**P3**
- [ ] P3.1 The group header sticks to the top while scrolling.
- [ ] P3.2 A finding comment collapses to a single line.
- [ ] P3.3 An empty state "no review yet" replaces zero counters.
- [ ] P3.4 Counters and indicators update after Run review without a reload.
- [ ] P3.5 Group names and labels come from `client/messages/en/prReview.json` → `smartDiff`
      (including `testsLabel`, `docsLabel`).

- [ ] Tests: server-unit (`server/test/smart-diff-classify.test.ts` path → role table;
      `buildSmartDiff`: group order, GitHub order inside a group, `finding_lines`, dismissed
      excluded, `split_suggestion`), client (helper "latest review per agent"; DiffViewer smoke
      test without the new props stays green).

## Decisions
- H1: findings come from the latest review of each agent; dismissed are not shown in the diff and
  are excluded from counters, dots and `finding_lines` (see C5). A "last batch" rule was rejected (the client has no
  batch id).
- H2: `e2e/README.md` → tests, by rule order (tests before docs).
- H3: scope is all of P1, P2 and P3.
- H4: a separate small fixture PR (new server dependency, a buggy core change, a test, a config
  change) is opened by the user with the gate waived; it is not merged.
- H5: tests are the classifier table, the pure `buildSmartDiff` and the client helper.

## Open questions
- none (decisions H1–H5 approved 2026-11-29, plan: `L03-homework-plan.md`).
