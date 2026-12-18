# Spec: Multi-Agent Review
Spec ID: SPEC-06
Status: approved
Supersedes: none

## Problem and user
A reviewer who uses several DevDigest agents (for example security, stack-specific and conventions)
wants all of their opinions on one pull request at once and wants to see where the agents agree and
where they disagree. Today the PR page's "Run Review" dropdown runs either one agent or all enabled
agents (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx:41-82`).
The API accepts no other set of agents (`RunRequest = {agentId?, all?}`,
`server/src/vendor/shared/contracts/platform.ts:324-328`; `server/src/modules/reviews/service.ts:50-61`), and the
executor runs agents one after another (`server/src/modules/reviews/run-executor.ts:128-165`). So three agents
take about the sum of their times. The runs of one request share only a `batch_id`
(`server/src/db/schema/runs.ts:36`); the reserved `multi_agent_runs` table is empty
(`server/src/db/schema/runs.ts:47-56`). Findings from different agents appear only in separate per-agent
lists, with nothing that relates them, and there is no screen to compare them. The course lab L07
(`D:\AgenticEngeneringCource\L07-lab-plan.md`, §1 part 2) asks for an agent picker, a Configure run screen with
estimates, a parent run in `multi_agent_runs`, groups of similar findings that keep each author's original text,
a "Where agents disagree" block, and Columns and Tabs + detail results views. Export to CI (SPEC-07,
`specs/export-to-ci.md`) is built at the same time and reads the finding attribution this spec defines.

## Goals / Non-goals
- Goal: run any set of 1 to 8 agents on a PR with one `POST /pulls/:id/review` request, at most 4 at a time.
  A failure or cancel of one agent never stops the others.
- Goal: group the runs of a request with 2 or more agents under one `multi_agent_runs` row, with readable
  routes for that run.
- Goal: an agent picker on the PR page (time estimate per agent) and a Configure run page (time and cost
  estimates per agent and in total), both taken from past local runs.
- Goal: a results page with a Columns view and a Tabs + detail view. Each agent's status updates live
  and its trace is one click away.
- Goal: deterministic groups of similar findings (no model call) that keep every original finding
  and its author. A "Where agents disagree" block shows "did not flag" and has a "Show only conflicts" switch.
- Goal: a named attribution contract (`FindingAttribution`) on every finding the API returns,
  shared with SPEC-07.
- Goal: recovery actions "Retry failed agents" and "Cancel all", a link from the PR page's Agent runs tab
  to the results, a sidebar entry, an accessibility baseline and fixed agent colours.
- Goal: the results page shows wall-clock time, total tokens and total cost, so that the "same PR with
  1 agent vs 3 agents" measurement can be read off with real numbers.
- Non-goal: grouping by a model call or by embeddings (proposed as options, rejected by the user).
- Non-goal: a note that explains why an agent did not flag a location. The design shows one
  (`docs/design/data.jsx:464-477`), but no data source exists for it.
- Non-goal: a working "Learn" action. Memory is a later milestone (`README.md:98`); Learn is shown
  unavailable (AC-112).
- Non-goal: the "Reply to author" action seen in `D:\AgenticEngeneringCource\L07-designs\lab-image-28.png`.
  It is not a lab requirement and has no route.
- Non-goal: a numeric speed-up target for multi-agent runs (the user's choice; see the measurement NFR).
- Non-goal: Accept or Dismiss on a whole group. Actions stay on each original finding.
- Non-goal: a UI list of past multi-agent runs. Past runs are reached from the PR page's Agent runs tab (AC-129).
- Non-goal: tracking the PR head commit per multi-agent run, or a "results are outdated" marker.
- Non-goal: a cap on concurrent agents across requests. The cap of 4 is per request.
- Non-goal: a guard against two multi-agent runs on the same PR at the same time. This stays allowed, as today.
- Non-goal: storing a `queued` status in the DB, or adding it to `RunStatus`.
- Non-goal: an MCP tool for multi-agent runs.
- Non-goal: any change to reviewer-core (grounding gate, score formula, `INJECTION_GUARD`), to the
  seed fixtures (`acme/payments-api` PR #482), or to applied migrations.
- Non-goal: CI runs (`source = 'ci'`) in any multi-agent view. CI belongs to SPEC-07.

## User stories
- As a reviewer, I want to run a chosen set of agents on a PR at once, so that I get several expert
  views in about the time of the slowest agent instead of their sum.
- As a reviewer, I want similar findings from different agents grouped, with each agent's own words,
  so that I see agreement and disagreement without losing who said what.
- As a reviewer, I want each agent's status live and its trace one click away, so that I see failures,
  tokens, cost and the grounding-gate decision of every agent.
- As the developer of Export to CI (SPEC-07), I want every finding and run to carry one stable attribution
  shape, so that CI runs read back the same way as local ones.

## Acceptance criteria (EARS)
**Start a review: `POST /pulls/:id/review`**
- AC-1 (Event-driven): WHEN `POST /pulls/:id/review` receives `{ agentIds }` with 1 to 8 distinct agent
  ids of the caller's workspace for a PR of that workspace, the API shall create one `agent_runs` row per
  listed agent in list order and respond 200 with one `runs` entry per agent in the same order.
- AC-2 (Event-driven): WHEN a `POST /pulls/:id/review` request resolves to two or more agents, through
  `agentIds` or `all: true`, the API shall create one `multi_agent_runs` row for the PR and return its id
  as `multi_agent_run_id` in the response.
- AC-3 (Ubiquitous): Each `agent_runs` row created by a request that created a `multi_agent_runs` row shall
  store that row's id in `agent_runs.multi_agent_run_id`.
- AC-4 (Event-driven): WHEN a `POST /pulls/:id/review` request without `retryOf` resolves to exactly one
  agent, the API shall create no `multi_agent_runs` row and respond with `multi_agent_run_id: null`.
- AC-5 (Ubiquitous): All `agent_runs` rows created by one `POST /pulls/:id/review` request shall share one
  `batch_id`, so that the Pull Requests list's Cost and Findings columns count a multi-agent run as one batch
  (rule in `server/src/modules/pulls/cost.ts:4-9`).
- AC-6 (Ubiquitous): The API shall create a `multi_agent_runs` row and all `agent_runs` rows of the same
  request in one transaction, so that a failed insert leaves none of them.
- AC-7 (Unwanted behaviour): IF the body sets none, or more than one, of `agentId`, `agentIds` and
  `all: true`, THEN `POST /pulls/:id/review` shall respond 400 with the error envelope code
  `invalid_run_request` and create no row.
- AC-8 (Unwanted behaviour): IF `agentIds` is empty, holds more than 8 ids, repeats an id or holds a value
  that is not a uuid, THEN `POST /pulls/:id/review` shall respond 422 with the error envelope code
  `validation_error` and create no row.
- AC-9 (Unwanted behaviour): IF `all: true` resolves to more than 8 enabled agents, THEN
  `POST /pulls/:id/review` shall respond 422 with the error envelope code `too_many_agents` and create no row.
- AC-10 (Unwanted behaviour): IF any id in `agentIds` is not an agent of the caller's workspace, THEN
  `POST /pulls/:id/review` shall respond 404 with the error envelope and create no row.
- AC-11 (Unwanted behaviour): IF the PR id is not a PR of the caller's workspace, THEN
  `POST /pulls/:id/review` shall respond 404 with the error envelope and create no row.
- AC-12 (Unwanted behaviour): IF `retryOf` is sent without `agentIds`, THEN `POST /pulls/:id/review` shall
  respond 400 with the error envelope code `invalid_run_request` and create no row.
- AC-13 (Unwanted behaviour): IF `retryOf` names a multi-agent run that is not in the caller's workspace or
  belongs to another PR, THEN `POST /pulls/:id/review` shall respond 404 with the error envelope and create
  no row.
- AC-14 (Event-driven): WHEN `POST /pulls/:id/review` accepts a request with `agentIds` and `retryOf`, the
  API shall create a new `multi_agent_runs` row, also for a single agent, and store the `retryOf` id in its
  `retry_of_id`.
- AC-15 (Ubiquitous): `POST /pulls/:id/review` shall accept a disabled agent in `agentIds`, as it does for
  `agentId` (`server/src/modules/reviews/service.ts:55-58`).
- AC-16 (Ubiquitous): `POST /pulls/:id/review` shall keep the response fields `pr_id`, `runs` and `reviews`
  for requests that use `agentId` or `all`, so that the MCP tool `run_agent_on_pr` keeps working.
- AC-17 (Unwanted behaviour): IF a client sends more than 10 requests to `POST /pulls/:id/review` within one
  minute, THEN the API shall respond 429 to each request over that limit, counting a multi-agent request
  as one request.

**Execution**
- AC-18 (Ubiquitous): The review executor shall run at most 4 agents of one request at the same time.
- AC-19 (State-driven): WHILE fewer than 4 agents of a request are running and some of its agents wait,
  the review executor shall start the waiting agent that comes first in request order.
- AC-20 (Ubiquitous): The review executor shall load the PR diff once and resolve the PR intent once per
  request and give both to every agent of that request.
- AC-21 (Unwanted behaviour): IF one agent's run fails (model or provider error, missing provider API key,
  OpenRouter 429, timeout), THEN the other agents of the same request shall keep running and end with their
  own status.
- AC-22 (Event-driven): WHEN one agent's run of a request is cancelled, the other agents of the same request
  shall keep running.
- AC-23 (Event-driven): WHEN a waiting agent's run is cancelled, the review executor shall not start it and
  shall make no model call for it.
- AC-24 (Unwanted behaviour): IF loading the PR diff fails, THEN every run of the request shall end with
  status `failed` and the same error message.
- AC-25 (Ubiquitous): The trace of each agent run in a multi-agent run shall contain its tokens in and out,
  its cost, its grounding summary and one log line per finding the grounding gate dropped, with the reason.
- AC-26 (Ubiquitous): The trace and the Live log of one agent run shall contain no log line of another agent's
  work. Only the shared diff and intent lines of the request appear in every run of it.
- AC-27 (Event-driven): WHEN the last agent run of a multi-agent run reaches status `done`, `failed` or
  `cancelled`, the API shall store that time as the multi-agent run's `completed_at`.
- AC-28 (Unwanted behaviour): IF the API restarts while agent runs are running or waiting, THEN on the next
  boot those runs shall have status `failed` and the error text
  "Interrupted: the API restarted before this run finished".

**Read a multi-agent run**
- AC-29 (Event-driven): WHEN `GET /multi-agent-runs/:id` is called for a multi-agent run of the caller's
  workspace, the API shall respond 200 with the `MultiAgentRun` shape. This holds its PR (id, repo id,
  number, title), `ran_at`, `completed_at`, `retry_of_id`, status, totals, one column per agent run in
  creation order, and the finding groups.
- AC-30 (Ubiquitous): Each column of `GET /multi-agent-runs/:id` shall give the agent run's id, status,
  error, agent id and name, provider, model, verdict, score, summary, duration, tokens in and out, cost,
  grounding summary, review id and findings.
- AC-31 (State-driven): WHILE an agent run of a multi-agent run waits for a free slot,
  `GET /multi-agent-runs/:id` shall report that column's status as `queued`.
- AC-32 (State-driven): WHILE an agent run waits for a free slot, `GET /runs/:id` shall report its status
  as `running`.
- AC-33 (Ubiquitous): The status of a multi-agent run shall be:
  - `running` while any of its agent runs is queued or running;
  - `done` when all are done;
  - `partial` when at least one is done and at least one failed or was cancelled;
  - `failed` when none is done and none is queued or running.
- AC-34 (Ubiquitous): `GET /multi-agent-runs/:id` shall give `wall_clock_ms` as `completed_at` minus `ran_at`,
  and null while `completed_at` is null.
- AC-35 (Ubiquitous): `GET /multi-agent-runs/:id` shall give `total_tokens` as the sum of tokens in and out
  of its agent runs.
- AC-36 (Ubiquitous): `GET /multi-agent-runs/:id` shall give `total_cost_usd` as the sum of the non-null costs
  of its done agent runs, and null when no cost is known.
- AC-37 (Event-driven): WHEN `GET /pulls/:id/multi-agent-runs` is called for a PR of the caller's
  workspace, the API shall respond 200 with one `MultiAgentRunSummary` for every multi-agent run of that PR,
  newest `ran_at` first, without paging.
- AC-38 (Unwanted behaviour): IF the multi-agent run id or the PR id is not in the caller's workspace or does
  not exist, THEN `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent-runs` and
  `POST /multi-agent-runs/:id/cancel` shall respond 404 with the error envelope.
- AC-39 (Unwanted behaviour): IF the `:id` of `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent-runs`
  or `POST /multi-agent-runs/:id/cancel` is not a uuid, THEN the API shall respond 422 with the error
  envelope code `validation_error`.
- AC-40 (Ubiquitous): Multi-agent reads and `POST /multi-agent-runs/:id/cancel` shall use only agent runs
  with `source = 'local'`.
- AC-41 (Ubiquitous): `GET /multi-agent-runs/:id` and `GET /pulls/:id/multi-agent-runs` shall make no model
  call and no GitHub request.

**Finding attribution (`FindingAttribution`, shared with SPEC-07)**
- AC-42 (Ubiquitous): Every finding returned by `GET /pulls/:id/reviews`, `GET /runs/:id` and
  `GET /multi-agent-runs/:id` shall carry the `FindingAttribution` fields `agent_id`, `agent_name`, `run_id`,
  `multi_agent_run_id` and `source`.
- AC-43 (Ubiquitous): A finding of an agent run that belongs to no multi-agent run shall have
  `multi_agent_run_id: null`.
- AC-44 (Unwanted behaviour): IF a finding's review has no run, or its run or agent no longer exists, THEN
  the missing attribution fields shall be null and the response shall still validate against its contract.
- AC-45 (Ubiquitous): A `FindingRecord` without the `FindingAttribution` fields, as stored or cached before
  this change, shall still parse against the `FindingRecord` contract.

**Estimates: `GET /agents/run-estimates`**
- AC-46 (Event-driven): WHEN `GET /agents/run-estimates` is called, the API shall respond 200 with one
  `AgentRunEstimate` per agent of the caller's workspace.
- AC-47 (Ubiquitous): An agent's `median_duration_ms` shall be the median duration of its last 10 agent runs
  that have status `done`, `source = 'local'` and the agent's current model, across all PRs of the workspace.
- AC-48 (Ubiquitous): An agent's `median_cost_usd` shall be the median of the non-null costs of the same
  runs, and null when none of them has a cost.
- AC-49 (Ubiquitous): An agent's `sample_size` shall be the number of runs used (0 to 10), and its medians
  shall be null when `sample_size` is 0.

**Cancel all: `POST /multi-agent-runs/:id/cancel`**
- AC-50 (Event-driven): WHEN `POST /multi-agent-runs/:id/cancel` is called for a multi-agent run of the
  caller's workspace, the API shall cancel every queued or running agent run of it and respond 200 with the
  number of runs it cancelled.
- AC-51 (Ubiquitous): `POST /multi-agent-runs/:id/cancel` shall leave done and failed agent runs unchanged.

**PR page: `GET /pulls/:id/runs`**
- AC-52 (Ubiquitous): `GET /pulls/:id/runs` shall return `multi_agent_run_id` for each run, null when the run
  belongs to no multi-agent run.

**Sidebar**
- AC-53 (Ubiquitous): The sidebar shall show the item "Multi-Agent Review" with the Users icon in a section
  "GLOBAL" below "SKILLS LAB", linking to `/repos/:repoId/multi-agent` for the active repo.
- AC-54 (State-driven): WHILE the URL path contains `/multi-agent`, the sidebar shall mark "Multi-Agent Review"
  as the active item.

**PR page agent picker (the "Run Review" dropdown)**
- AC-55 (Event-driven): WHEN the user opens the PR page's "Run Review" dropdown, the dropdown shall show the
  heading "Pick agents to run" and one checkbox per enabled agent of the workspace, labelled with the agent
  name.
- AC-56 (Ubiquitous): The "Run Review" dropdown shall not list disabled agents.
- AC-57 (Event-driven): WHEN the "Run Review" dropdown opens for the first time in a page view, every listed
  agent shall be checked.
- AC-58 (Event-driven): WHEN the user activates "Select all" in the "Run Review" dropdown, every listed agent
  shall be checked and the action shall read "Clear".
- AC-59 (Event-driven): WHEN the user activates "Clear" in the "Run Review" dropdown, no agent shall be
  checked and the action shall read "Select all".
- AC-60 (Ubiquitous): The "Run Review" dropdown shall show next to each agent its estimated duration "~N.Ns"
  from `GET /agents/run-estimates`, or "no estimate yet" when the agent's `sample_size` is 0.
- AC-61 (Ubiquitous): The run button of the "Run Review" dropdown shall read "Select an agent" and be
  unavailable with 0 agents checked, "Run <agent name>" with 1, and "Run multi-agent review (<N>)" with
  2 to 8.
- AC-62 (Unwanted behaviour): IF more than 8 agents are checked, THEN the run button of the "Run Review"
  dropdown and of the Configure run page shall be unavailable and show the hint "At most 8 agents per run".
- AC-63 (Event-driven): WHEN the user runs exactly one agent from the "Run Review" dropdown, the PR page shall
  switch to the Agent runs tab and show that run's live status.
- AC-64 (Event-driven): WHEN the user runs two or more agents from the "Run Review" dropdown, the app shall
  open `/repos/:repoId/multi-agent/:runId` for the returned `multi_agent_run_id`.
- AC-65 (Ubiquitous): The "Run Review" dropdown shall offer "Configure run…", which opens
  `/repos/:repoId/multi-agent?pr=<PR number>`.
- AC-66 (Ubiquitous): The "Run Review" dropdown shall keep "Configure agents…", which opens `/agents`.
- AC-67 (State-driven): WHILE a start request from the "Run Review" dropdown or the Configure run page is
  pending, its run button shall read "Running…" and ignore further activation.
- AC-68 (Unwanted behaviour): IF the workspace has no enabled agent, THEN the "Run Review" dropdown shall show
  one item "No enabled agents — open Agents" that opens `/agents`, and no run button.
- AC-69 (State-driven): WHILE the PR is merged or closed, the "Run Review" dropdown shall show the warning
  "Already merged — review is informational" (`client/messages/en/prReview.json:45`).
- AC-70 (Unwanted behaviour): IF a start request fails with a 4xx, 5xx, 429 or network error, THEN the app
  shall show the error envelope's message as a toast and keep the current page.

**Configure run page: `/repos/:repoId/multi-agent`**
- AC-71 (Ubiquitous): The Configure run page shall show the title "Run a Multi-Agent Review", step 1
  "Pull request" and step 2 "Agents to run".
- AC-72 (Ubiquitous): The PR selector of the Configure run page shall list the active repo's pull requests
  as "#<number> · <title>", except PRs with status `stale` (`docs/design/screen_multiagent.jsx:109`).
- AC-73 (Event-driven): WHEN the Configure run page opens with `?pr=<number>` of a PR of the active repo, the
  page shall preselect that PR, including a PR with status `stale`.
- AC-74 (Unwanted behaviour): IF `?pr=<number>` names no PR of the active repo, THEN the Configure run page
  shall preselect no PR and show the notice "PR #<number> is not in this repository".
- AC-75 (State-driven): WHILE no PR is selected, the Configure run page shall show "Pick a pull request first"
  in step 2 and keep the run button unavailable.
- AC-76 (Ubiquitous): Step 2 of the Configure run page shall show one card per enabled agent with a
  checkbox, the agent's colour marker, its name, its description and its estimate "N.Ns · <cost>", or
  "no estimate yet" when its `sample_size` is 0.
- AC-77 (Event-driven): WHEN a PR is selected on the Configure run page opened without `?agents=`, every
  enabled agent shall be checked.
- AC-78 (Event-driven): WHEN the Configure run page opens with `?agents=<id,…>`, only the listed enabled
  agents shall be checked.
- AC-79 (Event-driven): WHEN the user activates "Select all" or "Clear all" on the Configure run page, the page
  shall check all or none of the agent cards.
- AC-80 (Ubiquitous): The run button of the Configure run page shall read "Select agents" and be unavailable
  with 0 agents checked, "Run 1 agent" with 1, and "Run multi-agent review (<N>)" with 2 to 8.
- AC-81 (State-driven): WHILE a PR and at least one agent are selected, the Configure run page shall show the
  total estimate "≈ <T>s · <C> · up to 4 in parallel". C is the sum of the selected agents' cost medians,
  formatted with the run-cost rules. T is in seconds with one decimal: the largest selected duration median
  times the number of rounds, ceil(<N> / 4).
- AC-82 (Unwanted behaviour): IF some selected agents have no estimate, THEN the total estimate shall leave
  them out of T and C and add "+ <k> without estimate".
- AC-83 (Event-driven): WHEN the user runs two or more agents from the Configure run page, the app shall open
  `/repos/:repoId/multi-agent/:runId` for the returned `multi_agent_run_id`.
- AC-84 (Event-driven): WHEN the user runs one agent from the Configure run page, the app shall open the
  selected PR's page on the Agent runs tab, showing that run's live status.
- AC-85 (Unwanted behaviour): IF the workspace has no enabled agent, THEN the Configure run page shall show
  the empty state "Enable agents to run reviews" with the action "Go to Agents" (`client/messages/en/runs.json:132-135`).
- AC-86 (Unwanted behaviour): IF the active repo has no pull requests, THEN the PR selector shall show
  "No pull requests in this repository" with a link to the Pull Requests page.
- AC-87 (Unwanted behaviour): IF loading the pull requests or the agents fails, THEN the Configure run page
  shall show an inline error with a Retry action.
- AC-88 (Unwanted behaviour): IF loading the estimates fails, THEN every agent card shall show "no estimate yet"
  and the run button shall stay usable.

**Results page: `/repos/:repoId/multi-agent/:runId`**
- AC-89 (Event-driven): WHEN the results page opens, it shall show a "Configure run" button, the title
  "Multi-Agent Review", the text "<N> selected agents · up to 4 in parallel" and a Columns/Tabs switch.
- AC-90 (Ubiquitous): The results page shall show the meta row
  "#<number> <PR title> · <N> agents · <wall-clock> · <tokens> tokens · <cost>". Wall-clock is in seconds
  with one decimal, "running" while the run is running, and "—" when `wall_clock_ms` is null after the run
  ended. Cost follows the run-cost format rules (`specs/run-cost.md:41-44`), with "—" for an unknown cost.
- AC-91 (Event-driven): WHEN the user activates "Configure run" on the results page, the app shall open
  `/repos/:repoId/multi-agent?pr=<PR number>&agents=<agent ids of this run>`.
- AC-92 (Ubiquitous): The results page shall keep the chosen view in `?view=columns|tabs`, default
  `columns`, so that it survives a reload.
- AC-93 (State-driven): WHILE any agent run of the multi-agent run is queued or running, the results page
  shall update each column's status, duration, cost and findings and the finding groups without a page reload.
- AC-94 (State-driven): WHILE the multi-agent run loads for the first time, the results page shall show a
  loading state.
- AC-95 (Unwanted behaviour): IF the multi-agent run does not exist or is not in the caller's workspace, THEN
  the results page shall show "Multi-agent run not found" with a link to the Configure run page.
- AC-96 (Unwanted behaviour): IF loading the multi-agent run fails with a 5xx or network error, THEN the
  results page shall show an error state with a Retry action.
- AC-97 (Unwanted behaviour): IF every agent run of the multi-agent run was deleted, THEN the results page
  shall show "This multi-agent run has no agent runs left" with a link to the Configure run page.

**Columns view**
- AC-98 (Ubiquitous): The Columns view shall show one column per agent run of the multi-agent run, in
  creation order.
- AC-99 (Ubiquitous): Each column header shall show the agent name ("Deleted agent" when the agent no longer
  exists), the agent's colour marker and the run status as text with an icon (Queued, Running, Done,
  Failed, Cancelled).
- AC-100 (State-driven): WHILE a column's run is done, its header shall also show the duration, the cost and
  the score as a ring with its number.
- AC-101 (Unwanted behaviour): IF a column's run failed or was cancelled, THEN the column body shall show the
  run's error message, or the status when there is none.
- AC-102 (Ubiquitous): A column body shall list the agent's findings ordered by severity (CRITICAL, WARNING,
  SUGGESTION), then file path, then start line. Each shows the severity as icon and text, the title and
  `file:line`.
- AC-103 (State-driven): WHILE a column's run is done and has no findings, the column body shall show
  "No findings." (`client/messages/en/runs.json:7`).
- AC-104 (Ubiquitous): A column footer shall show "View trace" and the findings count as an ICU plural
  ("1 finding", "3 findings").
- AC-105 (Optional feature): WHERE a multi-agent run has more than 5 agent runs, the Columns view shall scroll
  horizontally and keep each column at least 220 px wide.
- AC-106 (Event-driven): WHEN the user activates "View trace" in a column or a tab, the app shall open the run
  trace drawer of that agent run, with the Live log while the run is queued or running and the trace once it
  has ended.

**Tabs + detail view**
- AC-107 (Ubiquitous): The Tabs view shall show one tab per agent run in creation order. Each tab label holds
  the agent name and the score number for a done run, or the status text otherwise.
- AC-108 (Event-driven): WHEN the Tabs view opens, the first tab shall be selected.
- AC-109 (Ubiquitous): The selected tab shall show a summary card with the score ring, the agent name, the
  review summary, "View trace", and the duration and cost.
- AC-110 (Ubiquitous): Below the summary card, the selected tab shall list the agent's findings as full
  finding cards, ordered as in AC-102. Each card shows severity, category, `file:lines`, confidence,
  rationale, suggested fix, Accept, Dismiss, Learn and Turn into eval case.
- AC-111 (Event-driven): WHEN the user accepts or dismisses a finding on the results page, the finding shall
  show the new state on the results page and on the PR page.
- AC-112 (Ubiquitous): The Learn action on the results page shall be unavailable (`aria-disabled`), show the
  visible hint "Memory is not available yet" and send no request when activated.
- AC-113 (Ubiquitous): "Turn into eval case" on the results page shall follow SPEC-05 AC-1 to AC-3
  (`specs/eval-pipeline.md:79-85`), using the finding's own agent.
- AC-114 (Unwanted behaviour): IF the selected tab's run failed or was cancelled, THEN the tab panel shall show
  the status, the error message and "View trace" instead of findings.

**Where agents disagree (finding groups)**
- AC-115 (Ubiquitous): The Columns view and the Tabs view shall both show the block "Where agents disagree",
  which lists the finding groups of the multi-agent run.
- AC-116 (Ubiquitous): Two findings of different agent runs of one multi-agent run shall match when all of these hold:
  - they have the same file path;
  - their line ranges overlap or are at most 3 lines apart;
  - they have the same category, or they share at least half of the distinct words of the shorter title.

  Words are lower-cased runs of letters and digits that are 3 or more characters long.
- AC-117 (Ubiquitous): The API shall build groups by taking the run's findings in the order severity
  (CRITICAL first), file path, start line, column order. Each finding joins the first existing group whose
  first finding matches it (AC-116) and that holds no finding of the same agent run yet. Otherwise the
  finding starts a new group.
- AC-118 (Ubiquitous): Every finding of the multi-agent run shall be in exactly one group, unchanged and with
  its `FindingAttribution`.
- AC-119 (Ubiquitous): The API shall build the groups without a model call, and the same stored findings
  shall always give the same groups in the same order.
- AC-120 (Ubiquitous): Each group card shall show `file:start–end`, where start is the smallest start line
  and end the largest end line of its findings. It also shows the title of the group's first finding and one
  cell per column, in column order.
- AC-121 (Ubiquitous): The cell of an agent with a finding in the group shall show the severity as text, the
  agent's original title and its original rationale. The rationale is collapsed by default and expands
  on activation.
- AC-122 (Ubiquitous): The cell of a done agent run with no finding in the group shall show "did not flag"
  and no other text.
- AC-123 (Ubiquitous): The cell of a queued, running, failed or cancelled agent run shall show "no result" and
  the run status as text.
- AC-124 (Ubiquitous): A group shall be a conflict when at least one done agent run has no finding in it, or
  when its findings have more than one severity.
- AC-125 (Ubiquitous): The "Where agents disagree" block shall order groups as follows:
  1. highest severity first;
  2. then more agents with a finding in the group first;
  3. then file path;
  4. then start line.
- AC-126 (Ubiquitous): The "Where agents disagree" block shall have a switch "Show only conflicts", off when
  the page opens.
- AC-127 (Event-driven): WHEN the user turns "Show only conflicts" on, the block shall show only the groups
  that are conflicts.
- AC-128 (State-driven): WHILE "Show only conflicts" is on and no group is a conflict, the block shall show
  "No conflicts — the agents agree on every flagged location." (`client/messages/en/runs.json:13`).
- AC-130 (State-driven): WHILE the multi-agent run has no findings, the "Where agents disagree" block shall
  show "No findings from any agent."
- AC-131 (Ubiquitous): Accepting or dismissing a finding shall not change the groups or the conflicts.

**PR page: link to the results**
- AC-129 (Optional feature): WHERE an agent run in the PR page's Agent runs tab belongs to a multi-agent run,
  its timeline entry shall show a "Multi-agent run" link to that run's results page.

**Also flagged by**
- AC-132 (Optional feature): WHERE a finding's group holds findings of other agents, the finding in the
  Columns view and in the Tabs view shall show "Also flagged by" with one chip per other agent.
- AC-133 (Event-driven): WHEN the user activates an "Also flagged by" chip, the results page shall turn
  "Show only conflicts" off if the group is hidden, scroll to that group and move focus to it.

**Retry failed agents**
- AC-134 (State-driven): WHILE the multi-agent run is not running and at least one of its agent runs failed or
  was cancelled and its agent still exists, the results page shall show "Retry failed agents (<k>)".
- AC-135 (Event-driven): WHEN the user activates "Retry failed agents", the app shall start a review with
  `agentIds` = those agents and `retryOf` = this multi-agent run, then open the new run's results page.
- AC-136 (Optional feature): WHERE a multi-agent run has a `retry_of_id`, the results page header shall show
  "Retry of" with a link to the original run's results page.

**Cancel all**
- AC-137 (State-driven): WHILE at least one agent run of the multi-agent run is queued or running, the
  results page shall show "Cancel all".
- AC-138 (Event-driven): WHEN the user activates "Cancel all", the results page shall call
  `POST /multi-agent-runs/:id/cancel` and announce "Cancelled <n> agent runs" in a polite live region.

**Accessibility and colours**
- AC-139 (Ubiquitous): The Columns/Tabs switch shall be a radio group whose selection moves with the arrow
  keys.
- AC-140 (Ubiquitous): "Show only conflicts" shall be a switch with the accessible name
  "Show only conflicts" and an exposed checked state.
- AC-141 (Ubiquitous): Every severity and run status in this feature shall be shown as text, not by colour
  alone.
- AC-142 (Event-driven): WHEN an agent run's status changes while the results page is open, a polite live
  region shall announce "<agent name>: <status>", adding "<n> findings" for a done run.
- AC-143 (Event-driven): WHEN the run trace drawer closes, focus shall return to the "View trace" control
  that opened it.
- AC-144 (Ubiquitous): Each agent checkbox in the "Run Review" dropdown and on the Configure run page shall
  have the agent name as its accessible name.
- AC-145 (Ubiquitous): An unavailable run button with a hint (AC-62) shall use `aria-disabled` and point to
  the visible hint through `aria-describedby`.
- AC-146 (Ubiquitous): Each agent shall get a colour from a fixed palette of 8 colours by its column position.
  That colour marks its column, its tab and its group cells, always next to the agent name.
- AC-147 (Ubiquitous): Every user-facing string of this feature shall come from a next-intl message file in
  `client/messages/en/`.

**e2e flow**
- AC-148 (Ubiquitous): The e2e suite shall include one flow, run by `./scripts/e2e.sh` on the hermetic stack
  after the A → B merge, that checks these steps in order and passes:
  1. it opens the app and activates the sidebar item "Multi-Agent Review";
  2. the URL path ends with `/multi-agent`;
  3. the page shows "Run a Multi-Agent Review" and "Pick a pull request first";
  4. it selects "#482 · Add rate limiting to public API endpoints" in the PR selector;
  5. the agent cards "General Reviewer", "Security Reviewer", "Performance Reviewer" and
     "Test Quality Reviewer" are visible (the enabled seeded agents, `server/src/db/seed.ts:231-275`);
  6. the run button reads "Run multi-agent review (4)".
- AC-149 (Ubiquitous): The flow of AC-148 shall use only deterministic locators. It shall not activate the run
  button or any other action that starts a review, make no model call, need no LLM key and require no
  change to the seed fixtures of `acme/payments-api` PR #482.

## Edge cases
- Seed PR #482 has no multi-agent run, and its seeded review has no batch (`specs/findings-severity-summary.md:46`).
  The Agent runs tab shows no "Multi-agent run" link (AC-129). Configure run works with it (AC-72, AC-73).
- An agent is deleted after its run: `agent_runs.agent_id` becomes null (`server/src/db/schema/runs.ts:13`).
  Its column reads "Deleted agent" (AC-99), its attribution has null `agent_id` and `agent_name` (AC-44), and
  Retry leaves it out (AC-134).
- An agent is disabled or edited after its run: the results do not change. The run keeps the provider and
  model stored at its start (`server/src/modules/reviews/service.ts:126-133`). The estimate uses only runs on the
  agent's current model (AC-47).
- One agent run of a multi-agent run is deleted from the PR timeline (`DELETE /runs/:id`): its column and its
  findings disappear from the results. When none is left, the page shows AC-97.
- A PR is deleted: its `multi_agent_runs` rows are removed (`server/src/db/schema/runs.ts:52-54`), and the results
  page shows "Multi-agent run not found" (AC-95).
- Two multi-agent runs on the same PR at the same time (two tabs): both run, each with its own parent
  (Non-goal). The same tab cannot submit twice while a start is pending (AC-67).
- More than 8 enabled agents with `all: true`: 422 `too_many_agents` (AC-9). The pickers block more than 8
  checked agents (AC-62).
- A queued agent shows `running` on the PR page and in `GET /runs/:id`, and `queued` only on the results page
  (AC-31, AC-32).
- The API restarts during a run: the runs become failed with the "Interrupted…" text (AC-28).
  `completed_at` stays null, so the wall-clock shows "—" (AC-34, AC-90). The parent status is derived (AC-33).
- The PR diff cannot be loaded: every column fails with the same message (AC-24), and the groups block shows
  AC-130.
- Every agent fails: the status is `failed` (AC-33), there are no groups (AC-130), and "Retry failed agents" is
  shown (AC-134).
- A missing provider API key or an OpenRouter 429 for one agent: only that column fails (AC-21, AC-101).
- One agent has two findings at the same location: the second one forms its own group, because a group holds
  at most one finding per agent run (AC-117).
- Only one agent has a result and the others failed: its groups are not conflicts, because a cell with
  "no result" does not count (AC-123, AC-124).
- Many findings (8 agents with dozens of findings each): there is no paging. Columns scroll horizontally past
  5 agents (AC-105). "Show only conflicts" narrows the groups block (AC-127).
- A long title or rationale: the full text stays reachable, through the expanded card (AC-110) and the
  expanded group cell (AC-121).
- The PR head changes after the run: the results stay as stored (Non-goal). Re-run to refresh.
- CI runs (`source = 'ci'`, SPEC-07) have no PR link and `multi_agent_run_id` NULL. Every multi-agent read and
  the estimate ignore them (AC-40, AC-47).
- A user decision (Accept, Dismiss) does not move a finding between groups (AC-131).
- Runs created before migration 0019 keep `multi_agent_run_id` NULL, and there is no backfill. Their findings
  read back with `multi_agent_run_id: null` (AC-43), and the Agent runs tab shows no link for them (AC-129).
- A results URL whose `:repoId` differs from the run's repo: the page still shows the run. PR links use the
  run's own repo id from `GET /multi-agent-runs/:id` (AC-29).

## Non-functional requirements
- Freshness: while the results page is open, a status change of an agent run shall appear on the page within
  3 s (AC-93).
- Concurrency: at most 4 agents of one request run at the same time (AC-18). There is no limit across
  requests (Non-goal).
- Cost: this feature adds no model call type. A multi-agent run costs the sum of its agents' own review calls
  and at most one intent call (AC-20, AC-41, AC-119).
- Determinism: groups, their order and conflicts depend only on the stored findings (AC-119).
- Security: every new route is workspace-scoped (AC-10, AC-11, AC-13, AC-38). Text from findings and PRs is
  handled as described under Untrusted inputs.
- Accessibility: AC-139 to AC-147.
- Measurement (course lab): the same PR is reviewed with 1 agent and with 3 agents. For each run, the PR
  description and the `docs/retros/ledger.md` row record the wall-clock time, the total tokens, the total
  cost, the findings count and any failed agents, read from the results page (AC-90). No target number is
  set, and the numbers are not adjusted to an expected ratio.

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Pull requests of the active repo | reused: PR list | `GET /repos/:id/pulls` | on page load | AC-86; error AC-87 |
| Agents (name, description, enabled) | reused: agents list | `GET /agents` | on page load or dropdown open | AC-68, AC-85 |
| Per-agent estimate | deterministic: median of the last 10 done `source='local'` runs on the current model | `agent_runs` via `GET /agents/run-estimates` | on page load | "no estimate yet" (AC-60, AC-76, AC-88) |
| Agent review per run | reused: review pipeline (reviewer-core). The agent's own model calls (1 per run with `single-pass`), no new call type | reviewer-core → OpenRouter | once per agent run | column failed (AC-21, AC-101) |
| PR intent | reused: intent layer, at most 1 LLM call per request (cached per PR) | intent service | once per request | review runs without intent (best effort, `server/src/modules/reviews/run-executor.ts:122-126`) |
| PR diff | reused: diff loader | GitHub patches or local clone | once per request | every run failed (AC-24) |
| Column data (status, error, score, summary, tokens, cost, grounding, findings) | deterministic | `agent_runs`, `reviews`, `findings` via `GET /multi-agent-runs/:id` | updated within 3 s while running (AC-93) | AC-97, AC-101 |
| Queued state | deterministic: the executor's in-memory queue | API memory | live | after an API restart: failed (AC-28) |
| Finding groups and conflicts | deterministic: AC-116, AC-117, AC-124 | findings of the multi-agent run | computed on every read | AC-130 |
| Totals (wall-clock, tokens, cost) | deterministic | `multi_agent_runs.ran_at`, `completed_at`, `agent_runs` | on read | "—" (AC-90) |
| Run trace and Live log | reused: run trace | `run_traces` via `GET /runs/:id/trace`, RunBus via `GET /runs/:id/events` | live, then stored | existing drawer messages (`client/messages/en/runs.json:83-85`) |
| Finding attribution | deterministic | `reviews.run_id` → `agent_runs` (agent, `source`, `multi_agent_run_id`), `agents.name` | on read | nulls (AC-44) |
| Retry link | deterministic | `multi_agent_runs.retry_of_id` | on read | no link (AC-136) |

## Untrusted inputs
- Finding titles, rationales and suggestions are LLM output derived from PR diffs. In finding cards they are
  rendered through the existing Markdown renderer, as `FindingCard` does today. Mini cards, group titles,
  group cells and chips show them as plain text. They are never treated as instructions.
- The grouping rule reads finding titles and categories only as data to compare words (AC-116). No finding
  text goes into any prompt.
- PR titles, agent names and agent descriptions are shown as plain text.
- Provider error messages in failed columns are shown as plain text.
- The trace drawer keeps its current handling of prompts, raw output and log lines.

## Modules and external contract
Client and API talk over HTTP. A review starts synchronously (the response returns the run ids) and runs in
the background. The results page refreshes the multi-agent run while any agent is queued or running.

```mermaid
sequenceDiagram
  participant UI as Client (PR page picker, Configure run, Results)
  participant API as API (reviews)
  participant DB as Postgres
  participant SRC as GitHub / local clone
  participant CORE as reviewer-core
  participant LLM as OpenRouter
  UI->>API: POST /pulls/:id/review {agentIds}
  API->>DB: insert multi_agent_runs + agent_runs (one transaction)
  API-->>UI: 200 {runs, multi_agent_run_id}
  UI->>UI: open the results page
  API->>SRC: load the PR diff (once)
  API->>LLM: PR intent (once, cached)
  par at most 4 agents at a time
    API->>CORE: review with one agent
    CORE->>LLM: review call(s)
    CORE-->>API: findings kept by the grounding gate
    API->>DB: review, findings, run status, trace
  end
  API->>DB: completed_at
  loop while an agent is queued or running
    UI->>API: GET /multi-agent-runs/:id
    API->>DB: runs, reviews, findings
    API-->>UI: columns + groups (no model call)
  end
  UI->>API: GET /runs/:id/trace, GET /runs/:id/events (View trace)
```

What the user sees when a hop fails:
- The start returns 400, 404, 422 or 429 → toast with the envelope message (AC-70).
- The diff fails to load → all columns failed (AC-24).
- A model or provider call fails, or a key is missing → only that column fails (AC-21).
- The API restarts → the runs are interrupted (AC-28).
- A results read returns 404 → "Multi-agent run not found" (AC-95).
- A results read returns 5xx or a network error → error state with Retry (AC-96).

### Routes
| Route | Change | Response contract | Errors |
|---|---|---|---|
| `POST /pulls/:id/review` | body gains `agentIds`, `retryOf`; response gains `multi_agent_run_id` | `ReviewRunResponse` | 400 `invalid_run_request`, 404, 422 `validation_error` / `too_many_agents`, 429 (10/min) |
| `GET /multi-agent-runs/:id` | new | `MultiAgentRun` | 404, 422 |
| `GET /pulls/:id/multi-agent-runs` | new | `MultiAgentRunSummary[]` | 404, 422 |
| `POST /multi-agent-runs/:id/cancel` | new | `MultiAgentCancelResult` | 404, 422 |
| `GET /agents/run-estimates` | new | `AgentRunEstimate[]` | none beyond the global envelope |
| `GET /pulls/:id/runs` | each `RunSummary` gains `multi_agent_run_id` | `RunSummary[]` | unchanged |
| `GET /pulls/:id/reviews`, `GET /runs/:id` | every finding gains `FindingAttribution` | `ReviewRecord[]`, `RunDetail` | unchanged |

The client routes are `/repos/:repoId/multi-agent?pr=<number>&agents=<id,…>` (Configure run) and
`/repos/:repoId/multi-agent/:runId?view=columns|tabs` (results). The exact contract and schema changes are
listed in the appendix "Shared changes for the contracts-first commit".

### Ownership of worktree A
Worktree `../devdigest-review`, branch `feat/multi-agent-review`, starting from `lab-L07` after the
contracts-first commit.
- A owns:
  - `server/src/modules/reviews/**` (executor, service, routes, repository) and any new module folder it
    creates for multi-agent reads, with their tests in `server/test/`;
  - `client/src/app/repos/[repoId]/pulls/[number]/**` (PR page) and the new
    `client/src/app/repos/[repoId]/multi-agent/**`;
  - components it promotes to `client/src/components/<name>/` (for example the run trace drawer or the
    finding card);
  - `client/src/lib/hooks/reviews.ts` and a new multi-agent hook file in `client/src/lib/hooks/`;
  - `client/messages/en/runs.json` and `client/messages/en/prReview.json`;
  - its new e2e flow `e2e/specs/<next free number>-multi-agent-review.flow.json` (AC-148).
- A never touches:
  - `server/src/modules/ci/**` and `agent-runner/**`;
  - both copies of `@devdigest/shared` (`server/src/vendor/shared/**`, `client/src/vendor/shared/**`);
  - `server/src/db/schema/**` and `server/src/db/migrations/**`;
  - `client/src/vendor/ui/nav.ts`, `client/messages/en/shell.json` and `client/messages/en/ci.json`.
- Shared files that both worktrees may append to (each adds only its own lines; B resolves conflicts when it
  rebases): `server/src/modules/index.ts`, `server/src/platform/container.ts`,
  `client/src/components/showcase/Showcase.tsx`, `server/README.md` (API map), `docs/design/README.md`
  (screen status rows).

### Shared contracts and who changes them
- Only the main session changes shared contracts, the DB schema, migrations and navigation. It makes these
  changes in the contracts-first commit on `lab-L07` before the worktrees start (appendix below).
- If worktree A needs another shared change, it stops and reports it. The main session amends `lab-L07`,
  and both worktrees rebase.
- `FindingAttribution` is the contract SPEC-07 reads. Export to CI writes `agent_runs` rows with
  `source = 'ci'`, no PR link and `multi_agent_run_id` NULL, plus `run_traces` and `ci_runs`. It writes no
  reviews or findings. Every column added for this feature is therefore nullable.

### Merge order
1. A merges into `lab-L07` first.
2. B rebases onto the updated `lab-L07`, reruns its checks and merges.
3. `lab-L07` goes to `main` through one PR on the fork.

### Verification
Run in worktree A. Its `.env` points `DATABASE_URL` at the database `devdigest_review` and sets the API
port 3011, the web port 3010 and `NEXT_PUBLIC_API_BASE=http://localhost:3011`.

```sh
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test                    # testcontainers, own Postgres
cd server && bash ../.claude/skills/onion-architecture/scripts/check-boundaries.sh
cd server && pnpm verify:l06                                  # eval pipeline (Turn into eval case is reused)
cd client && pnpm test && pnpm typecheck
cd mcp && npm test && npm run typecheck                       # consumer of POST /pulls/:id/review and GET /runs/:id
cd reviewer-core && npm test && npm run typecheck             # guard: this feature does not change it
cd server && pnpm dev                                         # API on 3011 (from .env)
cd client && pnpm exec next dev -p 3010                       # web on 3010
```

Manual check at http://localhost:3010:
- run 3 agents on the demo PR;
- confirm the live columns, groups, "did not flag", "Show only conflicts", View trace, Retry and Cancel all;
- record the 1-agent vs 3-agent numbers (NFR "Measurement").

Run `./scripts/e2e.sh` only after the A → B merge, on its own ports. It includes the new Multi-Agent Review
flow (AC-148, AC-149). Running after both features have landed, the flow also guards the shared sidebar
navigation.

## Design references
- `docs/design/screen_multiagent.jsx` → `ScreenMultiAgent`:
  - `RunConfig`, artboards `ma-config` and `ma-config-empty` (`docs/design/canvas.jsx:140-144`);
  - `ColumnsView` and `ConflictsSection`, artboard `ma-cols` (`docs/design/canvas.jsx:146-147`);
  - `TabsView`, artboard `ma-tabs` (`docs/design/canvas.jsx:149-150`);
  - the no-agents state, artboard `e-ma` (`docs/design/canvas.jsx:206-207`).
- `docs/design/components2.jsx` → `RunReviewDropdown` (`:24-65`) and `LiveLogStream` (`:99-118`).
- `docs/design/findings.jsx` → `ActionRow`, with Accept, Dismiss, Learn and Turn into eval case (`:19-25`).
- `docs/design/chrome.jsx` → the GLOBAL nav section (`:15-20`).
- Lab renders of the same design (outside the repo), in `D:\AgenticEngeneringCource\L07-designs\`:
  - `lab-image-24.png`: PR page dropdown "Pick agents to run";
  - `lab-image-25.png`: Configure run with no PR chosen;
  - `lab-image-26.png`: Configure run with agent cards and estimate;
  - `lab-image-27.png`: Columns view and "Where agents disagree";
  - `lab-image-28.png`: Tabs + detail.
- Deviations from the design:
  - "fan-out via worktrees" (`screen_multiagent.jsx:49`) and "parallel fan-out" become "up to 4 in parallel".
  - The notes of agents that did not flag are dropped.
  - Persona icons and colours become a palette by column position (AC-146).
  - The agent card text is the agent's description, not a review summary.
  - "Reply to author" is not built, and Learn is unavailable.
  - The static "~6s" hints become real medians.
  - The no-agents copy follows `client/messages/en/runs.json:132-135`, not the design's "No agents selected".
- What the design does not cover:
  - groups of similar findings (shown inside "Where agents disagree");
  - queued, running, failed, cancelled and partial column states;
  - loading and error states, and "not found";
  - Retry failed agents and Cancel all;
  - the "Also flagged by" chips;
  - the PR timeline link;
  - the cap of 8 agents (`docs/design/README.md:169-172` lists partial results and concurrent runs as
    systemic gaps).

## Open questions
- None.

## Appendix: shared changes for the contracts-first commit
The main session makes all of these on `lab-L07` before the worktrees start. Every contract change goes into
both copies, `server/src/vendor/shared/contracts/` and `client/src/vendor/shared/contracts/`, so that the
parity check stays clean. Export to CI adds its own items to the same commit and the same migration.

1. `platform.ts`, `RunRequest`:
   - keep `agentId?: string` and `all?: boolean`;
   - add `agentIds?: string[]`: uuids, 1 to 8 entries, no duplicates (a schema violation → 422,
     AC-8);
   - add `retryOf?: string`: a uuid.
   The rule "exactly one of `agentId`, `agentIds`, `all: true`" and "`retryOf` only with `agentIds`" →
   400 `invalid_run_request` (AC-7, AC-12) is enforced by the service, not by the schema.
2. `review-api.ts`:
   - new `FindingAttribution`: `agent_id`, `agent_name`, `run_id`, `multi_agent_run_id` as
     `z.string().nullish()`, and `source` as `z.enum(['local','ci']).nullish()`;
   - `FindingRecord` gains these 5 fields (nullish, AC-45);
   - `ReviewRunResponse` gains `multi_agent_run_id: z.string().nullable()`;
   - `RunStatus` stays unchanged: there is no `queued` (AC-32).
3. `trace.ts`, `RunSummary`: gains `multi_agent_run_id: z.string().nullish()` (AC-52).
4. `observability.ts`. Today only the two contract copies use these types (verified with grep):
   - New `MultiAgentColumnStatus = z.enum(['queued','running','done','failed','cancelled'])`.
   - `AgentColumn`:
     - `run_id: string`;
     - `agent_id`, `agent_name`, `provider`, `model` as `string | null`;
     - `status: MultiAgentColumnStatus`;
     - `error`, `verdict`, `summary`, `grounding`, `review_id` as `string | null`;
     - `score`, `duration_ms`, `tokens_in`, `tokens_out` as `int | null`;
     - `cost_usd: number | null`;
     - `findings: FindingRecord[]` (with attribution).

     `AgentColumnFinding` is removed.
   - New `GroupTake`:
     - `run_id: string`, `agent_id: string | null`, `agent_name: string | null`;
     - `stance: z.enum(['flagged','did_not_flag','no_result'])`;
     - `finding_id: string | null`;
     - `severity: Severity | null`;
     - `run_status: MultiAgentColumnStatus`.
   - New `FindingGroup`:
     - `id: string` (the id of its first finding);
     - `file: string`, `start_line: int`, `end_line: int`;
     - `title: string`;
     - `max_severity: Severity`;
     - `flagged_count: int`;
     - `is_conflict: boolean`;
     - `findings: FindingRecord[]` (at most one per agent run);
     - `takes: GroupTake[]` (one per column, in column order).
   - Remove `Conflict` and `ConflictTake`. They are replaced by `FindingGroup` and `GroupTake`.
   - New `MultiAgentRunStatus = z.enum(['running','done','partial','failed'])`.
   - `MultiAgentRun`:
     - `id`, `pr_id`, `repo_id`: `string`;
     - `pr_number: int`, `pr_title: string`;
     - `ran_at: string`, `completed_at: string | null`;
     - `retry_of_id: string | null`;
     - `status: MultiAgentRunStatus`;
     - `agent_count: int`;
     - `wall_clock_ms: int | null`;
     - `total_tokens: int`;
     - `total_cost_usd: number | null`;
     - `columns: AgentColumn[]`;
     - `groups: FindingGroup[]`.

     `total_duration_ms` and `conflicts` are removed.
   - New `MultiAgentRunSummary`:
     - `id`, `pr_id`: `string`;
     - `ran_at: string`, `completed_at: string | null`;
     - `status: MultiAgentRunStatus`;
     - `agent_count: int`;
     - `wall_clock_ms: int | null`;
     - `total_cost_usd: number | null`;
     - `retry_of_id: string | null`.
   - New `MultiAgentCancelResult = { cancelled: int }`.
   - New `AgentRunEstimate`:
     - `agent_id: string`;
     - `model: string`;
     - `sample_size: int` (0 to 10);
     - `median_duration_ms: int | null`;
     - `median_cost_usd: number | null`.
   - Update the file's header comment: the routes are `POST /pulls/:id/review`, `GET /multi-agent-runs/:id`,
     `GET /pulls/:id/multi-agent-runs`, `POST /multi-agent-runs/:id/cancel` and `GET /agents/run-estimates`.
5. `server/src/db/schema/runs.ts` plus ONE migration `0019`, made with `pnpm db:generate`. It holds A's
   columns and B's columns; all of A's columns are nullable:
   - `agent_runs.multi_agent_run_id uuid NULL`, foreign key to `multi_agent_runs.id` ON DELETE SET NULL,
     with an index on the column;
   - `multi_agent_runs.completed_at timestamptz NULL`;
   - `multi_agent_runs.retry_of_id uuid NULL`, self foreign key to `multi_agent_runs.id` ON DELETE SET NULL.

   Nothing changes in `reviews` or `findings`: attribution is computed on read. `agent_runs.batch_id` and
   `agent_runs.source` stay as they are.
6. `client/src/vendor/ui/nav.ts`: add a third `NAV` group `{ section: "GLOBAL", items: [...] }` after
   "SKILLS LAB", with
   `{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users", href: "/repos/:repoId/multi-agent" }`.
   Export to CI adds its `ci-runs` item to the same group.
   - `client/messages/en/shell.json` needs no change: the labels `multi-agent` and `ci-runs` already exist
     (`:26`, `:28`).
   - `client/src/components/app-shell/helpers.ts` needs no change: `activeKeyFor` already maps
     `/multi-agent` and `/ci-runs` (`:28`, `:38`).
