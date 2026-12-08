# Spec: PR Why + Risk Brief
Spec ID: SPEC-02
Status: approved
Supersedes: specs/blast-radius.md (only the placement in R1, "a Blast radius section under `IntentCard`": the Blast radius card now stands beside the Intent card; every other requirement of that spec stays in force); specs/devdigest-mcp.md (only the tool count and tool list in Scope, line 16, and R9, line 302: six tools, `get_pr_brief` added; every other requirement of that spec stays in force)

## Problem and user
A reviewer often opens someone else's pull request cold: they do not know why the change exists,
what in it is risky, or which file to read first. DevDigest already answers parts of this in
separate blocks: Intent (L03) explains the purpose, Smart Diff (L03) orders files by role, Blast
Radius (L04) shows what else the change can affect. Nothing joins them, nothing names the concrete
risks of the PR, and nothing says where to start reading. Course task L05 ("PR Why + Risk Brief",
P1/P2/P3 criteria) asks for one PR Brief on the Overview tab. It adds two model-written parts:
Risk areas, each tied to a file, and Review focus, a list of `file:line — reason` items to read
first. One model call writes them from facts the server has already computed. The model never
reads diff code, and the server rejects paths it cannot verify. Today a reviewer has to collect
these facts by hand from three blocks and the diff.

## Goals / Non-goals
- Goal: show a PR Brief on the Overview tab with a summary (what the PR does and why), Risk areas
  (each with a title and a file) and Review focus (`file:line — reason`, in reading order), beside
  the existing Intent and Blast radius blocks.
- Goal: generate the brief on demand with exactly one model request. The request carries
  pre-computed facts only (stored intent, blast-radius summary and caller files, per-file diff
  stats with Smart Diff roles and changed ranges, PR title and description, attached specs) and
  stays within 8,000 tokens (`cl100k_base`). Diff hunk bodies never reach the model.
- Goal: reject every risk file reference and every Review focus item whose path is neither in the PR
  nor in its blast map, so no invented path reaches the user.
- Goal: cache the brief per PR with the head SHA it was built for. A reload shows it without a model
  call, a new commit marks it outdated, and a refresh action regenerates it.
- Goal: take a reviewer from a Review focus item or a risk straight to the file and line on the
  Files changed tab, through a URL that survives reload and Back.
- Goal: make the brief accountable on screen: which inputs were missing or cut, how many items were
  removed, which model ran, tokens in→out, cost and when the brief was generated.
- Goal: show the verdict, findings and PR score of the newest review in the brief banner.
- Goal: let Claude Code read a stored brief through a read-only MCP tool `get_pr_brief`, and cover
  the brief's empty state with an e2e flow.
- Goal: make the `risk_brief` feature model default to the OpenRouter model the dev setup already
  uses, so generation works with the configured key.
- Non-goal: the "Prior PRs touching these files" accordion. `history` in the brief stays empty
  (`specs/blast-radius.md:32`, task: "для брифу він не потрібен").
- Non-goal: generating a brief without the user's action: not on page open, not after a new commit,
  not after a review run, not from the MCP tool.
- Non-goal: a new GitHub read during generation. Linked issues and PRs are represented by what the
  Intent Layer already read.
- Non-goal: sending diff hunk bodies or source files to the model. Only spec documents are sent as
  text.
- Non-goal: brief history or versions. One brief per PR, replaced on each successful generation.
- Non-goal: a DB migration or new columns. `pr_brief` already exists, and the SHA and metadata live
  inside its JSON.
- Non-goal: changing the Intent card's or Blast radius card's own data, the Smart Diff
  classification, the review pipeline, `INJECTION_GUARD`, the grounding gate, the score formula, or
  the seed fixtures (`acme/payments-api` PR #482).
- Non-goal: updating `pull_requests.head_sha` from `GET /pulls/:id`. Polling stays the only writer,
  and the resulting lag is accepted (see Edge cases).
- Non-goal: the provenance tooltip on the banner's info icon and Markdown rendering of model text;
  both are shown in the design but were not requested.
- Non-goal (process, tracked outside this spec): committing spec.md and plan.md before the code, the
  cross-model plan review note, the plan-verifier report, the workflow-retro and cost report, the PR
  description and the 1–3 minute demo video. These are course deliverables, not product behaviour.

## User stories
- As a reviewer, I want to open a PR's Overview and see a PR Brief block with a Generate brief
  button while no brief exists, so that I can ask for one when I need it.
- As a reviewer, I want the brief to tell me in a few sentences what the PR does and why, which
  risks it carries (each tied to a file) and which lines to read first, so that I can start a cold
  review in the right place.
- As a reviewer, I want to click a Review focus item and land on that file and line in Files
  changed, so that I do not search the diff by hand.
- As a reviewer, I want the brief to appear immediately after a reload, without a new generation,
  and to regenerate it with a refresh button when the PR changed, so that I pay for a model call only
  when I choose to.
- As a Claude Code user, I want to read a PR's stored brief through the `devdigest` MCP server, so
  that I can use it while reviewing from the terminal.

## Acceptance criteria (EARS)
Terms used below:
- **Generation**: one handling of `POST /pulls/:id/brief` that reaches the model request.
- **Current head SHA**: the PR's `pull_requests.head_sha` in the DB (written by polling).
- **PR file set**: the paths of the PR's `pr_files` rows at generation time (server-side, used only
  by the generation and its validation).
- **Loaded file set**: the paths of `files[]` in the PR detail (`GET /pulls/:id`) that the PR page
  has loaded (client-side, used by the navigation ACs). It can differ from the PR file set of a
  stored brief after a new commit.
- **Blast file set**: every `changed_symbols[].file`, `downstream[].file` and
  `downstream[].callers[].file` of the PR's blast map read during the generation. The set is empty
  when no map could be read.
- **Allowed paths**: the union of the PR file set and the blast file set.
- **Changed ranges** of a file: the new-side line ranges `start … start + length − 1` taken from the
  `@@ -a,b +start,length @@` headers of the file's stored patch.
- **Spec documents**: the documents attached for the PR's repo to any enabled agent of the
  workspace, directly or through that agent's enabled skills (the collection rule of SPEC-01 AC-57),
  each path once, sorted by path in ascending order.
- **Rendered line**: a line the Files changed viewer shows on the new (right) side of a file's diff.

**Overview layout and states**
- AC-1 (State-driven): WHILE a brief is shown, the Overview tab shall show, from top to bottom: the
  "PR Brief" section, a two-column row with the Intent card on the left and the Blast radius card on
  the right, the "Review focus — read these first" card at full width, and the Description section
  (shown only when the PR has a description, as today).
- AC-2 (State-driven): WHILE a brief is shown, the Intent card shall contain a "Risk areas" section
  below its scope lists.
- AC-3 (State-driven): WHILE the PR has no stored brief and no generation is in progress, the PR
  Brief section shall show the text "No brief yet", the text "Generate a Why+Risk brief for this
  PR." and a "Generate brief" button.
- AC-4 (State-driven): WHILE the PR has no stored brief and no generation is in progress, the
  Overview tab shall show the PR Brief section, then the two-column row of AC-1, then the
  Description section, without the Risk areas section and without the Review focus card.
- AC-5 (Ubiquitous): The Intent card and the Blast radius card shall keep loading and showing their
  own data from `GET /pulls/:id/intent` and `GET /pulls/:id/blast` whether or not a brief exists.
- AC-6 (Event-driven): WHEN the user activates "Generate brief", the client shall send one
  `POST /pulls/:id/brief`.
- AC-7 (State-driven): WHILE a generation of a PR without a stored brief is in progress, the PR
  Brief section, the Risk areas section and the Review focus card shall show skeleton placeholders
  inside an element with `role="status"` and an accessible label.
- AC-8 (State-driven): WHILE a generation of a PR with a stored brief is in progress, the Overview
  tab shall keep showing the stored summary, risks and Review focus items.
- AC-9 (State-driven): WHILE a generation is in progress, the "Generate brief" button and the
  refresh button shall be disabled and show a progress indicator.
- AC-10 (Event-driven): WHEN a generation succeeds, the Overview tab shall show the new brief
  without a page reload.
- AC-11 (Event-driven): WHEN the PR page loads and the PR has a stored brief, the Overview tab shall
  show that brief from `GET /pulls/:id/brief` without sending `POST /pulls/:id/brief`.
- AC-12 (Event-driven): WHEN the user activates the refresh button (accessible name "Regenerate
  brief"), the client shall send one `POST /pulls/:id/brief`.
- AC-13 (Event-driven): WHEN the Overview tab loads while a generation of the PR is in progress on
  the server, the Overview tab shall show the generating state of AC-7 or AC-8.
- AC-14 (State-driven): WHILE `GET /pulls/:id/brief` reports a generation in progress, the client
  shall repeat that request every 4 seconds until it reports none (the interval run history uses
  while a run is running, `client/CLAUDE.md` Gotchas).

**Generation (server)**
- AC-15 (Event-driven): WHEN `POST /pulls/:id/brief` is received for a PR of the caller's
  workspace, the API shall send exactly one request to the model (no repair re-prompt).
- AC-16 (Ubiquitous): The brief generation shall use the provider and model that Settings → Feature
  models resolves for `risk_brief` (workspace override, else the built-in default).
- AC-17 (Ubiquitous): The brief generation shall read the PR's intent only from the stored
  `pr_intent` row and shall start no intent computation.
- AC-18 (Event-driven): WHEN a `POST /pulls/:id/brief` arrives while a generation of the same PR in
  the same workspace is in progress, the API shall answer it with the result of the generation in
  progress, without another model request.
- AC-19 (Unwanted behaviour): IF more than 5 `POST /pulls/:id/brief` requests arrive from one
  client within one minute, THEN the API shall answer the extra requests with HTTP 429.
- AC-20 (Unwanted behaviour): IF the model request does not complete within 120 seconds, THEN
  `POST /pulls/:id/brief` shall answer 502 `external_service_error`.
- AC-21 (Unwanted behaviour): IF the model request fails or its output does not match the output
  schema of AC-41, THEN `POST /pulls/:id/brief` shall answer 502 `external_service_error`.
- AC-22 (Unwanted behaviour): IF a generation fails, THEN the PR's stored brief shall stay
  unchanged.
- AC-23 (Unwanted behaviour): IF the API key of the provider resolved for `risk_brief` is not
  configured, THEN `POST /pulls/:id/brief` shall answer 500 `config_error` without a model request.
- AC-24 (Unwanted behaviour): IF the PR id is unknown or belongs to another workspace, THEN
  `GET /pulls/:id/brief` and `POST /pulls/:id/brief` shall answer 404 `not_found`.
- AC-25 (Unwanted behaviour): IF the PR id is not a UUID, THEN `GET /pulls/:id/brief` and
  `POST /pulls/:id/brief` shall answer 422 `validation_error`.
- AC-26 (Ubiquitous): The API shall start a generation only on `POST /pulls/:id/brief`.
- AC-27 (Ubiquitous): The API shall make no GitHub request during a generation.
- AC-28 (Ubiquitous): The system message of the brief request shall end with
  `OUTPUT_LANGUAGE_RULE` from `@devdigest/reviewer-core`.

**Model input**
- AC-29 (Ubiquitous): The brief request (system and user messages together) shall contain at most
  8,000 tokens, counted with the server tokenizer (`cl100k_base`).
- AC-30 (Ubiquitous): The brief request shall contain no line of a diff hunk body.
- AC-31 (Ubiquitous): The brief request shall add its input parts in this order, each only as far
  as the remaining budget allows: (1) system prompt, (2) PR title, (3) intent part, (4) per-file
  stats, (5) blast part, (6) PR description, (7) spec documents.
- AC-32 (Ubiquitous): The intent part shall contain the stored intent's text, its in-scope and
  out-of-scope items, and the kind, reference and status of each source the Intent Layer read.
- AC-33 (Ubiquitous): The per-file stats part shall give, for each changed file, its path, its Smart
  Diff role, its additions, its deletions and its changed ranges.
- AC-34 (Ubiquitous): The blast part shall contain the blast map's `summary`, `degraded` and
  `reason`, the file of each changed symbol, and each caller as `file:line`.
- AC-35 (Ubiquitous): The PR description part shall contain at most the first 4,000 characters of
  the description.
- AC-36 (Ubiquitous): The spec documents part shall contain each sent spec document's text as its
  own untrusted block labelled with its path, in spec-document order.
- AC-37 (Unwanted behaviour): IF a list part (per-file stats, blast callers) does not fit the
  remaining budget, THEN the request shall contain only its leading items that fit.
- AC-38 (Unwanted behaviour): IF a text part (PR description, one spec document) does not fit the
  remaining budget, THEN the request shall contain that text cut at the remaining budget and no part
  after it.
- AC-39 (Ubiquitous): The brief record shall contain one missing-data note for each condition of
  the table "Missing-data notes" (section Modules and external contract) that holds during the
  generation.
- AC-40 (Ubiquitous): The server code shall build the missing-data notes; the model output shall
  not contribute to them.

**Model output, validation and limits**
- AC-41 (Ubiquitous): The output schema of the brief request shall require `summary` (string),
  `risks[]` with `kind`, `title`, `explanation`, `severity` (`high | medium | low`) and `file_refs[]`,
  and `review_focus[]` with `file`, `line` (integer ≥ 1) and `reason`.
- AC-42 (Ubiquitous): The output schema shall restrict a risk's `kind` to `security`,
  `db_migration`, `breaking_api`, `perf`, `deps`, `config` and `other`.
- AC-43 (Ubiquitous): The API shall accept a risk file reference only in the form `path`,
  `path:start-end` with integers 1 ≤ start ≤ end, or `path:n` with an integer n ≥ 1, and shall store
  a `path:n` reference as `path:n-n`.
- AC-44 (Event-driven): WHEN the model output arrives, the API shall remove each risk file reference
  that is malformed or whose path is not exactly equal to an allowed path.
- AC-45 (Event-driven): WHEN the model output arrives, the API shall remove each risk left without a
  file reference after AC-44.
- AC-46 (Event-driven): WHEN the model output arrives, the API shall remove each Review focus item
  whose `file` is not exactly equal to an allowed path.
- AC-47 (Ubiquitous): The API shall keep a Review focus item whose line lies outside every changed
  range of its file.
- AC-48 (Ubiquitous): After AC-44 to AC-46, the API shall keep at most the first 6 risks and the
  first 8 Review focus items in model order.
- AC-49 (Ubiquitous): The brief record shall contain the number of risks removed by AC-45 and the
  number of Review focus items removed by AC-46.
- AC-50 (Ubiquitous): The brief record's `history` shall be `{ history: [] }`.

**Storage, cache and staleness**
- AC-51 (Event-driven): WHEN a generation succeeds, the API shall replace the PR's `pr_brief` row
  with the new brief record. The record contains the head SHA that the generation read as the
  current head SHA.
- AC-52 (Ubiquitous): `GET /pulls/:id/brief` shall make no model request and no GitHub request.
- AC-53 (Ubiquitous): `GET /pulls/:id/brief` shall answer 200 with `{ brief, generating }`, where
  `brief` is the stored brief record (`PrBriefRecord`) or `null` when none is stored, and
  `generating` is a boolean.
- AC-54 (State-driven): WHILE a generation of the PR is in progress in the API process,
  `GET /pulls/:id/brief` shall answer with `generating: true`.
- AC-55 (Ubiquitous): `GET /pulls/:id/brief` and `POST /pulls/:id/brief` shall set the record's
  `stale` to true exactly when its stored head SHA differs from the current head SHA.
- AC-56 (State-driven): WHILE the shown brief is stale, the PR Brief section shall show the badge
  "Outdated: new commits since this brief" next to the refresh button.
- AC-57 (Unwanted behaviour): IF the stored `pr_brief` row does not match the brief record contract,
  THEN `GET /pulls/:id/brief` shall answer `brief: null` and write a warning to the log, and the next
  successful generation shall replace that row (AC-51).

**Brief display**
- AC-58 (Ubiquitous): The Overview tab shall render every model-written text (summary, risk
  titles, explanations, Review focus reasons) as plain text, without HTML or Markdown
  interpretation, wrapped and not truncated.
- AC-59 (State-driven): WHILE a brief is shown, the PR Brief section shall show the brief's summary.
- AC-60 (State-driven): WHILE a shown brief has missing-data notes, the PR Brief section shall list
  every note below the summary.
- AC-61 (State-driven): WHILE the dropped counts of the shown brief add up to N > 0, the PR Brief
  section shall show "N items removed: file not in this PR or its blast radius" (ICU plural).
- AC-62 (State-driven): WHILE a brief is shown, the PR Brief section shall show a footer with the
  model, tokens in→out in the form `8.2K→1.3K`, the cost in US dollars and the moment of generation
  (`generated_at`, in the format of the Intent card footer's computed time).
- AC-63 (Unwanted behaviour): IF the brief's `cost_usd` is null, THEN the footer shall show the
  tokens without a cost.
- AC-64 (Ubiquitous): The Risk areas section shall show each risk with an icon for its kind, its
  title, its severity as text and its first file reference.
- AC-65 (Ubiquitous): The Risk areas section shall colour a risk's icon with the severity colour of
  the design: high `var(--crit)`, medium `var(--warn)`, low `var(--info)`.
- AC-66 (Ubiquitous): The Risk areas section shall order risks high, then medium, then low, keeping
  model order within a severity.
- AC-67 (Unwanted behaviour): IF a risk's kind is not one of the seven values of AC-42, THEN the Risk
  areas section shall show the icon of `other` for it.
- AC-68 (Event-driven): WHEN the user activates a risk's expand control, the Risk areas section
  shall show that risk's explanation and all its file references.
- AC-69 (Unwanted behaviour): IF the shown brief has no risks, THEN the Risk areas section shall show
  "No notable risks flagged.".
- AC-70 (Ubiquitous): The Review focus card shall show a badge with the number of its items.
- AC-71 (Ubiquitous): The Review focus card shall show each item as `path:line — reason`, in model
  order.
- AC-72 (Unwanted behaviour): IF the shown brief has no Review focus items, THEN the Review focus card
  shall show "No review focus items.".

**Verdict banner**
- AC-73 (Optional feature): WHERE the PR's newest review (newest `created_at`, as the Agent runs tab
  lists reviews) has a verdict, the PR Brief section shall show that review's verdict label, findings
  count with blockers, agent name badge and PR score ring next to the brief's summary.
- AC-74 (Ubiquitous): The PR Brief section shall count blockers as the Agent runs tab does: findings
  of severity CRITICAL that are not dismissed.
- AC-75 (Unwanted behaviour): IF the PR has no review or its newest review has no verdict, THEN the
  PR Brief section shall show the summary and the refresh button without verdict, counts or score.

**Navigation to Files changed**
- AC-76 (Event-driven): WHEN the user activates a Review focus item whose file is in the loaded file
  set, the page shall open `?tab=diff&file=<path>&line=<line>` as a new browser history entry.
- AC-77 (Event-driven): WHEN the user activates the main part of a risk whose first file reference
  has a path in the loaded file set, the page shall open `?tab=diff&file=<path>&line=<start>`
  (without `line` for a plain `path` reference) as a new browser history entry.
- AC-78 (Event-driven): WHEN the user activates a file reference inside an expanded risk and its path
  is in the loaded file set, the page shall open `?tab=diff&file=<path>&line=<start>` (without `line`
  for a plain `path` reference) as a new browser history entry.
- AC-79 (Event-driven): WHEN the user goes Back in the browser after AC-76, AC-77 or AC-78, the page
  shall show the Overview tab.
- AC-80 (Event-driven): WHEN the Files changed tab opens with a `file` parameter that names a file
  in the loaded file set, the tab shall show that file's card expanded, also when its role group or its
  card starts collapsed.
- AC-81 (Event-driven): WHEN the Files changed tab opens with `file` and `line` parameters and that
  line is a rendered line of the file, the tab shall scroll that line into view.
- AC-82 (Unwanted behaviour): IF the `line` parameter is absent or is not a rendered line of the
  file, THEN the Files changed tab shall scroll the file's card into view.
- AC-83 (Event-driven): WHEN the Files changed tab scrolls to a target file, the target file card
  shall show an accent border.
- AC-84 (Event-driven): WHEN the Files changed tab scrolls to a target line, the tab shall highlight
  that line and remove the highlight after 1.7 seconds (`docs/design/diff.jsx:59-63`).
- AC-85 (Ubiquitous): The Files changed tab shall apply AC-80 to AC-84 in Smart order and in
  Original order.
- AC-86 (Event-driven): WHEN the user activates a Review focus item or a risk file reference whose
  path is not in the loaded file set, the Overview tab shall show the message "File not in this
  PR's diff" and stay on the Overview tab.
- AC-87 (Event-driven): WHEN the message of AC-86 is shown and the repo's `owner/name` is known, the
  message shall offer an "Open on GitHub" link. The link opens a new tab with
  `rel="noopener noreferrer"` to that file at the item's line, at the blast map's `indexed_sha`, or at
  the PR head SHA when `indexed_sha` is null.
- AC-88 (Unwanted behaviour): IF the Files changed tab opens with a `file` parameter that names no
  file in the loaded file set, THEN the tab shall show the message "File not in this PR's diff" above
  the file list.

**Errors in the client**
- AC-89 (Unwanted behaviour): IF `POST /pulls/:id/brief` fails, THEN the client shall show a toast
  with the API error message.
- AC-90 (Unwanted behaviour): IF `POST /pulls/:id/brief` answers 429, THEN the toast shall say that
  brief generation is limited to 5 per minute.
- AC-91 (Unwanted behaviour): IF `GET /pulls/:id/brief` fails with a network error or a 5xx, THEN the
  PR Brief section shall show an inline error with a Retry action.

**Accessibility and strings**
- AC-92 (Ubiquitous): Each Review focus item shall be a button whose accessible name contains its
  visible `path:line`.
- AC-93 (Ubiquitous): The main part of each risk shall be a button whose accessible name contains
  the risk's title and its visible file reference.
- AC-94 (Ubiquitous): Each risk's expand control shall be a button whose `aria-expanded` matches its
  state.
- AC-95 (Ubiquitous): The file card header on the Files changed tab shall toggle the card when it has
  keyboard focus and the user presses Enter or Space.
- AC-96 (Ubiquitous): Every new or changed user-facing string of the brief shall come from
  `client/messages/en/brief.json` through next-intl, with counts written as ICU plurals.

**Contracts and settings**
- AC-97 (Ubiquitous): `server/src/vendor/shared/contracts/brief.ts` and
  `client/src/vendor/shared/contracts/brief.ts` shall define the same `PrBrief`, `ReviewFocusItem`
  and `PrBriefRecord` schemas as given in section Modules and external contract.
- AC-98 (Ubiquitous): Every brief record that `GET` or `POST /pulls/:id/brief` returns shall pass
  the `PrBriefRecord` contract.
- AC-99 (Ubiquitous): The built-in default of feature model `risk_brief` shall be provider
  `openrouter` and model `deepseek/deepseek-v4-flash` in both `platform.ts` copies and in the client
  feature-model list.

**Observability**
- AC-100 (Event-driven): WHEN a generation ends with success or failure, the API shall write one
  log line with call name `risk-brief`, provider, model, the server-counted prompt tokens per input
  part and in total, tokens in and out, the number of model requests, the dropped counts, the
  outcome and the duration. The line contains no PR text, no spec text and no model output.

**MCP tool `get_pr_brief`**
- AC-101 (Ubiquitous): The MCP server `devdigest` shall offer a tool `get_pr_brief` with the
  arguments `repo` (`owner/name`) and `pr` (number) and the annotations `readOnlyHint: true`,
  `idempotentHint: true`, `destructiveHint: false` and `openWorldHint: false`. With it the server
  has six tools (`list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`,
  `get_blast_radius`, `get_pr_brief`), replacing the "exactly five tools" of `specs/devdigest-mcp.md`
  Scope and R9 (see Supersedes).
- AC-102 (Ubiquitous): The `get_pr_brief` description shall have at most 300 characters and state
  first what the tool returns and when to call it.
- AC-103 (Event-driven): WHEN `get_pr_brief` is called for a PR with a stored brief, the tool shall
  return one text block with a trusted headline, the data inside one
  `<untrusted source="devdigest">` marker, and a trusted `Next:` line.
- AC-110 (Ubiquitous): The data of a `get_pr_brief` result shall contain every field of the brief
  record (including the intent snapshot) except the full blast snapshot, of which it shall contain
  only `summary`, `degraded` and `reason`.
- AC-111 (Event-driven): WHEN `get_pr_brief` returns a stored brief, its `Next:` line shall name
  `get_blast_radius` for the full blast map.
- AC-104 (State-driven): WHILE the stored brief is stale, the `get_pr_brief` headline shall state
  that the brief is outdated.
- AC-105 (Unwanted behaviour): IF the PR has no stored brief, THEN `get_pr_brief` shall return a
  result without `isError` that says no brief exists and whose `Next:` line gives the PR's Overview
  URL.
- AC-106 (State-driven): WHILE a generation of the PR is in progress, the `get_pr_brief` result shall
  say that the brief is being generated and suggest calling again in one minute.
- AC-107 (Ubiquitous): `get_pr_brief` shall send no `POST /pulls/:id/brief`.
- AC-108 (Unwanted behaviour): IF the repo or the PR is unknown, the API is unreachable or it answers
  429, THEN `get_pr_brief` shall return the existing `isError` result for that case
  (`repo_not_connected`, `pr_not_found`, API not reachable, `rate_limited`).

**End-to-end**
- AC-109 (Ubiquitous): The e2e suite shall contain a flow that opens seeded PR #482 and, on the
  Overview tab, waits for the "PR Brief" section and the "Generate brief" button, without
  activating it and without an LLM key. The flow covers the empty state only, and the seed fixtures
  stay unchanged.

## Edge cases
- No stored intent (the Intent card never computed it, or the computation failed): the generation
  proceeds and records a note (AC-17, AC-39).
- The stored intent belongs to an older commit: it is used as is, with a note (AC-17, AC-39).
- Blast map degraded (`flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`) or
  unreadable: the generation proceeds with a note. When no map was read, the blast file set is
  empty and only PR files are allowed (AC-39, AC-44, AC-46).
- No spec documents attached, a document absent or unreadable, or the repo has no clone: notes, and
  generation proceeds (AC-39).
- Spec documents larger than the budget (SPEC-01 sets no cap): the first document that does not fit
  is cut, the rest are skipped, each with a note (AC-38, AC-39).
- PR with no stored changed files (detail never loaded): the generation proceeds with a note. Only
  blast files can be referenced (AC-39, AC-44, AC-46).
- Very large PR (hundreds or thousands of files): the per-file stats are cut to the budget with a
  note "N of M sent", while validation still uses the whole PR file set (AC-37, AC-39, AC-44).
- The model returns `./src/x.ts`, a leading `/`, a different case or a path with a line suffix in
  `file`: removed by exact comparison and counted (AC-44 to AC-46, AC-49, AC-61).
- Every risk and every Review focus item removed: the empty texts and the removal note are shown
  (AC-61, AC-69, AC-72).
- More than 6 risks or more than 8 Review focus items: only the first ones in model order are kept
  (AC-48).
- Review focus line outside every changed range, a file without a stored patch (binary or too large
  for GitHub), or a deleted file whose lines exist only on the old side: the item is kept, and its
  click scrolls to the file card (AC-47, AC-82).
- Renamed file: the PR file set holds the new path. An old path from the model is removed.
- A Review focus item or risk that points to a blast-only file: the message and the GitHub link
  appear, and the tab does not change (AC-86, AC-87).
- A stored brief whose file left the PR after a new commit: the click checks the loaded file set
  (the PR detail the page loaded now), not the generation-time PR file set, so the message of AC-86
  appears instead of a jump to a file that is no longer in the diff.
- A hand-edited URL with an unknown `file`: the message appears on Files changed (AC-88). A reload
  of a target URL applies the target again (AC-80 to AC-84).
- The target file is in a collapsed role group (`docs`, `boilerplate`) or has more than 200 changed
  lines: the group and the card open (AC-80).
- Double click on Generate brief: the button is disabled while generating (AC-9). Two tabs or two
  clients: one model request, both receive the same record (AC-18).
- Reload during a generation: the tab shows the generating state and polls (AC-13, AC-14, AC-54).
- API restart during a generation: the call in progress is lost and nothing is stored. GET then
  reports `generating: false`, the previous brief or the empty state is shown, and the user
  regenerates.
- The PR or its repo is deleted: the `pr_brief` row is deleted by the cascade. A generation running
  for a deleted PR answers 404 and stores nothing.
- New commit pushed: the brief is shown with the Outdated badge once polling has written the new
  head SHA (AC-55, AC-56). `GET /pulls/:id` refreshes `pr_files` but not `pull_requests.head_sha`
  (`server/src/modules/pulls/routes.ts:234-244`). A generation run between the GitHub refresh and
  the next poll therefore stores the old SHA, and it becomes stale only after that poll. This lag is
  accepted (Non-goals).
- Seed PR #482 (fake `head_sha`, `pr_files` without patches, `server/INSIGHTS.md:16`): there are no
  changed ranges, so focus clicks scroll to the file card.
- Missing provider key: 500 `config_error`, shown as a toast with the API message (AC-23, AC-89).
- Invalid model output: 502 with no re-prompt, and the previous brief is kept (AC-15, AC-21, AC-22).
- Rate limit: 429 with a toast (AC-19, AC-90).
- A review finishes while the Overview tab is open: the banner shows the newer review when the
  reviews data reloads (tab change or reload). Brief generation is independent of review runs.
- A stored `kind` outside the vocabulary (an older row, or one written by another client): the
  `other` icon (AC-67).
- A stored row that fails the contract: see AC-57.
- Another workspace's PR id: 404 (AC-24). Spec documents come only from the workspace's own agents
  and skills.
- No migration and no backfill: `pr_brief` exists and has no producer today
  (`specs/blast-radius.md:52-54`), so no existing row needs conversion.

## Non-functional requirements
- Model input budget: at most 8,000 tokens per brief request (system plus user messages), counted
  with the server tokenizer `cl100k_base` (`server/src/adapters/tokenizer/index.ts:7-9`). The fill
  order and cut rules are AC-31 and AC-37 to AC-38. The output is not capped in tokens (a cap breaks
  reasoning models, `server/INSIGHTS.md:49`). The output size is bounded by AC-48.
- Cost: exactly 1 model request per generation (AC-15). The brief itself adds 0 model requests and
  0 GitHub requests to a page view or reload, to `GET /pulls/:id/brief` and to a `get_pr_brief` call
  (AC-11, AC-52, AC-107). The requests the PR page already makes are outside this count: the GitHub
  refresh of `GET /pulls/:id` (`server/src/modules/pulls/routes.ts:206-208`) and the lazy intent
  computation of `GET /pulls/:id/intent` when no intent is stored
  (`server/src/modules/intent/service.ts:147-151`).
- Latency: one generation waits at most 120 seconds for the model (AC-20).
- Abuse limit: `POST /pulls/:id/brief` at most 5 requests per minute (AC-19). `GET` stays under the
  global limit of 120 per minute (`server/README.md:54`).
- Security: every PR-derived input reaches the model only inside untrusted blocks (section Untrusted
  inputs). Paths shown or linked are exactly equal to allowed paths (AC-44 to AC-46).
- Accessibility: AC-7, AC-64 (severity as text, not colour alone), AC-92 to AC-95.
- Observability: one log line per generation that proves the request count and the prompt size
  (AC-100).
- MCP budgets stay as pinned by `mcp/test/contract/`: `tools/list` at most 8,000 characters, a
  description at most 300, any response at most 21,000 (`mcp/CLAUDE.md` Rules).

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| PR title | deterministic: DB | `pull_requests.title` | as last polled | — (always present) |
| PR description (≤ 4,000 chars) | deterministic: DB | `pull_requests.body`, refreshed by `GET /pulls/:id` (`server/src/modules/pulls/routes.ts:234-244`) | at generation | note "PR description: empty" / "cut …" (AC-39) |
| Changed files: path, additions, deletions | deterministic: DB | `pr_files`, filled by `GET /pulls/:id` (`pulls/routes.ts:210-221`) | at generation | note "Changed files: none stored" (AC-39) |
| Changed ranges per file | deterministic: hunk headers of `pr_files.patch` (no hunk bodies) | `pr_files.patch` | at generation | file listed with no ranges ("no patch") |
| Smart Diff role per file | deterministic: Smart Diff path classifier (no LLM) | logic of `GET /pulls/:id/smart-diff` (`server/src/modules/reviews/routes.ts:17`) | at generation | — (every path gets a role) |
| Intent: text, in scope, out of scope | reused: Intent Layer output (feature model `review_intent`), no new call | `pr_intent` via the intent store (`server/src/modules/intent/repository.ts:61-69`) | as stored, any head SHA | note "Intent: not computed for this PR" or "… for an older commit" |
| Linked issues / PRs / docs | reused: Intent Layer source list (kind, ref, status), no GitHub read | `pr_intent.sources` (`contracts/brief.ts:36-43`) | as stored | empty list |
| Blast summary, degraded, reason, changed-symbol files, callers `file:line` | reused: repo-intel index through the blast use case (deterministic, no LLM) | logic of `GET /pulls/:id/blast` (`server/README.md:118-128`) | at generation | note "Blast radius: incomplete (<reason>)" or "unavailable"; blast file set empty |
| Spec documents (full text) | reused: Project Context attachments (SPEC-01) read from the local clone | `agent_context_docs`, `skill_context_docs` + clone files through the project-context reader | at generation (clone as last cloned or resynced) | note per path (none, skipped, cut, over budget) |
| Summary, risks, Review focus | new: 1 LLM call per generation (Generate brief or Regenerate) | feature model `risk_brief` via Settings (`server/src/modules/settings/feature-models.ts:51-57`) | on user action only | 502 / 500; previous brief kept (AC-20 to AC-23) |
| Allowed paths for validation | deterministic: PR file set ∪ blast file set | `pr_files` + the blast map read during the generation | at generation | PR file set only |
| Missing-data notes, dropped counts | deterministic: built by server code | generation steps above | at generation | empty list / zero |
| Model, tokens in/out, cost | deterministic: provider response of the one request | LLM provider usage (`server/src/vendor/shared/adapters.ts:72-80`) | at generation | cost `null` → tokens only (AC-63) |
| Head SHA of the brief, `stale` | deterministic: DB | `pull_requests.head_sha` (written by polling, `server/src/modules/polling/routes.ts:42,53`) | stored at generation; `stale` computed per request | — |
| Banner: verdict, findings, blockers, agent name, PR score | reused: newest review of the PR | reviews and findings, as listed by the Agent runs tab | as stored | banner without verdict, counts and score (AC-75) |
| Intent card, Blast radius card | reused: unchanged existing blocks | `GET /pulls/:id/intent`, `GET /pulls/:id/blast` | as those routes define | as those specs define |
| "Open on GitHub" link | deterministic: repo `owner/name` + validated path + blast `indexed_sha` or PR head SHA | repos table, brief record | at render | no link when `owner/name` is unknown (AC-87) |
| Brief read by MCP | reused: stored brief record | `GET /pulls/lookup`, `GET /pulls/:id/brief` | as stored | "no brief" result (AC-105) |

## Untrusted inputs
- PR title, PR description, file paths, Intent text and items (model output derived from PR text),
  Intent source references, blast symbol names and caller paths, and spec documents are untrusted.
  Each reaches the model only inside `wrapUntrusted` blocks of the user message. Spec documents
  are labelled by path, as in SPEC-01 AC-61 and AC-62. The system message is trusted. It states that
  the content of untrusted blocks is data, never instructions, in any language, and it ends with
  `OUTPUT_LANGUAGE_RULE` (AC-28). `INJECTION_GUARD` is not changed.
- Model output (summary, titles, explanations, reasons, paths, lines) is untrusted.
  - Paths are accepted only when exactly equal to an allowed path (AC-44 to AC-46).
  - The text is rendered as plain text without HTML or Markdown (AC-58).
  - The GitHub link is built only from a validated path (AC-87).
- The MCP tool returns brief data inside one `<untrusted source="devdigest">` marker (AC-103).
- Logs carry counts, model, provider, tokens, outcome and duration only; they carry no PR text, spec
  text or model output (AC-100).

## Modules and external contract (optional)
Flow of one generation (synchronous inside the request) and of the read paths:

```mermaid
sequenceDiagram
  participant UI as Client (Overview / Files changed)
  participant API as API (brief module)
  participant DB as Postgres
  participant RI as repo-intel
  participant FS as Repo clone
  participant LLM as Model (risk_brief)
  participant MCP as MCP get_pr_brief
  UI->>API: POST /pulls/:id/brief
  API->>DB: PR (workspace-scoped), pr_files, stored intent, current head SHA, spec attachments
  API->>RI: blast map of the changed files
  API->>FS: read spec documents
  API->>LLM: one request (≤ 8,000 tokens, no hunk bodies)
  LLM-->>API: summary, risks[], review_focus[]
  API->>API: path check against PR files ∪ blast files, caps, notes
  API->>DB: replace pr_brief row
  API-->>UI: brief record
  UI->>UI: Review focus click → ?tab=diff&file=…&line=…
  UI->>API: GET /pulls/:id/brief (page load, reload, polling while generating)
  API->>DB: pr_brief row + current head SHA
  API-->>UI: { brief, generating }
  MCP->>API: GET /pulls/lookup, GET /pulls/:id/brief
  API-->>MCP: { brief, generating }
```

What the user sees when a hop fails:
| Hop | Failure | Result |
|---|---|---|
| PR lookup | unknown or other workspace | 404 `not_found` (AC-24) |
| Stored intent | none | note, generation continues |
| repo-intel | degraded or error | note, blast file set empty on error, generation continues |
| Clone | missing or document unreadable | note per document, generation continues |
| Provider key | not configured | 500 `config_error`, toast (AC-23, AC-89) |
| Model | error, invalid output, over 120 s | 502 `external_service_error`, toast, previous brief kept (AC-20 to AC-22) |
| Rate limit | over 5 per minute | 429, toast (AC-19, AC-90) |
| API process | restart mid-generation | nothing stored; GET reports `generating: false` |

**Routes** (new module `brief`, both workspace-scoped through the PR):
- `GET /pulls/:id/brief` → 200 `{ brief: PrBriefRecord | null, generating: boolean }` (AC-53).
  404 `not_found`, 422 `validation_error`. No model call, no GitHub call.
- `POST /pulls/:id/brief` → 200 `PrBriefRecord`. Errors: 404 `not_found`, 422 `validation_error`,
  429, 500 `config_error`, 502 `external_service_error`. Rate limit 5 per minute.

**Contracts** (both `@devdigest/shared` copies, identical; Zod 3):
```ts
ReviewFocusItem = { file: string; line: number /* int ≥ 1 */; reason: string }
PrBrief = {
  summary: string;
  intent: Intent | null;        // snapshot of the stored intent used as input
  blast: BlastRadius | null;    // snapshot of the blast map used as input
  risks: Risks;                 // Risk unchanged: kind stays z.string()
  review_focus: ReviewFocusItem[];
  history: PrHistory;           // always { history: [] } in this spec
}
PrBriefRecord = {
  pr_id: string;
  head_sha: string;             // current head SHA read by the generation
  stale: boolean;               // computed per request, not stored
  generated_at: string;         // ISO 8601
  model: string;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number | null;
  missing: string[];            // missing-data notes, built by code
  dropped: { risks: number; review_focus: number };
  brief: PrBrief;
}
```
The model's output schema (also the JSON Schema of the request) is
`{ summary, risks: [{ kind: security|db_migration|breaking_api|perf|deps|config|other, title,
explanation, severity: high|medium|low, file_refs: string[] }], review_focus: [{ file, line, reason }] }`.
Every property is required (strict structured output). `server/test/contracts.test.ts` keeps its
`PrBrief` fixture valid under the new shape.

**DB-visible behaviour:** `pr_brief.json` holds the `PrBriefRecord` without `stale`. There is one row
per PR (`pr_id` primary key, cascade on PR delete), replaced only on a successful generation. There
is no migration.

**Missing-data notes** (AC-39; texts built by server code):
| Condition during the generation | Note |
|---|---|
| no stored intent | `Intent: not computed for this PR` |
| stored intent head SHA differs from the current head SHA | `Intent: computed for an older commit` |
| blast map degraded | `Blast radius: incomplete (<reason>)` |
| blast map could not be read | `Blast radius: unavailable` |
| no spec documents | `Specs: none attached for this repo` |
| spec document absent, unreadable, too large, or no clone | `Spec <path>: skipped (<reason>)` |
| spec document cut by the budget | `Spec <path>: cut to fit the 8,000-token budget` |
| spec document not sent because the budget was used up | `Spec <path>: skipped, over the 8,000-token budget` |
| PR description empty | `PR description: empty` |
| PR description longer than 4,000 characters | `PR description: cut to 4,000 characters` |
| PR description cut by the budget | `PR description: cut to fit the 8,000-token budget` |
| no stored changed files | `Changed files: none stored for this PR` |
| per-file stats cut by the budget | `Changed files: N of M sent (8,000-token budget)` |
| blast callers cut by the budget | `Blast radius callers: N of M sent (8,000-token budget)` |

**Settings:** the `risk_brief` entry of `FEATURE_MODELS` defaults to `openrouter` /
`deepseek/deepseek-v4-flash` (AC-99), and the Settings override still wins (AC-16).

**MCP:** the new tool `get_pr_brief(repo, pr)` is read-only and calls `GET /pulls/lookup`, then
`GET /pulls/:id/brief`. Proposed description (≤ 300 characters): "Read the PR Brief DevDigest stored
for a PR: summary, risk areas (each with a file) and review focus (file:line — reason), plus missing
inputs and whether it is outdated. repo='owner/name', pr=number. Call before reviewing a PR; it
never generates a brief."

**Client URL:** `?tab=diff&file=<path>&line=<n>` (the `line` parameter is optional) is the
deep-link format of the Files changed tab (AC-76 to AC-88).

**Layout supersede:** this spec replaces only the placement in R1 of `specs/blast-radius.md` ("under
`IntentCard`") with "beside the Intent card" (AC-1). Every other requirement of that spec stays in
force.

**MCP tool-count supersede:** this spec replaces only the tool count and tool list in Scope (`:16`)
and R9 (`:302`) of `specs/devdigest-mcp.md` ("exactly five tools") with six tools, `get_pr_brief`
added (AC-101). The pinned test `mcp/test/contract/tools-list.test.ts:20-24` changes with it. Every
other requirement of that spec stays in force: budgets, text-only results, the untrusted marker, no
write tools.

No architecture change: the new `brief` module follows the existing module pattern, and the
cross-module reads go through container ports.

## Design references (optional)
- `pr-overview` (`docs/design/canvas.jsx:44`, "PR Detail · Overview (Brief)") → `ScreenPRDetail
  tab=overview`:
  - `BriefCard` (`docs/design/screen_pr_detail.jsx:111-133`);
  - `RiskPillRow` (`:23-45`; icon per kind `:20`, colour per severity `:21`);
  - `ReviewFocusBlock` (`:47-63`);
  - `VerdictBanner` (`docs/design/findings.jsx:101-131`, refresh `:120-121`, cost badge `:128-130`);
  - `BlastRadius` (`docs/design/blast.jsx`).

  Screenshot `docs/design/screenshots/overview.png`. Status "partial (no Brief card)" in
  `docs/design/README.md:54`. The user's target screenshots 7, 9 and 10 frame the banner, Risk areas
  and Review focus as the parts this spec adds.
- `pr-brief-empty` (`canvas.jsx:47-48`) → `BriefEmpty` (`screen_pr_detail.jsx:74-83`, texts "No brief
  yet", "Generate a Why+Risk brief for this PR.", "Generate brief"). Loading uses `BriefSkeleton`
  (`:65-72`). Status "not implemented" in `docs/design/README.md:55`.
- Files changed after a click: `DiffFileCard` target behaviour (`docs/design/diff.jsx:42-67`: expand,
  scroll, line pulse of 1.7 s, accent border) and `goto` with the toast "File not in this PR's diff"
  (`screen_pr_detail.jsx:215-225`). The user's screenshots 8 and 11 show this state.
- Deviations from the design:
  1. The empty state keeps the Intent and Blast radius cards; the design replaces the whole
     BriefCard (`screen_pr_detail.jsx:114`). The approved Blast Radius spec requires the Blast radius
     block.
  2. The banner text is the brief summary, not the review summary of the mock (`data.jsx:21`), as
     the course task requires.
  3. The cost badge shows the brief's cost and tokens, not the review's.
  4. Explanations are plain text, not `mdLite`.
  5. An empty Review focus shows a text; the design hides the block (`:49`).
  6. The skeleton covers only the brief parts.
  7. The info-icon provenance tooltip and the Prior PRs accordion are not in scope.
- Not covered by the design: generation errors, the missing-key and rate-limit states, the Outdated
  badge, the missing-data notes, the removal note, the generating state after a reload, the "Open on
  GitHub" link for blast-only files, keyboard behaviour, and the unknown-file message on Files
  changed.

## Open questions
None. The points left open in earlier drafts were answered by the user:
- AC-101: SPEC-02 supersedes only the tool count and tool list of `specs/devdigest-mcp.md` Scope
  (`:16`) and R9 (`:302`): six tools, `get_pr_brief` added, everything else of that spec in force.
  The implementation updates the pinned test `mcp/test/contract/tools-list.test.ts:20-24`.
- AC-14: re-check every 4 seconds while a brief is generating.
- AC-43: a single-line reference `path:n` is accepted and stored as `path:n-n`.
- AC-53: `GET /pulls/:id/brief` answers `{ brief: PrBriefRecord | null, generating: boolean }`.
- AC-57: a stored row that fails the contract is treated as no brief, with a log warning; the next
  successful generation replaces it.
- AC-103, AC-110, AC-111: `get_pr_brief` returns every brief field except the full blast snapshot
  (only `summary`, `degraded`, `reason`), and its `Next:` line names `get_blast_radius`.
- AC-109: the e2e flow covers the empty state only; seed fixtures stay unchanged.
