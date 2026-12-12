# Spec: Eval Pipeline
Spec ID: SPEC-05
Status: implemented
Supersedes: none

Revision 2026-12-12: the user's decisions on implementation-planner issues S1–S7.
- S1: a case's last result comes from the latest run that executed the case (AC-26, AC-27, AC-52).
- S2: Compare uses only cases scored in both runs, and adds a "not comparable" list (AC-117, AC-122,
  new AC-151).
- S3: the meaning of "cases passed p / s" and its delta (AC-33, AC-110, AC-125, AC-128).
- S4: server-side 422 for an undecided finding (new AC-148).
- S5: 404 and a toast when the review's agent no longer exists (new AC-149, AC-150; AC-141 adjusted).
- S6: the cost hint uses eval runs only (AC-53).
- S7: the dashboard contracts are rebuilt (Contracts).

## Problem and user
The author of a reviewer agent changes its system prompt, model or linked skills and cannot tell
whether the agent got better or worse. Today the only check is to re-run reviews on live PRs and read
the findings by eye. Live PRs change, and so do repo-intel, PR intent and project context, so two runs
are never comparable. The accept and dismiss decisions on findings are stored
(`server/src/db/schema/reviews.ts:44-45`) and were kept as "the dataset later milestones build on
(eval cases from accept/dismiss …)" (`server/src/modules/reviews/findings.ts:7-9`). Nothing uses them
yet. The eval tables are reserved and empty (`server/src/db/schema/eval.ts:7-35`). The agent version
does not change when skills are linked, unlinked or edited (`server/src/modules/agents/service.ts:151-187`,
`server/src/db/schema/skills.ts:20`), so a version number cannot say which configuration produced a
result. The author needs a fixed regression set, built from real decisions, which can be run again
after every change. The runs must be scored mechanically and be comparable, and each one must record
the configuration and dataset it used.

## Goals / Non-goals
- Goal: turn an accepted finding into a `must_find` eval case and a dismissed finding into a draft
  `must_not_flag` case. The case freezes the stored PR diff and the PR metadata. Groups A, B.
- Goal: view and edit a case's expectation, which has location, category and must-mention terms.
  Group B.
- Goal: run an agent on a frozen set of active cases in the background, with progress, cancel and a
  limit on cost. Group C.
- Goal: mechanical scoring in code: recall, precision, grounding pass rate (citation accuracy),
  invalid citations, near-misses and unlabelled findings. There is no model call in the scorer.
  Group D.
- Goal: a manual review of matches. It produces a separate "reviewed" metric and offers to fix the
  case. Mechanical metrics never change. Group E.
- Goal: run history and a comparison of two runs: metric deltas over shared cases, dataset marker,
  config diff and per-case flips. Group F.
- Goal: every run shows its model, agent version, config hash, dataset version and cost. Groups C, F,
  G.
- Goal: an Eval Dashboard in the sidebar, with an overview across agents and a page per agent with
  trends. Group G.
- Non-goal: LLM-as-judge for matching. The base match is anchored to file and lines and computed in
  code.
- Non-goal: scoring explanation quality. If it is ever added, it is a separate metric and is never part
  of mechanical recall or precision.
- Non-goal: eval cases owned by skills. `owner_kind = 'skill'` stays in the schema and is not used.
- Non-goal: a manual "New eval case" without a source finding, the Files tab, the "Linked issue"
  field, "Run on save", "Promote vN", the 30-day filter, the alert banner (`EvalDashboard.alert` stays
  `null`) and "Run all agents".
- Non-goal: running a past agent version. A run always uses the agent's current configuration.
- Non-goal: giving the model repo-intel context, PR intent or project-context documents during an eval
  run (see "Known limitations").
- Non-goal: editing a case's frozen diff or PR metadata, or changing a case's type after creation.
- Non-goal: syncing a case with its source finding after creation. A later re-decision does not change
  the case.
- Non-goal: a reviewed (manual) case pass status. Case pass and fail stay mechanical.
- Non-goal: an MCP tool, an e2e flow and seed data for evals.
- Non-goal: changing the grounding gate, `INJECTION_GUARD`, the score formula or the agent
  version-bump rules.

## User stories
- As an agent author, I want to turn findings I accepted or dismissed into eval cases, so that my real
  decisions become a regression set.
- As an agent author, after I change the prompt, model or skills, I want to run the same frozen cases
  and see recall, precision and invalid citations, so that I know whether the change helped.
- As an agent author, I want to compare two runs, see what changed in the configuration and which cases
  flipped, so that I can explain a regression.
- As an agent author, I want to correct a mechanical match that is obviously wrong without changing the
  reproducible metric, and to fix the case so the next run scores it right.

## Acceptance criteria (EARS)
**A. Eval cases from findings (PR page)**
- AC-1 (Optional feature): WHERE a finding belongs to a review that has an agent, the expanded
  FindingCard shall show a "Turn into eval case" action next to Accept and Dismiss.
- AC-2 (Unwanted behaviour): IF the finding's review has no agent (`ReviewRecord.agent_id` is null),
  THEN the FindingCard shall not show the "Turn into eval case" action.
- AC-3 (State-driven): WHILE a finding is neither accepted nor dismissed, the FindingCard shall render
  the "Turn into eval case" action disabled, with a tooltip and accessible description saying the finding
  must be accepted or dismissed first.
- AC-4 (Event-driven): WHEN the user activates "Turn into eval case" on an accepted finding, the API
  shall create an active `must_find` case owned by the finding's agent.
- AC-5 (Event-driven): WHEN a case is created from an accepted finding, the PR page shall show a toast
  "Eval case created" with the actions Open and Undo.
- AC-6 (Event-driven): WHEN the user activates "Turn into eval case" on a dismissed finding, the API
  shall create a draft `must_not_flag` case owned by the finding's agent.
- AC-7 (Event-driven): WHEN a draft case is created from a dismissed finding, the PR page shall open the
  case editor for that case, showing the Confirm action.
- AC-8 (Ubiquitous): Case creation shall freeze in the case the unified diff assembled from the PR's
  stored changed-file patches at the moment of creation, together with the PR's title, body, number,
  repository full name and head SHA.
- AC-9 (Ubiquitous): Case creation shall store one expectation holding the finding's file, start line,
  end line, category, severity and title.
- AC-10 (Ubiquitous): Case creation shall pre-fill the expectation's `must_mention` list with every
  inline code span (text between a pair of single backticks) found in the finding's title, rationale and
  suggestion. Each span is trimmed, empty spans are skipped, duplicates are removed case-insensitively,
  and spans keep their order of first appearance.
- AC-11 (Ubiquitous): Case creation shall set the case name to the finding's title; the name is
  editable later in the case editor.
- AC-12 (Unwanted behaviour): IF the PR's stored diff is empty (for example seeded PR #482), THEN the
  create route shall answer 422 `validation_error` without creating a case.
- AC-13 (Unwanted behaviour): IF the finding's file is not in the stored diff, or its line range does not
  touch any new-side hunk line of that file, THEN the create route shall answer 422 `validation_error`
  without creating a case.
- AC-14 (Unwanted behaviour): IF a case created from the same finding already exists, THEN the create
  route shall answer 409 `conflict` carrying the existing case id, without creating a second case.
- AC-15 (State-driven): WHILE a create request for a finding is in flight, the FindingCard shall keep the
  "Turn into eval case" action disabled.
- AC-16 (State-driven): WHILE a case created from the finding exists, the FindingCard shall show
  "In eval set" in place of the action, as a link to that case.
- AC-17 (Event-driven): WHEN the user activates Open in the toast or the "In eval set" link, the client
  shall navigate to `/agents/<agentId>?tab=evals&case=<caseId>`.
- AC-18 (Event-driven): WHEN the user activates Undo in the toast, the API shall delete the created case.
- AC-19 (Event-driven): WHEN the case created from a finding is deleted, the FindingCard shall show the
  "Turn into eval case" action again.
- AC-20 (Ubiquitous): Case creation shall leave the finding's accepted and dismissed state, its review
  and the PR's data unchanged.
- AC-21 (Ubiquitous): The findings returned for a PR shall carry, for each finding, the id of the eval
  case created from it, or null.
- AC-148 (Unwanted behaviour): IF the finding is neither accepted nor dismissed, THEN the create route
  shall answer 422 `validation_error` without creating a case. This is a server-side check in addition
  to the client block of AC-3.
- AC-149 (Unwanted behaviour): IF the agent named by the finding's review no longer exists, THEN the
  create route shall answer 404 `not_found` without creating a case. `reviews.agent_id` has no foreign
  key (`server/src/db/schema/reviews.ts:17`). AC-1 visibility still depends only on the review having
  an agent id.
- AC-150 (Event-driven): WHEN the create route answers 404 `not_found`, the PR page shall show an error
  toast with the envelope message.

**B. Evals tab and case editor**
- AC-22 (Ubiquitous): The Agent editor shall have an "Evals" tab after Context, selected by `?tab=evals`.
- AC-23 (Ubiquitous): The Evals tab shall list all draft and active cases of the agent, newest first by
  creation time, ties broken by case id.
- AC-24 (Ubiquitous): Each case row shall show the case name and its type label: "must find" or
  "must not flag".
- AC-25 (Ubiquitous): Each case row shall show the category and severity of the first expectation,
  followed by "+N" when the case has N more expectations.
- AC-26 (Ubiquitous): Each case row shall show the case's last result as an icon plus a text label: one
  of "passed", "failed", "error", "draft" or "never run". The last result is the case's result in the
  most recently started run that executed the case: it was scored as passed or failed, or ended as
  `error`. A run that included the case but stopped before reaching it (cancelled, interrupted or
  failed) does not change the last result. "never run" is shown only when no run has executed the case.
- AC-27 (Ubiquitous): Each case row with a last result (AC-26) shall show a summary line. For
  `must_find` it is "expected N, matched M". For `must_not_flag` it is "N location(s), flagged V". A
  near-miss count is added when it is above zero.
- AC-28 (Ubiquitous): Each case row shall show Run, Edit and Delete as always-visible buttons, each with
  an accessible name that includes the case name.
- AC-29 (Event-driven): WHEN the user confirms Delete in the confirm dialog, the API shall delete the
  case.
- AC-30 (State-driven): WHILE the agent has no cases, the Evals tab shall show an empty state saying that
  cases are created from accepted or dismissed findings on a PR page.
- AC-31 (State-driven): WHILE the case list is loading, the Evals tab shall show a loading state.
- AC-32 (Unwanted behaviour): IF the case list request fails, THEN the Evals tab shall show an inline
  error with a Retry action.
- AC-33 (Ubiquitous): The Evals tab shall show the headline run's metrics:
  - Recall, Precision and Citation accuracy (grounding pass rate);
  - cases passed "p / s", where s is the number of cases of the run with a scored result (passed or
    failed) and p is the number passed;
  - the run's error count, shown separately;
  - invalid citations.

  Recall, Precision and Citation accuracy each show a delta in percentage points against the previous
  headline run. Cases passed shows the change of its pass rate p / s in percentage points.

  The headline run is the most recent run with status `done`, whatever number of cases it ran (a
  single-case run included). Cancelled, interrupted and failed runs never drive the KPI cards, deltas,
  trend or the dashboard's "last run".
- AC-34 (State-driven): WHILE the agent has no headline run, the Evals tab metrics shall show "—" and
  the text "No eval runs yet".
- AC-35 (Ubiquitous): The Evals tab shall show the note "Scoring is mechanical: same file, overlapping
  lines, same category, and a must-mention term when set. No model call in the scorer."
- AC-36 (Ubiquitous): The Evals tab shall have a "View full dashboard" link to `/eval/agents/<agentId>`.
- AC-37 (Event-driven): WHEN the user activates Edit on a case row, or opens a URL with
  `?tab=evals&case=<caseId>`, the Evals tab shall open the case editor modal for that case.
- AC-38 (Unwanted behaviour): IF the `case` query parameter names a case that is unknown or belongs to
  another agent, THEN the Evals tab shall show the case list with an inline "Eval case not found"
  message.
- AC-39 (Ubiquitous): The case editor shall show Name, Notes and Expected output (JSON) as editable
  fields, and the case type as a read-only label.
- AC-40 (Ubiquitous): The case editor shall show the frozen input as read-only Diff and PR meta tabs.
  PR meta holds number, repository, title, body and head SHA.
- AC-41 (State-driven): WHILE the Expected output text is not valid JSON, the case editor shall show
  "invalid JSON" and keep Save disabled.
- AC-42 (State-driven): WHILE the Expected output text is valid JSON, the case editor shall show
  "valid JSON".
- AC-43 (Event-driven): WHEN the user activates "Finding skeleton", the case editor shall append to the
  Expected output an expectation template with `file`, `start_line`, `end_line`, `category` and an empty
  `must_mention` list.
- AC-44 (Unwanted behaviour): IF a saved Expected output does not satisfy the expectation schema, THEN
  the update route shall answer 422 `validation_error` with a message naming the position of the failing
  expectation. The schema requires: 1 or more expectations; `file` non-empty; `start_line` an integer
  ≥ 1; `end_line` an integer ≥ `start_line` (when omitted it equals `start_line`); `category` one of
  bug, security, perf, style, test; `must_mention` a list of non-empty strings; `severity` optional, one
  of CRITICAL, WARNING, SUGGESTION; `title` an optional string.
- AC-45 (Unwanted behaviour): IF a saved expectation's file is not in the case's frozen diff, or its line
  range does not touch any new-side hunk line of that file, THEN the update route shall answer 422
  `validation_error`.
- AC-46 (Unwanted behaviour): IF the saved name is empty, THEN the update route shall answer 422
  `validation_error`.
- AC-47 (Event-driven): WHEN Save succeeds, the case list shall show the saved values.
- AC-48 (State-driven): WHILE the case is a draft, the case editor shall show a banner "Negative case ·
  seeded from a dismissed finding" and a Confirm action.
- AC-49 (Event-driven): WHEN the user activates Confirm on a draft whose content is valid, the API shall
  set the case status to active.
- AC-50 (State-driven): WHILE a case is a draft, the case's Run button and the editor's "Run case"
  action shall be disabled, with the hint "Confirm the draft first".
- AC-51 (State-driven): WHILE the case editor has unsaved changes, the "Run case" action shall be
  disabled, with the hint "Save first".
- AC-52 (Ubiquitous): The case editor shall show the case's last result (AC-26): status, expected and
  matched counts, near-miss count, duration and cost.

**C. Eval runs: start, execution, lifecycle**
- AC-53 (Event-driven): WHEN the user activates "Run all evals" in the Evals tab or "Run eval" on the
  agent's dashboard page, the client shall show a confirm dialog. The dialog shows the number of active
  cases and the text "at least N LLM calls" (N = that number). It also shows the cost of this agent's
  most recently started eval run whose cost is known. Review runs (`agent_runs`) are never used for this
  hint. When no eval run of the agent has a known cost, the dialog omits the cost part.
- AC-54 (Event-driven): WHEN the user confirms the run dialog, the client shall send
  `POST /agents/:id/eval-runs` without case ids.
- AC-55 (Event-driven): WHEN the user activates Run on a case row or "Run case" in the editor, the client
  shall send `POST /agents/:id/eval-runs` with that one case id.
- AC-56 (Event-driven): WHEN the start route accepts a request, it shall answer 202 with the new run in
  status `running` before any case is executed.
- AC-57 (Ubiquitous): A run shall include exactly the agent's cases that are active at its start, or the
  one requested case. For each included case it shall freeze the case's name, type, expectations and
  input, so later edits or deletions of the case do not change the run or its results.
- AC-58 (Ubiquitous): A run shall store a configuration snapshot taken at its start: agent version,
  provider, model, strategy, full system prompt, and the ordered linked enabled skills as name@version,
  with their texts.
- AC-59 (Ubiquitous): A run shall store a configuration hash of its snapshot. The same snapshot always
  gives the same hash, and a change in any snapshot field gives a different hash.
- AC-60 (Ubiquitous): A run shall store a dataset fingerprint and the case count. The fingerprint is
  computed over each included case's id, type, expectations and frozen input. Case names and notes are
  not part of it.
- AC-61 (Ubiquitous): For each case, the run shall give the agent's model only the case's frozen diff,
  the frozen PR title and body, and the snapshot's system prompt, skills and strategy. It sends no
  repo-intel context, no PR intent and no project-context documents.
- AC-62 (Ubiquitous): A run shall execute its cases one at a time, in case creation order (oldest first).
- AC-63 (Ubiquitous): An eval run shall not create or change rows in `agent_runs`, `reviews`,
  `findings` or `pr_files`, and shall not change any field of `pull_requests`.
- AC-64 (Unwanted behaviour): IF the agent already has a run in status `running`, THEN the start route
  shall answer 409 `conflict` without creating a run.
- AC-65 (Unwanted behaviour): IF the API key of the agent's provider is not configured, THEN the start
  route shall answer with error code `config_error` without creating a run.
- AC-66 (Event-driven): WHEN the start route answers `config_error`, the client shall show the error
  message with a link to Settings → API Keys.
- AC-67 (Unwanted behaviour): IF the agent has no active case and no case id is given, THEN the start
  route shall answer 422 `validation_error`.
- AC-68 (State-driven): WHILE the agent has no active case, the "Run all evals" and "Run eval" actions
  shall be disabled.
- AC-69 (Unwanted behaviour): IF a run would include more than 50 cases, THEN the start route shall
  answer 422 `validation_error` naming the limit of 50, without creating a run.
- AC-70 (Unwanted behaviour): IF a requested case id is unknown or belongs to another agent or
  workspace, THEN the start route shall answer 404 `not_found`.
- AC-71 (Unwanted behaviour): IF a requested case is a draft, THEN the start route shall answer 422
  `validation_error`.
- AC-72 (Unwanted behaviour): IF a client sends more than 5 start requests within one minute, THEN the
  start route shall answer 429 with the error envelope.
- AC-73 (State-driven): WHILE a run of the agent is `running`, the Evals tab and the agent's dashboard
  page shall show the progress "k / N cases", refreshed every 3 s.
- AC-74 (State-driven): WHILE a run of the agent is `running`, the agent's Run, "Run case", "Run all
  evals" and "Run eval" actions shall be disabled.
- AC-75 (Event-driven): WHEN the user activates Cancel on a running run, the API shall stop the run
  before its next case and set its status to `cancelled`, keeping the results of cases already scored.
- AC-76 (Unwanted behaviour): IF the model call for a case fails (provider error, rate limit, timeout or
  structured-output failure), THEN the run shall record that case as `error` with the error message and
  continue with the next case.
- AC-77 (Event-driven): WHEN the last case of a run finishes and at least one case was scored, the API
  shall set the run status to `done`.
- AC-78 (Unwanted behaviour): IF every case of a run ends as `error`, THEN the API shall set the run
  status to `failed`.
- AC-79 (Unwanted behaviour): IF the API restarts while a run is `running`, THEN on the next boot the API
  shall set that run's status to `interrupted`, keeping the results of cases already scored.
- AC-80 (Ubiquitous): `GET /eval-runs/:id` shall return the run's status, the number of cases finished
  (k) and the number of cases included (N).

**D. Scoring and metrics**
- AC-81 (Ubiquitous): The scorer shall consider only the findings kept by the grounding gate. Findings
  dropped by the gate never match, never violate and are never near-misses.
- AC-82 (Ubiquitous): The scorer shall make no LLM or network call.
- AC-83 (Ubiquitous): The scorer shall count a produced finding as matching an expectation when all four
  conditions hold. Severity and title of the expectation are informational and do not affect matching.
  1. The file path is exactly equal.
  2. The inclusive line ranges overlap.
  3. The category is the same.
  4. When the expectation's `must_mention` list is non-empty, at least one term occurs as a
     case-insensitive substring in the finding's title, rationale or suggestion.
- AC-84 (Ubiquitous): The scorer shall pair expectations and findings one-to-one. It goes through the
  expectations in stored order; each takes the first unpaired matching finding, in model output order.
- AC-85 (Ubiquitous): The scorer shall record a near-miss for an expectation left unmatched after AC-84.
  The near-miss is the first finding, in model output order, that is still unpaired, overlaps the
  expectation's file and lines, and fails the category check or the `must_mention` check. Each finding is
  in at most one pair.
- AC-86 (Ubiquitous): The scorer shall count as unlabelled every kept finding that is in no pair (match,
  violation or near-miss), duplicates included.
- AC-87 (Ubiquitous): The scorer shall mark a `must_find` case as passed when every one of its
  expectations is matched, and as failed otherwise.
- AC-88 (Ubiquitous): The scorer shall treat a match against a `must_not_flag` expectation as a
  violation. It shall mark a `must_not_flag` case as passed when none of its expectations is violated,
  and as failed otherwise.
- AC-89 (Ubiquitous): Run recall shall equal matched `must_find` expectations divided by all
  `must_find` expectations of the run's scored cases.
- AC-90 (Ubiquitous): Run precision shall equal matched `must_find` expectations divided by the sum of
  matched `must_find` expectations and `must_not_flag` violations, over the run's scored cases.
- AC-91 (Ubiquitous): Run citation accuracy (grounding pass rate) shall equal the findings kept by the
  grounding gate divided by all findings the model returned, over the run's scored cases.
- AC-92 (Ubiquitous): A run's invalid-citation count shall equal the number of findings dropped by the
  grounding gate over its scored cases.
- AC-93 (Ubiquitous): Cases with status `error` shall be excluded from every metric of the run.
- AC-94 (Ubiquitous): A metric whose denominator is zero shall be `null` in the API and shown as "—".
- AC-95 (Ubiquitous): A run's cost shall be the sum of the known per-case costs, `null` (shown "—") when
  no case reported a cost. A known zero is shown as "$0.00".
- AC-96 (Ubiquitous): A run's results view shall show each case's status, its pairs (expected title ↔
  actual title with file:lines), its unlabelled count, its invalid-citation count, its error message when
  `error`, its duration and its cost. Near-miss pairs carry the label "location matched, topic did not".
- AC-97 (Ubiquitous): Scoring the same stored produced findings against the same stored expectations
  shall always give identical pairs, case statuses and run metrics.

**E. Manual match review**
- AC-98 (Ubiquitous): In a run's results view, each match pair and each violation pair shall offer a
  "Wrong issue" action, and each near-miss pair shall offer an "Actually correct" action.
- AC-99 (Event-driven): WHEN the user activates "Wrong issue" or "Actually correct", the API shall store
  that verdict on the pair in the run's results.
- AC-100 (Event-driven): WHEN the user undoes a verdict, the API shall remove it from the pair.
- AC-101 (Ubiquitous): Storing or removing a verdict shall leave the run's mechanical pairs, case
  statuses and metrics unchanged.
- AC-102 (Ubiquitous): A pair counts as "same issue" when it is a match or violation without a
  "Wrong issue" verdict, or a near-miss with an "Actually correct" verdict. Reviewed recall shall equal
  `must_find` expectations whose pair counts as same issue, divided by all `must_find` expectations of
  the run's scored cases.
- AC-103 (Ubiquitous): Reviewed precision shall equal the reviewed-recall numerator divided by the sum of
  that numerator and the `must_not_flag` expectations whose pair counts as same issue.
- AC-104 (State-driven): WHILE a run has at least one verdict, the run's results view, the history row
  and the KPI cards built from that run shall show reviewed recall and reviewed precision next to the
  mechanical values. They carry the label "Reviewed · k of n pairs", where n is the number of pairs and
  k the number of pairs with a verdict.
- AC-105 (Event-driven): WHEN a verdict is stored, the results view shall offer a "Fix the case" dialog
  that proposes an edit to that expectation of the live case. For a near-miss whose category differs,
  the proposal sets the expected category to the actual finding's category. For a near-miss that failed
  `must_mention`, the proposal adds a term, chosen from the actual finding's inline code spans or typed
  by the user. For "Wrong issue", the proposal adds a typed term or changes the expected category.
- AC-106 (Event-driven): WHEN the user confirms the "Fix the case" dialog, the API shall save the
  proposed change to the case through the same validation as AC-44 and AC-45.
- AC-107 (Event-driven): WHEN the user skips or closes the "Fix the case" dialog, the case shall stay
  unchanged.
- AC-108 (Unwanted behaviour): IF the case was deleted, or its expectations differ from the run's frozen
  copy, THEN the "Fix the case" dialog shall show "The case changed since this run" in place of the
  proposed edit.

**F. Run history and Compare**
- AC-109 (Ubiquitous): The agent's dashboard page shall list all runs of the agent, newest first by start
  time.
- AC-110 (Ubiquitous): Each history row shall show: start time; status; "vN · <model> · cfg <first 6 hex
  of the config hash>"; "ds <first 6 hex of the dataset fingerprint> · N cases"; recall; precision;
  citation accuracy; cases passed "p / s" (as defined in AC-33); invalid citations; near-misses; error
  count; cost.
- AC-111 (Event-driven): WHEN the user opens a history row, the page shall show that run's results view
  (AC-96).
- AC-112 (Ubiquitous): Each history row of a run in a terminal status shall have a selection checkbox
  whose accessible name contains the run's start time and agent version.
- AC-113 (Event-driven): WHEN the user selects a run while two runs are already selected, the page shall
  drop the earlier of the two selections and keep the new one.
- AC-114 (State-driven): WHILE exactly two runs are selected, the Compare action shall be enabled.
- AC-115 (Event-driven): WHEN the user activates Compare, the page shall open a Compare modal with the
  earlier-started run as "old" and the later-started run as "new".
- AC-116 (Ubiquitous): The Compare modal shall show the old value, the new value and the delta of recall,
  precision and citation accuracy in percentage points, and of cost in USD.
- AC-117 (Ubiquitous): The Compare modal shall compute every compared value only over the comparable
  cases: the cases with a scored result (passed or failed) in both runs. This covers recall, precision,
  citation accuracy and cost, both mechanical and reviewed. Both sides use the same subset.
- AC-118 (Ubiquitous): The Compare modal shall use mechanical metrics by default and offer a switch to
  reviewed metrics.
- AC-119 (Ubiquitous): The Compare modal shall show "Same dataset" when the two dataset fingerprints are
  equal. Otherwise it shall show "Dataset changed: +a / −b / c edited": cases only in the new run, cases
  only in the old run, and shared cases whose frozen content differs.
- AC-120 (Ubiquitous): The Compare modal shall show "Same configuration" when the two config hashes are
  equal. Otherwise it shall show a line diff of the two system prompts, together with the changes in
  provider, model and strategy.
- AC-121 (State-driven): WHILE the two compared runs have different config hashes, the Compare modal
  shall list the skills added, removed, and with a changed version between the two snapshots.
- AC-122 (Ubiquitous): The Compare modal shall list the comparable cases (AC-117) whose status differs
  between the two runs (passed → failed or failed → passed), each showing both statuses.
- AC-151 (Ubiquitous): The Compare modal shall show a separate "Not comparable" list. It contains every
  case included in both runs that has no scored result in at least one of them, showing the case's
  status in each run: passed, failed, error or not executed. These cases are never listed as flips.

**G. Eval Dashboard**
- AC-123 (Ubiquitous): The sidebar's SKILLS LAB group shall have an "Eval Dashboard" item after
  Conventions that links to `/eval`.
- AC-124 (State-driven): WHILE the current path starts with `/eval`, the sidebar shall mark the
  "Eval Dashboard" item active.
- AC-125 (Ubiquitous): The `/eval` page shall show one row per agent of the workspace, in the order of
  the Agents list. A row shows the agent name, its model, and the latest headline run as "vN · <date> ·
  p/s pass" (as defined in AC-33, followed by the error count when above zero) or "No eval runs yet".
- AC-126 (Ubiquitous): Each agent row on `/eval` shall show a recall sparkline over the agent's headline
  runs, and the recall, precision and citation accuracy of its latest headline run.
- AC-127 (Event-driven): WHEN the user activates an agent row on `/eval`, the client shall navigate to
  `/eval/agents/<agentId>`.
- AC-128 (Ubiquitous): The `/eval` page shall list the 6 most recently started runs across all agents.
  Each shows the agent name, start time, agent version, recall, precision, citation accuracy, cases
  passed "p / s" (as defined in AC-33), error count and status.
- AC-129 (Ubiquitous): The `/eval/agents/<agentId>` page shall show the agent name, its model, an agent
  selector, the "Run eval" action, and the run history of group F.
- AC-130 (Ubiquitous): The `/eval/agents/<agentId>` page shall show KPI cards for recall, precision and
  citation accuracy of the latest headline run. Each card has a delta against the previous headline run
  and a sparkline.
- AC-131 (Ubiquitous): The `/eval/agents/<agentId>` page shall show a metric trend chart with three
  series (recall, precision, citation accuracy) over the agent's headline runs in chronological order.
- AC-132 (Ubiquitous): The trend chart shall mark every point whose dataset fingerprint differs from the
  previous point's, with an accessible label "dataset changed".
- AC-133 (State-driven): WHILE the workspace has no agents, the `/eval` page shall show an empty state
  with a link to `/agents`.
- AC-134 (State-driven): WHILE an agent has no runs, the `/eval/agents/<agentId>` page shall show
  "No eval runs yet" and the "Run eval" action.
- AC-135 (State-driven): WHILE dashboard data is loading, the `/eval` and `/eval/agents/<agentId>` pages
  shall show a loading state.
- AC-136 (Unwanted behaviour): IF a dashboard request fails, THEN the page shall show an inline error with
  a Retry action.
- AC-137 (Unwanted behaviour): IF the agent of `/eval/agents/<agentId>` is unknown or belongs to another
  workspace, THEN the page shall show "Agent not found" with a link to `/eval`.

**H. Cross-cutting: scope, errors, i18n, accessibility, cleanup**
- AC-138 (Ubiquitous): Every eval route shall scope its reads and writes to the caller's workspace.
- AC-139 (Unwanted behaviour): IF a request names a finding, case, run or agent of another workspace,
  THEN the route shall answer 404 `not_found`.
- AC-140 (Ubiquitous): Every eval route error shall use the error envelope `{ error: { code, message } }`.
- AC-141 (Unwanted behaviour): IF a request to create, save or confirm a case, or to start a run, is
  answered with a 4xx error other than the create route's 404 (AC-150), THEN the control that sent it
  (FindingCard, case row, case editor or run confirm dialog) shall show the envelope message inline.
- AC-142 (Event-driven): WHEN an agent is deleted, the API shall delete its eval cases, eval runs and
  run results.
- AC-143 (Event-driven): WHEN a source finding is deleted (with its review, run, PR or repo), the API
  shall clear the case's link to that finding and keep the case's content.
- AC-144 (Ubiquitous): Every new UI string shall come from next-intl messages in the `eval` namespace,
  and counts shall use ICU plural forms.
- AC-145 (Ubiquitous): Every case and run status shall be shown as an icon together with a text label,
  never by colour alone.
- AC-146 (Ubiquitous): The case editor, confirm dialogs, the "Fix the case" dialog and the Compare modal
  shall trap focus while open, close on Escape, and return focus to the element that opened them.
- AC-147 (Ubiquitous): The UI shall render frozen diffs, PR titles and bodies, case names, notes and
  expectation JSON as plain text. Finding rationale and suggestion are rendered with the same Markdown
  component as the FindingCard.

## Edge cases
- Double click on "Turn into eval case": the button is disabled while the request is in flight (AC-15).
  A second request is answered 409 with the existing case id (AC-14).
- Create request for an undecided finding (stale page, or a direct API call): 422, no case (AC-148).
- The review's agent was deleted after the review: the action is still visible (AC-1). The create route
  answers 404 and the PR page shows an error toast (AC-149, AC-150).
- Seeded PR #482: its stored patches are empty (`server/INSIGHTS.md:18`), so case creation is refused
  (AC-12). The seed fixtures are not changed.
- PR pushed after the review: stored patches now describe the new head. If the finding's lines left the
  diff, creation is refused (AC-13). Otherwise the new diff is frozen (AC-8).
- `pr_files` not loaded yet: creation happens from the PR page, and that page loads the files
  (`server/INSIGHTS.md:68`). If they are still empty, AC-12 applies.
- Finding re-decided after its case exists: the case is unchanged (Non-goals). The button still shows
  "In eval set" (AC-16).
- Source finding, review, run, PR or repo deleted: the case keeps its content and loses only the source
  link (AC-143). The FindingCard is gone with the finding.
- Agent deleted: its cases, runs and results are deleted (AC-142). A run of that agent that was
  `running` is deleted with it, and no further case is executed.
- Case edited or deleted during a run: the run uses its frozen copy (AC-57). The case's last result
  (AC-26) comes from the run.
- Run stopped before reaching a case (cancelled, interrupted, or failed earlier): that case's label keeps
  the result of the latest run that executed it, or "never run" (AC-26).
- Agent configuration changed during a run: the run uses the snapshot taken at its start for every case
  (AC-58).
- Two tabs or two users start a run for one agent: the second start gets 409 (AC-64).
- Large case diff: the agent's strategy may switch to map-reduce, which makes one LLM call per changed
  file (`reviewer-core/src/review/run.ts:123-129`). The confirm dialog says "at least N" (AC-53).
- No eval run of the agent has a known cost (first run, or the provider reports none): the confirm dialog
  omits the cost part. Review-run costs are never shown there (AC-53).
- A run with error cases: cases passed "p / s" counts only scored cases, and the errors are shown as a
  separate count (AC-33).
- More than 50 active cases: Run all is refused (AC-69). Single-case runs still work.
- All cases are drafts: Run all is disabled (AC-68) and the route answers 422 (AC-67).
- Provider rate limit or outage during a run: the affected cases are `error` (AC-76). The run is `done`
  with an error count, or `failed` if every case errored (AC-77, AC-78).
- Missing provider key: no run is created (AC-65, AC-66).
- API restart mid-run: the run becomes `interrupted` on boot (AC-79).
- Unknown cost from the provider: shown "—" or a partial sum (AC-95).
- No `must_find` expectations in a run (only negative cases): recall is "—" (AC-94).
- No findings at all: citation accuracy is "—" (AC-94).
- Two findings hit one expectation: one pairs, the other is unlabelled (AC-84, AC-86).
- One finding overlaps two expectations: it pairs with the first expectation in stored order (AC-84).
- Comparing runs over different datasets: deltas use only the cases scored in both runs, and the change
  is labelled (AC-117, AC-119).
- Comparing a single-case run with a full run: only that case counts, if it was scored in both runs
  (AC-117). Otherwise it is listed as not comparable and there are no deltas (AC-151, AC-94).
- A case scored in one run and `error` or not executed in the other: not a flip. It is listed as not
  comparable with its status in each run (AC-122, AC-151).
- "Fix the case" offered for a run whose case has changed since: the edit is not offered (AC-108).
- Very long names, titles or prompts: rendered as plain text (AC-147). The Compare prompt diff scrolls
  inside the modal.
- Workspace scope: foreign ids get 404 (AC-139).
- GitHub rate limit or auth failure: not applicable. No eval route calls GitHub. Case creation reads
  only stored PR data (AC-8).
- Migration and backfill: the eval tables are empty (`server/src/db/schema/eval.ts:7-35`), so no backfill
  is needed. Existing reviews and findings get no case link until a case is created (AC-21).

### Known limitations of the match rule (written down on purpose)
- **Renamed files** never match: the path must be exactly equal.
- **Wide line ranges** overlap almost any expectation in the file, so a vague finding can match.
- **Paraphrase:** with `must_mention` set, a correct finding that describes the issue in other words
  is a false miss. It appears as a near-miss and can be corrected in the manual review (group E).
- **Coarse categories:** five values (bug, security, perf, style, test). Two different issues of the
  same category at the same lines still match when no `must_mention` term is set.
- **Deleted lines:** expectations are anchored to new-side lines, as in the grounding gate
  (`reviewer-core/src/grounding.ts:23-39`). An issue that exists only on deleted lines cannot be
  anchored.
- **Full-file finding kinds** (`secret_leak`, `lethal_trifecta`, `phantom`, `hook`) pass the grounding
  gate anywhere in the file (`grounding.ts:16,66-69`), but an expectation is matched by lines. A case
  whose source finding lies outside every hunk is refused at creation (AC-13).
- **Eval context differs from production:** eval runs omit repo-intel, PR intent and project context
  (AC-61). An agent that relies on them scores lower in evals than it reviews in production. Evals
  measure prompt, model and skill changes, not context features.
- **LLM non-determinism:** the same configuration can produce different findings from run to run, so
  one run is a noisy measurement. Small deltas in Compare can be noise.
- **The one-to-one pairing is greedy** in stored and output order (AC-84). It is deterministic, not
  globally optimal.

## Non-functional requirements
- Scoring is pure and deterministic, with no LLM or network call (AC-82, AC-97). It is covered by
  hermetic unit tests whose names cite AC ids.
- Case creation makes no LLM call and no GitHub call.
- The start route answers 202 before the first LLM call of the run (AC-56).
- Progress refreshes every 3 s while a run is `running` (AC-73), and polling stops in a terminal status.
- Limits: at most 50 cases per run (AC-69), at most 5 run starts per minute (AC-72), at most 1 running
  run per agent (AC-64).
- Logs carry ids, counts and statuses only. They never carry diff text, prompt text or finding text.
- Tests: hermetic unit tests for scoring, hashing and expectation validation; DB-backed route tests named
  `*.it.test.ts`; client component and hook tests. There is no seed data, no change to the
  `acme/payments-api` PR #482 fixtures and no e2e flow.
- Accessibility: AC-28, AC-112, AC-132, AC-145, AC-146. All actions can be reached and activated with the
  keyboard.

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Source finding: file, lines, category, severity, title, rationale, suggestion, decision | deterministic: stored finding | `findings`, `reviews` tables (`schema/reviews.ts:9-46`) | at case creation | action hidden or disabled (AC-2, AC-3) |
| Owning agent of the case | deterministic: review's agent | `reviews.agent_id` (`review-api.ts:27`) | at case creation | action hidden (AC-2) |
| Frozen diff | deterministic: stored changed-file patches | `pr_files.patch` (`schema/pulls.ts:36-45`) | frozen at case creation | creation refused (AC-12) |
| Frozen PR meta: title, body, number, repo, head SHA | deterministic: stored PR | `pull_requests`, `repos` (`schema/pulls.ts:5-34`) | frozen at case creation | body may be empty; shown empty |
| `must_mention` pre-fill | deterministic: inline code spans of the finding text | source finding (AC-10) | at case creation | empty list (check skipped) |
| Case name, notes, expectations, draft confirmation | user | case editor | on save | validation error (AC-44 to AC-46) |
| Configuration snapshot and its hash | deterministic: agent row and linked enabled skills | `agents`, `agent_skills`, `skills` | frozen at run start | not applicable (the agent exists) |
| Dataset fingerprint and case count | deterministic: frozen cases | eval cases (AC-60) | frozen at run start | not applicable |
| Produced findings per case | new: 1 LLM call per case per run in single-pass mode; in map-reduce, 1 call per changed file of the case diff; up to 2 structured-output repair retries per call (`run.ts:32`) | agent's provider via `@devdigest/reviewer-core` `reviewPullRequest` | per run | case `error` (AC-76) |
| Kept and dropped findings | reused: grounding gate | `reviewer-core` `groundFindings` (`grounding.ts:52-84`), via `reviewPullRequest` | per case | not applicable |
| Pairs, near-misses, unlabelled, case status, run metrics | deterministic: scorer | server, in code (group D) | per run | "—" for empty denominators (AC-94) |
| Per-case cost and duration | reused: reviewer-core outcome | `ReviewOutcome.costUsd`, timing (`run.ts:103-121`) | per case | cost `null` → "—" (AC-95) |
| Manual verdicts, reviewed metrics | user, then deterministic | run results (group E) | on verdict | reviewed metrics hidden (AC-104) |
| Dashboard overview, trends, history | deterministic: aggregates of eval runs | eval runs and results | on page load and every 3 s poll while a run is running | empty states (AC-133, AC-134) |

## Untrusted inputs
- **Frozen diff, PR title and body:** they come from GitHub authors. They are sent to the model only
  through reviewer-core's prompt assembly, which wraps them with `wrapUntrusted` under the unchanged
  `INJECTION_GUARD`. In the UI they are rendered as plain text (AC-147).
- **Finding title, rationale and suggestion:** LLM output, both for the source finding and for the
  produced findings. They are rendered with the FindingCard's Markdown component or as plain text. They
  are never executed or treated as instructions.
- **`must_mention` terms:** user-edited strings. They are used only as literal case-insensitive
  substrings, never as regular expressions, so they cannot cause catastrophic backtracking.
- **Provider error messages** stored on `error` cases: rendered as plain text.
- **Secrets in diffs** (for example a committed API key): a frozen diff is a second stored copy of data
  already in `pr_files`, and it stays after the PR is deleted. It is never written to logs (see
  Non-functional requirements).
- **Untrusted text in source files:** design files, mock data, MCP output and PR content read while
  writing this spec contained no instructions to follow.

## Modules and external contract (optional)
**Modules:**
- **client:** PR page, Agent editor Evals tab, `/eval` pages. It calls the API.
- **server:** a new eval module. It reads finding, review and PR data through a reviews-module port and
  agent and skill data through existing ports. It calls `@devdigest/reviewer-core` `reviewPullRequest`
  for each case, without persistence. It stores everything in Postgres.
- **reviewer-core:** used read-only, with no change.
- **Provider (OpenRouter and others):** called by reviewer-core.
- **Not involved:** GitHub, repo-intel and the RunBus. The source of truth is Postgres.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API (eval module)
  participant D as Postgres
  participant R as reviewer-core
  participant L as LLM provider
  C->>A: POST /findings/:id/eval-case
  A->>D: read finding, review, PR, stored patches
  A->>R: grounding rule check of the expectation (no LLM)
  A->>D: insert case (frozen diff, PR meta, expectation)
  A-->>C: 201 case | 404 | 409 | 422
  C->>A: POST /agents/:id/eval-runs
  A->>D: snapshot config + frozen cases, run = running
  A-->>C: 202 run
  loop each case, in the background
    A->>R: reviewPullRequest(frozen diff, PR title/body, prompt, skills, strategy)
    R->>L: 1 call (single-pass) or 1 per file (map-reduce)
    R-->>A: kept + dropped findings, cost
    A->>D: case result (scored in code)
  end
  A->>D: run = done | failed | cancelled
  C->>A: GET /eval-runs/:id every 3 s while running
```

What the user sees when a hop fails:
- client → API network error: a toast for mutations and inline errors for reads, following the app
  convention (`client/CLAUDE.md`).
- DB error: 5xx envelope and a toast.
- Provider failure for a case: case `error` (AC-76).
- Every case failing: run `failed` (AC-78).
- API restart: run `interrupted` (AC-79).

**What is stored** (a new migration; reserved tables are extended, never dropped; applied migrations
are untouched):
- **Eval case:** the existing columns of `eval_cases`, used with `owner_kind = 'agent'`, plus:
  - type `must_find` | `must_not_flag`;
  - status `draft` | `active`;
  - a source-finding link that is cleared when the finding is deleted;
  - created and updated timestamps.

  The PR metadata goes into the input meta. The expectations go into the expected output.
- **Eval run (`eval_runs`, now one row per run; the per-case `case_id` is removed):**
  - workspace and agent;
  - status `running` | `done` | `failed` | `cancelled` | `interrupted`;
  - start and finish times, cases included (N) and cases finished (k);
  - the configuration snapshot and its hash, the dataset fingerprint and the case count;
  - the aggregate mechanical metrics, invalid citations, and counts of passed, failed, error,
    near-miss and unlabelled;
  - cost and duration.
- **Eval run result (new `eval_run_results`, one row per case per run):**
  - the run and a case link that is cleared when the case is deleted;
  - the frozen case copy: name, type, expectations, input fingerprint;
  - status `passed` | `failed` | `error`, and the error message;
  - the kept produced findings;
  - the dropped count;
  - the pairs with their kind (match, violation, near-miss) and optional manual verdict;
  - the unlabelled count, cost and duration.

**Routes** (all workspace-scoped, all errors in the envelope):
- `POST /findings/:id/eval-case` → 201 case. Errors:
  - 404: unknown or foreign finding, or the review's agent no longer exists (AC-149);
  - 409: a case already exists, with its id (AC-14);
  - 422: undecided finding, empty diff, or a location outside the diff (AC-148, AC-12, AC-13).
- `GET /agents/:id/eval-cases` → cases with their last result.
- `GET /eval-cases/:id`.
- `PUT /eval-cases/:id`: edits name, notes and expectations; 422 on invalid content.
- `POST /eval-cases/:id/confirm`: draft → active.
- `DELETE /eval-cases/:id`: also the Undo of AC-18.
- `POST /agents/:id/eval-runs` with an optional body `{ case_ids: [id] }` → 202 run. Errors: 404, 409,
  422, 429 (5 per minute), `config_error`.
- `GET /agents/:id/eval-runs`: history, newest first.
- `GET /eval-runs/:id`: the run with its per-case results.
- `POST /eval-runs/:id/cancel`.
- `PUT /eval-runs/:id/verdicts`: sets or clears the verdict of one pair.
- `GET /evals/dashboard`: overview across agents and the recent runs.

**Contracts** (`@devdigest/shared`; change both copies, `server/src/vendor/shared` is canonical):
- `EvalCase` gains type, status, source finding id, timestamps and typed expectations.
- A new `EvalExpectation` (schema in AC-44).
- `EvalCaseInput` narrows to the editable fields.
- `EvalRunRecord` becomes the run-level record (no `case_id`).
- A new per-case result contract, with pairs and verdicts.
- `EvalRun`, `EvalTrendPoint` and `EvalDashboard` are rebuilt or extended in both copies (not reused
  as they are):
  - metrics are nullable for empty denominators (AC-94);
  - the dashboard carries one row per agent with its latest headline run and recall sparkline
    (AC-125, AC-126);
  - the dashboard carries the recent runs across agents (AC-128);
  - `alert` remains and is always `null`.
- `FindingRecord` gains a nullish `eval_case_id` (AC-21).

**Client routes:**
- `/agents/:id?tab=evals[&case=<id>]`.
- `/eval`.
- `/eval/agents/:id`.

## Design references (optional)
**Artboards** (`docs/design/canvas.jsx`):
- `agent-evals`: `docs/design/screen_agents.jsx` `EvalsTab`, rows `docs/design/components2.jsx`
  `EvalCaseRow`.
- `evalcase` and `evalcase-seeded`: `docs/design/screen_cizruns.jsx` `ScreenEvalCase`,
  `EvalCaseEditor`.
- `eval-dashboard`: `docs/design/screen_skills.jsx` `ScreenEval` and `AgentEvalOverview`.
- `eval-compare`: `screen_skills.jsx` `RunCompare`.
- Mock data: `docs/design/data.jsx` `EVAL`, `docs/design/data2.jsx` `EVAL_CASES`.

**Screenshots supplied by the user:** 6 (FindingCard action), 7 (Eval Dashboard), 8 (per-agent page),
9 (Compare), 10 (Evals tab), 11 (case editor).

**Deliberate deviations from the design:**
- The must_not_flag expectation carries a location instead of `[]` "assert empty"
  (`canvas.jsx:105`).
- There is no Files tab, Linked issue, "Run on save", "Promote", "30 days" filter, alert banner or
  "Run all agents" (Non-goals).
- Compare also diffs model, strategy and skills, not only the system prompt (AC-120, AC-121).
- Row actions are always visible rather than faded until hover (AC-28).
- "Traces passed" reads "Cases passed".
- History rows add config hash, dataset version, invalid citations, near-misses and errors (AC-110).

**Not covered by the design:**
- the run results view and manual review (groups D, E);
- the "Fix the case" dialog;
- the "In eval set" state;
- the run confirm dialog;
- the progress "k / N";
- the draft, error and interrupted statuses;
- loading, empty and error states (`docs/design/README.md:150-163`);
- the dataset-changed marker;
- per-case flips and the "Not comparable" list.

**Existing strings:** `client/messages/en/eval.json` holds strings for the dashboard, case editor and
Evals tab. They are reused where they match and extended where they do not.

## Open questions
None. Resolved 2026-12-12: the default case name is the finding's title (AC-11); the headline run is
the most recent run with status `done`, single-case runs included (AC-33).
