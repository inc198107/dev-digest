# Plan: Smart Diff (homework L03)

Spec: `specs/smart-diff.md` (written in parallel by another agent; this plan references it and does not duplicate it).
Branch: `homework-L03`. Source of decisions: approved plan `L03-homework-plan.md` (H1-H5 accepted).

## Overview
The Files changed tab groups a PR's files by role (core, tests, wiring, docs, boilerplate) using a pure, path-only classifier
on the server, and shows review findings inline in the diff: a count of files-with-findings per group, a dot on a file card,
and a finding comment under the matching line. A toggle returns the original GitHub file order. No model call is made when the tab opens.

Decisions (approved):
- H1: findings shown = the latest review of each review agent. Reviews are listed newest first; take the first review per `agent_id` of kind `'review'`. Dismissed findings (`dismissed_at` not null) are not shown at all and are excluded from counters, dots and `finding_lines` (see C5). The identical rule is implemented on the server (`smart-diff/latest-reviews.ts`) and on the client (`DiffTab/helpers.ts`).
- H2: `e2e/README.md` classifies as `tests` (rule order decides; pinned in the table test).
- H3: scope = all of P1, P2, P3.
- H4: the fixture PR (`hw-L03-fixture`) is prepared and pushed by the user outside this plan.
- H5: tests = classifier table, pure `buildSmartDiff`, client "latest review per agent" helper.

## Requirements
Requirement IDs are the homework acceptance IDs.

P1 (block submission)
- P1.1 — Files changed shows five groups in the fixed order core, tests, wiring, docs, boilerplate; each header has a role label and a file count.
- P1.2 — a lock file (`pnpm-lock.yaml`) lands in boilerplate; docs and boilerplate groups are collapsed on open.
- P1.3 — after Run review, a group header shows the number of FILES with findings (2 files with 5 findings shows "● 2").
- P1.4 — a file card with findings shows a dot without a number, separate from the GitHub comments counter.
- P1.5 — under line `RIGHT:<start_line>` a comment with severity, title and explanation is rendered.
- P1.6 — the Original order toggle restores GitHub order and toggles back to Smart order.
- P1.7 — a PR with implementation description and 1-3 min demo video is open (delivery step owned by the user, outside the tasks).

P2
- P2.1 — role patterns and role order live in one constants file; a unit test checks the "path -> role" table including three contested cases.
- P2.2 — `GET /pulls/:id/smart-diff` response passes the `SmartDiff` contract; `SmartDiffRole` enum extended identically in both `brief.ts` copies.
- P2.3 — opening Smart Diff produces no model call in API logs; grouping works before the first review.
- P2.4 — a line with a finding has a coloured left bar and a severity caption (blocker / warning / suggestion).
- P2.5 — Accept / Dismiss inside the finding comment work and change the finding state.
- P2.6 — a finding whose line is not in the patch is shown as a separate block at the end of its file.
- P2.7 — finding comments are hidden by the same toggle as GitHub comments.
- P2.8 — PR description lists the subagents used and what plan-verifier found (delivery step owned by the user, outside the tasks).

P3
- P3.1 — the group header sticks to the top while scrolling.
- P3.2 — a finding comment collapses to one line.
- P3.3 — an empty state "no review run yet" replaces zero counters.
- P3.4 — counters and indicators update after Run review without a page reload.
- P3.5 — group names and captions come from `client/messages/en/prReview.json` -> `smartDiff` (incl. `testsLabel`, `docsLabel`).

## Architecture changes

### Contracts (both copies, identical; server canonical first)
- `server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`: `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])`. No other contract change (`SmartDiffFile.finding_lines` and `SmartDiffResponse` already exist). The contract changes first, then the code.

### Server (module `server/src/modules/reviews/`, new subfolder `smart-diff/`)
- `smart-diff/constants.ts`: `SMART_DIFF_ROLE_ORDER` (`['core','tests','wiring','docs','boilerplate']`) and `ROLE_RULES` (ordered list of `{ role, patterns }`, evaluated boilerplate, tests, wiring, docs). Single source of truth (P2.1).
- `smart-diff/classify.ts`: pure `classifyFile(path: string): SmartDiffRole`. No HTTP, no DB, no fs.
- `smart-diff/build.ts`: pure `buildSmartDiff(files, findings): SmartDiff`.
- `smart-diff/latest-reviews.ts`: pure `pickLatestReviewPerAgent(reviews)` implementing H1 for the server.
- `reviews/service.ts`: new method `smartDiff(workspaceId, prId)`: checks the workspace via `getPull`, then `getPrFiles`, then `reviewsForPull`, applies H1, calls `buildSmartDiff`. Never calls the model.
- `reviews/routes.ts`: `GET /pulls/:id/smart-diff` with `response: { 200: SmartDiffResponse }`, thin handler (context -> service), same error envelope as the other routes in the module.
- `reviews/repository.ts`: touched only if a new read is truly needed (existing `getPrFiles` and `reviewsForPull` should suffice). No migration, no schema change.

Classifier rule order, first match wins (case-insensitive, tested on the full POSIX path):
1. boilerplate: lock files (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `Cargo.lock`, `poetry.lock`, `Gemfile.lock`, `go.sum`, `*.lock`), `**/__snapshots__/**` or ending `.snap`, `dist/**`, `build/**`, `.next/`, `coverage/`, `node_modules/`, `*.min.js`, `*.min.css`, `*.map`, `*.generated.*`, `**/migrations/meta/**`.
2. tests: `*.test.ts(x)`, `*.it.test.ts`, `*.spec.ts`, `*.test.*`, `*.spec.*`, `**/__tests__/**`, `__mocks__/`, `**/test/**`, `**/tests/**`, `fixtures/`, and the whole `e2e/**` folder (including `e2e/README.md`).
3. wiring: barrels (`index.ts`, `index.tsx`, `index.js`), manifests and config (`package.json`, `tsconfig*.json`, `*.config.*` (any extension), `.eslintrc*`, `.prettierrc*`, `Dockerfile`, `docker-compose*.yml`, `.env*`, `pnpm-workspace.yaml`), CI (`.github/**`), tooling config (`.claude/**` including `.claude/skills/**`, `.vscode/`). `routes.ts` and `container.ts` are NOT special-cased (they classify as core).
4. docs: `**/*.md`, `*.mdx`, `docs/**`, `specs/`, `README*` (also without an extension), `LICENSE`, `CHANGELOG*`.
5. core: everything else (fallback).

Contested cases, pinned in the H-T2 table (rule order decides each):
- `__tests__/__snapshots__/x.snap` -> boilerplate (rule 1 beats rule 2).
- `.claude/skills/security/SKILL.md` -> wiring (rule 3 `.claude/` beats rule 4 `*.md`).
- `e2e/README.md` -> tests (rule 2 beats rule 4, per H2).
The H-T3 implementer may adjust individual patterns inside a rule but must not change the rule order, the three contested results, or any row of the H-T2 table: the table is the oracle.

`buildSmartDiff(files, findings)`:
- all five groups are always emitted in fixed role order (possibly with empty `files`), so the client can always show the five roles (P1.1).
- inside a group, files keep GitHub order (the input order of `getPrFiles`).
- `finding_lines` per file = sorted unique `start_line` of non-dismissed findings of that file (findings with a null `start_line` contribute none).
- `split_suggestion = { too_big: false, total_lines: sum(additions + deletions), proposed_splits: [] }`; `pseudocode_summary` omitted.

H1 server rule (`pickLatestReviewPerAgent`): input is the `reviewsForPull` output (newest first); keep the first review for each `agent_id` whose kind is `'review'`; flatten their findings; findings with status `dismissed` are dropped for `finding_lines` and counters.

### Client
Interface between H-T4 and H-T5, exported from `client/src/components/diff-viewer/index.ts`:
```ts
/** One annotation attached to a diff line. */
export interface DiffAnnotation {
  /** Line key in `keysForLine` format, e.g. "RIGHT:42". */
  key: string;
  /** Stable id (the finding id). */
  id: string;
  /** CSS colour of the left bar (from SEV tokens). */
  color: string;
  /** Short caption at the right of the line (already localized). */
  label: string;
  /** Card rendered under the line (or in the unmatched block). */
  render: () => React.ReactNode;
}
/** Annotation source injected by the route; keeps diff-viewer ignorant of findings. */
export interface DiffAnnotationsApi {
  forFile: (path: string) => DiffAnnotation[];
  /** False when the comments toggle is off: line bar, caption, card and unmatched block are hidden; the file-card dot stays (it is an indicator, like the group counter). */
  visible: boolean;
}
```
New optional props (all optional, so existing callers and the DiffViewer smoke test stay green):
- `DiffViewer`: `annotations?: DiffAnnotationsApi`, `defaultOpen?: (path: string) => boolean`; both resolved per file and forwarded to `FileCard`.
- `FileCard`: `annotations?: DiffAnnotation[]` (already resolved for its file), `annotationsVisible?: boolean`, `defaultOpen?: boolean` (initial open state; default keeps current behaviour). Shows a dot (no number, separate from the GitHub comments counter) next to the path when the file has annotations and `annotationsVisible` is true. Matches annotation keys to lines the way `partitionThreads` does (`keysForLine`, `RIGHT:<n>`); unmatched annotations render in one block at the end of the file (P2.6).
- `CodeLine`: `annotations?: DiffAnnotation[]`; draws a coloured left bar and the caption at the right, and calls `render()` under the line.
- `index.ts` adds `export type { DiffAnnotation, DiffAnnotationsApi }`.

Route side:
- `client/src/lib/hooks/reviews.ts`: `useSmartDiff(prId)` with key `["pr-smart-diff", prId]`; `useFindingAction` also invalidates `["pr-smart-diff", prId]` (keeps its reviews invalidation).
- `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/`: `DiffTab.tsx` (composition), `helpers.ts` (+ `helpers.test.ts`): `pickLatestReviewPerAgent` (same H1 rule as the server), `findingsToAnnotations`, severity mapping `CRITICAL -> blocker`, `WARNING -> warning`, `SUGGESTION -> suggestion` with colours from `SEV`; sub-component `RoleGroupHeader/` (placed at `client/src/app/repos/[repoId]/pulls/[number]/_components/RoleGroupHeader/`, route-level, not under `DiffTab/_components/`; sticky, label, "N files", "● M").
- `[number]/page.tsx`: after a finished run, also invalidate `["pr-smart-diff", prId]` next to the existing invalidations.
- `client/messages/en/prReview.json` -> `smartDiff`: add `testsLabel`, `docsLabel`, `originalOrder`, `smartOrder`, `filesWithFindings`, `noReviewYet`, and severity captions `blocker`, `warning`, `suggestion` (existing `coreLabel`, `wiringLabel`, `boilerplateLabel`, `filesCount` stay).
- Boundary: `components/diff-viewer` must not import `FindingCard` from `app/`; DiffTab passes the card through `DiffAnnotation.render`.

### Corrections (orchestrator)
- C1: `buildSmartDiff` always returns all five groups in fixed order, possibly with empty `files` (the spec is fixed accordingly).
- C2: `DiffAnnotationsApi.visible = false` hides the line bar, the caption, the card under the line and the unmatched block, but NOT the file-card dot (an indicator, like the group counter).
- C3: in DiffTab `showComments` starts as `true`, so finding comments are visible when the tab opens; the single toggle hides GitHub comments and finding comments together.
- C4: classifier patterns include every starter pattern from the homework (lists above); `*.config.*` replaces the narrower `*.config.{js,cjs,mjs,ts}` and `.env*` replaces `.env*.example`.
- C5: dismissed findings (`dismissed_at` not null) are not shown in the diff at all (no line comment, no unmatched block entry, no dot, not counted), consistent with server `finding_lines`; accepted findings stay visible with their Accepted tag. This replaces the earlier wording "dismissed ... cards still render".
- RoleGroupHeader lives at `client/src/app/repos/[repoId]/pulls/[number]/_components/RoleGroupHeader/` (route-level `_components`) instead of `DiffTab/_components/`.

### Migrations / do-not-touch
No DB change, no migration, no reviewer-core change, no lockfile change, no onion baseline change.

## Phased tasks

### Phase 1 (Wave 1)

#### H-T1 — Contract + i18n
- Action: extend `SmartDiffRole` to five roles in both `brief.ts` copies (identical); add the new `smartDiff` i18n keys listed above.
- Why: P2.2, P3.5, P1.1 (labels)
- Module: server (canonical contract) + client (copy, messages)
- Type: meta
- Skills to use: zod, typescript-expert, security
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `client/messages/en/prReview.json`
- Depends-on: none
- Known gotchas: client/INSIGHTS: mirror every shared change in both copies, `check-shared-parity.mjs` fails on drift; import only types from `@devdigest/shared` in client code. Do not touch `server/.shared-parity-known.json`.
- Acceptance: `node .claude/skills/onion-architecture/scripts/check-shared-parity.mjs` reports no new drift; `cd server && pnpm exec tsc --noEmit` and `cd client && pnpm typecheck` pass; `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` prints nothing; `prReview.json` parses as JSON (`node -e "JSON.parse(require('fs').readFileSync('client/messages/en/prReview.json','utf8'))"`) and contains every new key.

#### H-T2 — Classifier table test (written FIRST, before H-T3)
- Action: create `server/test/smart-diff-classify.test.ts` (hermetic Vitest, `it.each` table `path -> role`): at least two rows per role and per pattern group of every rule in the order above; the three contested cases (`__tests__/__snapshots__/x.snap` -> boilerplate, `.claude/skills/security/SKILL.md` -> wiring, `e2e/README.md` -> tests); `pnpm-lock.yaml` -> boilerplate; core fallback (`server/src/modules/reviews/service.ts` -> core); assertions that `SMART_DIFF_ROLE_ORDER` is `core, tests, wiring, docs, boilerplate`. It imports `classifyFile` from `../src/modules/reviews/smart-diff/classify` and the constants from `../src/modules/reviews/smart-diff/constants`. It is expected to FAIL until H-T3 lands; this task does not create those modules.
- Why: P2.1, P1.2
- Module: server
- Type: test
- Skills to use: typescript-expert, security (Vitest conventions per `TESTING.md`)
- Owned paths: `server/test/smart-diff-classify.test.ts`
- Depends-on: none (must exist in the working tree before H-T3 starts)
- Known gotchas: server tests stay hermetic: the file name must NOT end in `.it.test.ts`; `noUncheckedIndexedAccess` is on.
- Acceptance: `cd server && pnpm exec vitest run test/smart-diff-classify.test.ts` fails before H-T3 only on the missing-module import, and after H-T3 passes with every row green.

### Phase 2 (Wave 2)

#### H-T3 — Server: classifier, builder, route
- Action: implement `smart-diff/{constants,classify,build,latest-reviews}.ts`, `service.smartDiff` and `GET /pulls/:id/smart-diff` as described in Architecture. Make `server/test/smart-diff-classify.test.ts` pass WITHOUT editing it. Add the pure unit test `server/test/smart-diff-build.test.ts` (group order, GitHub order inside a group, dismissed excluded from `finding_lines`, latest-review-per-agent rule, `total_lines`, empty groups present, `SmartDiff.safeParse` of the result succeeds).
- Why: P1.1, P1.2, P1.3 (server side via `finding_lines`), P2.1, P2.2, P2.3
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, zod, typescript-expert, security
- Owned paths: `server/src/modules/reviews/smart-diff/constants.ts`, `server/src/modules/reviews/smart-diff/classify.ts`, `server/src/modules/reviews/smart-diff/build.ts`, `server/src/modules/reviews/smart-diff/latest-reviews.ts`, `server/src/modules/reviews/service.ts`, `server/src/modules/reviews/routes.ts`, `server/src/modules/reviews/repository.ts` (only if needed), `server/test/smart-diff-build.test.ts`
- Depends-on: H-T1 (contract), H-T2 (table test exists)
- Known gotchas (server/INSIGHTS): `pr_files` is filled only by `GET /pulls/:id`, not by polling, so an empty `getPrFiles` must yield empty groups rather than an error; add the `response` schema only after checking every returned value satisfies it (fastify-type-provider-zod serializer: enums, `.int()`, nullish); use `safeParse` + plain `Error`/`AppError`, never `Schema.parse()` on stored data (the error handler maps ZodError to 422); the facade `repository.ts` re-declares types, edit both places if a signature changes; keep reads of reviews/findings inside the reviews module; with pnpm v11 call `./node_modules/.bin/<tool>` when piping output; the classifier must stay pure (reused as a pre-prompt filter later); paths are untrusted, so use plain string/`endsWith`/anchored simple patterns, no backtracking-prone regexes.
- Acceptance: `cd server && pnpm exec vitest run test/smart-diff-classify.test.ts test/smart-diff-build.test.ts` green; `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` green; `cd server && pnpm exec tsc --noEmit` clean; `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh` reports no new violations; with the API running, `curl -s http://localhost:3001/pulls/<id>/smart-diff` returns HTTP 200 with five groups in order, and the API log shows no model/OpenRouter request for that call.

#### H-T4 — diff-viewer: generic annotations API
- Action: add `DiffAnnotation` / `DiffAnnotationsApi` and the optional props described above to `DiffViewer`, `FileCard`, `CodeLine`; key-to-line matching via `keysForLine` like `partitionThreads`; dot on FileCard; unmatched block at the end of the file; `defaultOpen`. Add `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` (annotation under the right line, dot present, unmatched block, `visible: false` hides the bar, caption, card and unmatched block but the dot stays, `defaultOpen={false}` renders collapsed). Behaviour without the new props is unchanged.
- Why: P1.4, P1.5, P2.4, P2.6, P2.7
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/components/diff-viewer/index.ts`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.test.tsx`, `client/src/components/diff-viewer/CodeLine/CodeLine.tsx`, `client/src/components/diff-viewer/comments.ts` (only if a shared key helper is extracted), `client/src/components/diff-viewer/styles.ts` (only if needed)
- Depends-on: none (independent of H-T3; runs in parallel)
- Known gotchas (client/INSIGHTS): `components/` must not import from `app/` (FindingCard arrives via `render`); `import type` only from `@devdigest/shared`; no hard-coded strings (captions arrive localized); severity labels in tests are queried by DOM text (uppercase is CSS); use tokens, not inline hex; keep new props optional.
- Acceptance: `cd client && pnpm test` green (existing DiffViewer smoke test unchanged, new FileCard test included); `cd client && pnpm typecheck` clean; `grep -rn "from \"@/app\|from \"../../app\|/app/" client/src/components/diff-viewer` finds no import from `app/`.

### Phase 3 (Wave 3)

#### H-T5 — DiffTab (route)
- Action: `useSmartDiff`; groups in smart order with sticky role headers (label, "N files", "● M" where M = number of files with non-dismissed latest-review findings), docs and boilerplate collapsed on open via `defaultOpen`; Smart / Original order toggle (Original = flat GitHub order, no grouping); findings via `usePrReviews` + the H1 client rule -> `DiffAnnotationsApi` (CRITICAL -> blocker, WARNING -> warning, SUGGESTION -> suggestion, colours from `SEV`); `render` = `FindingCard` (expanded by default, collapsible to one line) with Accept/Dismiss through `useFindingAction` (invalidates reviews and smart-diff); `annotations.visible` bound to the existing `commenting.showComments` toggle (initial value `true`: finding comments are visible when the tab opens; the single toggle hides GitHub comments and finding comments together); empty state "no review run yet" when there is no review instead of zero counters; `page.tsx` invalidates `["pr-smart-diff", prId]` when a run finishes; all strings via next-intl `prReview.smartDiff`. Add `DiffTab/helpers.test.ts` (latest review per agent, dismissed excluded from counts and from the diff, severity mapping, 2 files / 5 findings -> 2) and `DiffTab/DiffTab.test.tsx` (five groups in order with labels, docs/boilerplate collapsed, toggle switches order, empty state).
- Why: P1.1, P1.2, P1.3, P1.4, P1.5, P1.6, P2.4, P2.5, P2.7, P3.1, P3.2, P3.3, P3.4, P3.5
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/` (all files, including new `helpers.ts`, `helpers.test.ts`, `DiffTab.test.tsx`, `_components/RoleGroupHeader/`), `client/src/lib/hooks/reviews.ts`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`
- Depends-on: H-T1 (i18n + enum), H-T3 (route shape; mocked in tests), H-T4 (annotations API)
- Known gotchas (client/INSIGHTS): the key `["pr-smart-diff", prId]` must be invalidated by finding actions and by run completion (extend `useFindingAction`, do not duplicate it); import only types from `@devdigest/shared`; severity labels in tests are DOM text, uppercase is CSS only; keep `page.tsx` thin (only the one invalidation is added); no hard-coded strings; the client H1 helper must behave identically to the server rule (same fixtures as `smart-diff-build.test.ts`).
- Acceptance: `cd client && pnpm test` green (helpers + DiffTab tests included); `cd client && pnpm typecheck` clean; manual on the fixture PR: five labelled groups with counts, docs and boilerplate collapsed, `pnpm-lock.yaml` inside boilerplate, after Run review "● N" on the core group header and a dot on the file card without reload, the finding comment under the right line, Original order and back work, the comments toggle also hides finding comments.

## Parallel waves
- Wave 1: H-T1 (contract + i18n) and H-T2 (classifier table test, written first). Owned paths do not overlap.
- Wave 2 (after Wave 1): H-T3 (server) and H-T4 (diff-viewer generic API). Disjoint: `server/**` vs `client/src/components/diff-viewer/**`. H-T3 must make H-T2's test pass.
- Wave 3 (after Wave 2): H-T5 (DiffTab, hooks, page.tsx).

DAG: H-T1 -> H-T3, H-T5; H-T2 -> H-T3; H-T3 -> H-T5; H-T4 -> H-T5. No cycles.

## Testing
- Server hermetic unit: `smart-diff-classify.test.ts` (table, H-T2), `smart-diff-build.test.ts` (H-T3).
- Client: `FileCard.test.tsx` (H-T4), `helpers.test.ts` + `DiffTab.test.tsx` (H-T5); the existing DiffViewer smoke test stays green.
- Gates before the PR: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'`, `cd server && pnpm exec tsc --noEmit`, `cd client && pnpm test && pnpm typecheck`, `cd reviewer-core && npm test && npm run typecheck` (unchanged, regression check), onion boundary check with no new violations.
- Manual (fixture PR, user-driven): the video scenario from `L03-homework-plan.md`; API log has no model call when the tab opens (P2.3).

## Risks
- `pr_files` may be empty for a freshly polled PR (see server/INSIGHTS): the route returns empty groups; the client falls back to its own file list for Original order.
- Server and client H1 implementations may drift: both are covered by tests on the same fixtures.
- Classifier edge cases (e.g. `*.d.ts`, `routes.ts`): the H-T2 table is the oracle; further patterns are out of scope.
- The fixture PR must yield a real finding in a core file (stronger model); outside this plan.
- Out of scope, noticed: two review agents may report duplicate findings; H1 takes one latest review per agent with no dedup.

## Success criteria
- P1.1-P1.6 observable on the fixture PR; P1.7 and P2.8 satisfied by the user's PR.
- P2.1-P2.7 and P3.1-P3.5 verified by tests or the manual scenario above.
- Server unit, client tests, typechecks and the onion check are green with no new violations; both `brief.ts` copies identical; no model call from the new route.

## Red-flags check
- [x] Every R maps to >=1 task (P1.7 and P2.8 are delivery steps owned by the user, stated explicitly)
- [x] Dependencies form a DAG
- [x] No overlapping owned paths inside a wave
- [x] Every Acceptance is measurable
- [x] No task touches a do-not-touch path
