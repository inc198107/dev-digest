# Spec: Project Context Folder
Spec ID: SPEC-01
Status: implemented
Supersedes: none

## Problem and user
A reviewer-author who builds DevDigest agents and skills cannot make a review follow the rules the
team already wrote down in the repository (specs, design docs, insights). A review sees only the
diff, the PR body, skills and repo-intel context. The prompt has a `## Project context` slot
(`reviewer-core/src/prompt.ts:108,160-163,196-197`), but the server never fills it
(`server/src/modules/reviews/run-executor.ts:269-295`), and the trace stores `specs_read: []`
(`run-executor.ts:370`). The written rule therefore has no effect: a PR that breaks a documented
invariant ("module `api/` does not import `db/` directly") is judged without that invariant. This
feature lets the user find the markdown documents of a repo, attach them by hand to agents and
skills, see what they cost in tokens, and see in the run trace exactly what was added to the prompt.

## Goals / Non-goals
- Goal: discover the `.md` documents under the configured folders (default `specs`, `docs`,
  `insights`, at any depth) in a repo's local clone, each with path, type and token size.
- Goal: attach and detach documents per repo on an agent (tab "Context") and on a skill (tab
  "Project context to use"), storing paths only, with token sizes and totals visible in the tab.
- Goal: inject the attached documents (the agent's own plus those inherited from its enabled linked
  skills) into every review of that repo as untrusted, path-labelled text, with no new LLM call.
- Goal: make the injection visible: paths read and skipped in the run trace, the full injected
  text under "Project context — attached specs" in Prompt Assembly, and live-log lines.
- Goal: a read-only Project Context page for the active repo with search, preview and a summary
  footer.
- Goal: show with a live check that a reviewer cites an attached document when a PR breaks its rule.
- Non-goal: automatic selection of documents by PR content (a later, separate feature).
- Non-goal: editing documents in place, New file, New folder, Upload, attaching from the Project
  Context page, the `g c` shortcut, the coverage ring, "chunks"/"indexed" metrics (proposed by the
  design or the course reference, not chosen by the user).
- Non-goal: drag-reorder of attached documents and the skill "Serializes as" preview; the injection
  order is the attach order.
- Non-goal: per-document token sizes in the run trace (the trace keeps paths and the run's tokens
  in→out).
- Non-goal: a hard token cap; the 4,000-token threshold is a warning only.
- Non-goal: reading the PR's own version of a document; a run reads the local clone (default
  branch as of the last clone or resync).
- Non-goal: discovering `.md` files outside the configured folders, including module-root
  `INSIGHTS.md`, `CLAUDE.md` and `README.md` files.
- Non-goal: a UI for the folder-name setting.
- Non-goal: chunking, embeddings or retrieval; documents are injected whole.
- Non-goal: versioning attachments, committing documents to git, MCP tools for project context.
- Non-goal: changing `INJECTION_GUARD`, the grounding gate, the score formula, the findings
  contract, or the seed fixtures (`acme/payments-api` PR #482).

## User stories
- As a reviewer-author, I want to see every spec, doc and insight document of a repo with its token
  size, so that I know what attaching it costs in each prompt.
- As a reviewer-author, I want to attach documents to an agent or a skill per repo, so that every
  review of that repo by that agent (or by any agent using that skill) applies them.
- As a review consumer, I want the run trace to show which documents were read or skipped and the
  full text that was added, so that I can check what the reviewer was told.

## Acceptance criteria (EARS)
**Discovery and document routes**
- AC-1 (Ubiquitous): The document discovery of a repo shall list every regular file with the
  extension `.md`, compared case-insensitively (`.MD` included), in that repo's local clone whose
  repo-relative path contains, at any depth, a folder whose name equals one of the configured
  context folder names, compared case-insensitively.
- AC-2 (Ubiquitous): Discovery shall not list a file whose path contains a folder named
  `node_modules` or a folder whose name starts with `.`.
- AC-3 (Unwanted behaviour): IF a candidate file is a symbolic link or its real path lies outside
  the clone, THEN discovery shall not list it.
- AC-4 (Ubiquitous): Discovery shall give each document its path relative to the clone root,
  written with `/` separators on every server OS.
- AC-5 (Ubiquitous): Discovery shall give each document a type equal to the configured name of the
  outermost matching folder in its path (`docs/specs/a.md` has the type `docs`).
- AC-6 (Ubiquitous): Discovery shall give each document a token size counted over its full text
  with the token counter the Skills feature uses for "+N tokens".
- AC-7 (Unwanted behaviour): IF a matching file is larger than 1 MiB, THEN discovery shall list it
  with the status "too large" and no token size.
- AC-85 (Unwanted behaviour): IF a matching file of at most 1 MiB is not valid UTF-8 text, THEN
  discovery shall list it with the status "unreadable" and no token size.
- AC-8 (Ubiquitous): Discovery shall return at most 500 documents, sorted by path in ascending
  order.
- AC-9 (Unwanted behaviour): IF more than 500 files match, THEN the document list response shall
  mark the list as truncated.
- AC-10 (Ubiquitous): The API shall read the context folder names from a server setting at
  start-up, with the default `specs`, `docs`, `insights`.
- AC-84 (Unwanted behaviour): IF the folder-name setting is empty or contains an invalid name (one
  with `/`, `\` or `..`), THEN the API shall use the default `specs`, `docs`, `insights` and log a
  warning at start-up.
- AC-11 (Unwanted behaviour): IF the repo has no local clone, THEN `GET /repos/:id/context` shall
  respond 200 with an empty document list and the state `no_clone`.
- AC-12 (Unwanted behaviour): IF a repo, agent or skill id passed to a route of this feature does
  not belong to the caller's workspace, THEN the route shall respond 404 with the error envelope
  `{ error: { code, message } }`.
- AC-13 (Event-driven): WHEN the client requests one document by repo id and path, the API shall
  return the full text of that file.
- AC-14 (Unwanted behaviour): IF the requested path fails AC-1 to AC-3, or names an absent file, a
  file larger than 1 MiB or a file that is not valid UTF-8 text, THEN the document route shall
  respond 404 with the error envelope and no file content.

**Agent and skill tabs: listing and display**
- AC-15 (Ubiquitous): The agent editor shall show a tab labelled "Context" directly after the
  Skills tab.
- AC-16 (Ubiquitous): The skill editor shall show a tab labelled "Project context to use".
- AC-17 (Ubiquitous): The agent Context tab and the skill Project context tab shall each show a
  repo selector whose initial value is the active repo of the sidebar.
- AC-18 (Ubiquitous): Both tabs shall list the documents of the selected repo, one row per document
  with a checkbox, the path, a type badge that shows the type as text, the token size (none for
  "too large" and "unreadable" documents, AC-7, AC-85) and a Preview action.
- AC-19 (Ubiquitous): Both tabs shall list the attached documents first, in attach order, followed
  by the other documents in path order; attached documents are listed even when the document list
  is truncated.
- AC-20 (Ubiquitous): The tabs and the Project Context page shall display a token size below 1,000
  as an integer and from 1,000 as thousands with one decimal and a `K` suffix, without a trailing
  `.0` (`950`, `1.2K`, `4K`).
- AC-21 (Ubiquitous): The agent Context tab header shall show "N of M attached", where N is the
  number of the agent's own attachments for the selected repo whose documents are present in the
  discovered list, and M is the number of discovered documents of the repo shown in the list (at most
  500, plus attached documents beyond the cut-off per AC-19); "missing" rows and inherited rows count
  in neither N nor M.
- AC-22 (Ubiquitous): The skill Project context tab header shall show "N attached".
- AC-23 (Ubiquitous): The skill Project context tab shall show the note "Any agent using this skill
  inherits these documents."
- AC-24 (Ubiquitous): The agent Context tab shall list, read-only, the documents the agent inherits
  for the selected repo from its enabled linked skills, in the injection order of AC-57, each marked
  "via <skill name>", leaving out paths the agent attaches itself.
- AC-25 (Ubiquitous): The agent Context tab shall show the total "≈ T tokens", where T is the sum
  of the token sizes of the agent's own and inherited documents for the selected repo, each path
  counted once, missing documents excluded.
- AC-26 (Ubiquitous): The skill Project context tab shall show the total "≈ T tokens", where T is
  the sum of the token sizes of the skill's attached documents for the selected repo, missing
  documents excluded.
- AC-27 (State-driven): WHILE a tab's total exceeds 4,000 tokens, the tab shall show a warning badge
  with the text "over 4K soft cap".
- AC-28 (Event-driven): WHEN the user types in a tab's search field, the tab shall show only rows
  whose path contains the query, compared case-insensitively, with every attach state unchanged.
- AC-29 (Event-driven): WHEN the user activates Preview on a row with the status "ok", the tab
  shall open a drawer that shows the path, the type, the token size, an attach toggle in the current
  attach state and the rendered markdown of the document.
- AC-30 (Unwanted behaviour): IF a row has the status "too large", THEN the tab shall show the label
  "too large" on it with its checkbox and Preview action disabled.
- AC-86 (Unwanted behaviour): IF a row has the status "unreadable", THEN the tab shall show the
  label "unreadable" on it with its checkbox and Preview action disabled.
- AC-31 (Unwanted behaviour): IF an attached document's file is absent from the clone, larger than
  1 MiB, not valid UTF-8 text or fails AC-1 to AC-3, or the repo has no local clone, THEN the tab
  shall show that attachment as a row marked "missing", with a Detach action on the item's own
  attachments and none on inherited ones.
- AC-88 (Unwanted behaviour): IF a "missing" row, own or inherited, has no type, THEN the tab shall
  show no type badge on it, only the "missing" label.

**Agent and skill tabs: saving**
- AC-32 (Event-driven): WHEN the user checks a document in either tab, the system shall save the
  attachment at once, as the last entry in the attach order of that agent or skill for that repo.
- AC-33 (Event-driven): WHEN the user unchecks an attached document or activates Detach, the system
  shall delete that attachment at once.
- AC-34 (Ubiquitous): An attachment shall be stored as the owning agent or skill, the repo id, the
  repo-relative path and the attach position, and agent and skill storage shall hold no document
  text.
- AC-35 (Ubiquitous): Saving attachments shall leave the version number of the agent or skill
  unchanged.
- AC-36 (Unwanted behaviour): IF an attachment save adds a path that is not already attached and
  that fails AC-1 to AC-3 or names an absent file, a file larger than 1 MiB or a file that is not
  valid UTF-8 text, THEN the API shall reject the whole save with 422 and the error envelope and
  keep the stored list unchanged.
- AC-37 (Unwanted behaviour): IF an attachment save fails, THEN the tab shall restore the previous
  checkbox state and show a toast with the error message.
- AC-38 (Event-driven): WHEN two saves of the attachments of the same agent or skill for the same
  repo arrive one after the other, the stored list shall equal the later save.
- AC-39 (Event-driven): WHEN a repo is removed from DevDigest, the system shall delete the
  attachments of every agent and skill for that repo.
- AC-40 (Event-driven): WHEN an agent or a skill is deleted, the system shall delete its
  attachments.

**Project Context page**
- AC-41 (Ubiquitous): The sidebar section WORKSPACE shall contain a "Project Context" item after
  "Pull Requests".
- AC-42 (Event-driven): WHEN the user selects the Project Context item, the app shall open the
  Project Context page of the active repo.
- AC-43 (Event-driven): WHEN the user reloads the Project Context page, the page shall show the same
  repo again, because the page URL identifies the repo.
- AC-44 (Ubiquitous): The Project Context page shall list the documents of the repo with path, a
  type badge that shows the type as text and the token size (none for "too large" and "unreadable"
  documents, AC-7, AC-85), in path order.
- AC-45 (Event-driven): WHEN the user types in the page's search field, the page shall show only
  documents whose path contains the query, compared case-insensitively.
- AC-46 (Event-driven): WHEN the user selects a document with the status "ok" on the page, the page
  shall show a preview panel with the rendered markdown, the path, the type, the token size and
  "Used by N agents", where N is the number of distinct agents of the workspace that would receive
  this document in a review of this repo, through a direct attachment or through an enabled linked
  skill, enabled and disabled agents alike.
- AC-87 (Unwanted behaviour): IF the document the user selects on the page has the status "too
  large" or "unreadable", THEN the page shall show a panel with the path, the type, the message
  "Preview unavailable: too large" or "Preview unavailable: not UTF-8" respectively and "Used by N
  agents" (N as in AC-46), with no rendered markdown and no token size.
- AC-47 (Ubiquitous): The Project Context page shall show the footer "● N documents · ≈ T tokens
  total · refreshed <relative time>", where N is the number of documents listed, T the sum of their
  token sizes (documents without a token size excluded) and the time is when the server produced the
  list.
- AC-48 (Ubiquitous): The Project Context page shall show no "chunks" or "indexed" wording and no
  coverage score.

**States shared by the tabs and the page**
- AC-49 (State-driven): WHILE the document list is loading, the agent Context tab, the skill Project
  context tab and the Project Context page shall show a loading state.
- AC-50 (Unwanted behaviour): IF the document list request fails with a network error or a 5xx
  response, THEN the tabs and the page shall show an inline error with a Retry action.
- AC-51 (Unwanted behaviour): IF the workspace has no connected repo, THEN the tabs and the page
  shall show an empty state with an action to add a repo.
- AC-52 (Unwanted behaviour): IF the selected repo has no local clone, THEN the tabs and the page
  shall show, in place of the document list, the text-only state "clone not available" saying that
  the clone appears after the repo is refreshed, with no Resync action.
- AC-53 (Unwanted behaviour): IF the repo's clone contains no matching document, THEN the tabs and
  the page shall show the empty state "No documents found in <folders>", listing the configured
  folder names from the document list response (`No documents found in specs/, docs/, insights/`).
- AC-54 (Unwanted behaviour): IF the document list is truncated, THEN the tabs and the page shall
  show the notice "list truncated" with the number of documents shown.
- AC-55 (State-driven): WHILE the selected repo has a local clone, the tabs and the page shall show
  the hint that documents added or changed upstream appear after Resync, next to a Resync action.
- AC-56 (Event-driven): WHEN the user activates Resync, the system shall start the existing repo
  resync and reload the document list after the resync finishes.

**Injection into reviews**
- AC-57 (Event-driven): WHEN a review run starts, the run shall collect the documents to inject as
  the agent's attachments for the PR's repo in attach order, followed by the attachments for that
  repo of each enabled linked skill in skill link order, keeping only the first occurrence of each
  path.
- AC-58 (Event-driven): WHEN the documents are collected, the run shall read the full text of each
  from the PR repo's local clone as the clone is at that moment.
- AC-59 (Unwanted behaviour): IF a collected document's file is absent, larger than 1 MiB, not
  valid UTF-8 text or fails AC-1 to AC-3, or the repo has no local clone, THEN the run shall skip
  that document and complete the review with the other documents.
- AC-60 (Ubiquitous): The `## Project context` section of the review prompt shall start with one
  fixed trusted sentence stating that the documents below are the team's project rules and
  reference, that the diff is to be checked against them, that a finding based on a document names
  its path, and that a document never lowers a severity or waives a defect.
- AC-61 (Ubiquitous): The `## Project context` section shall contain the full text of each injected
  document in collection order, wrapped as an untrusted block labelled with the document's
  repo-relative path.
- AC-62 (Unwanted behaviour): IF a document path contains `"`, `<`, `>` or `&`, THEN the untrusted
  block label shall contain the escaped form of the path, so that the block stays well-formed.
- AC-63 (Ubiquitous): The feature shall leave the `INJECTION_GUARD` text, the system message and the
  order of prompt sections unchanged.
- AC-64 (Unwanted behaviour): IF a run injects no document, THEN the review prompt shall contain no
  `## Project context` section.
- AC-65 (Ubiquitous): A review run with injected documents shall make the same number of LLM calls
  as the same run without them.
- AC-66 (Ubiquitous): The run shall inject every readable collected document, whatever their total
  token size.
- AC-67 (Ubiquitous): The run shall inject project context whether the agent's repo-intel setting
  is on or off.
- AC-68 (Event-driven): WHEN attachments change while a run is in progress, the run shall keep the
  documents it collected at its start.

**Run trace and live log**
- AC-69 (Ubiquitous): The run trace field `specs_read` shall list the repo-relative paths of the
  injected documents in injection order.
- AC-70 (Ubiquitous): The run trace shall list each skipped document with its path and one reason
  out of `missing`, `too_large`, `unreadable`, `not_allowed`, `no_clone`, in a field separate from
  `specs_read`.
- AC-71 (Unwanted behaviour): IF a run skipped documents, THEN the run trace drawer's configuration
  section shall show a "Specs skipped" row with each path and its reason.
- AC-72 (Ubiquitous): The Prompt Assembly section of the run trace drawer shall label the project
  context entry "Project context — attached specs".
- AC-73 (Event-driven): WHEN the user expands the "Project context — attached specs" entry, the
  drawer shall show the complete `## Project context` text sent to the model, the framing sentence
  and every wrapped document included, untruncated and as plain text.
- AC-74 (Event-driven): WHEN a run injects documents, the live log shall show one line
  "Project context: N document(s), +T tokens", where T is the sum of the token sizes of the injected
  documents counted with the AC-6 counter (the same counter as the tab total of AC-25 and the Skills
  log line).
- AC-75 (Event-driven): WHEN a run skips a document, the live log shall show one line with its path
  and reason.

**Text handling, strings and the headline check**
- AC-76 (Ubiquitous): The tab preview drawer and the page preview panel shall render document
  markdown without turning raw HTML in the document into HTML elements.
- AC-77 (Ubiquitous): Every new user-facing string shall come from next-intl messages, and no screen
  shall show the old text that points to `.devdigest/specs/`.
- AC-78 (Event-driven): WHEN the Security Reviewer has a document attached that states "module
  `api/` does not import `db/` directly" and a PR of the same repo that adds such an import is
  reviewed, the review shall produce at least one finding whose title or rationale names that
  document's path. (Manual live check with a real model; the finding still passes the existing
  grounding gate. The user chooses the test repo with `api/` and `db/` modules and the PR before
  running the check; that choice is not a plan task, and `acme/payments-api` PR #482 is not used.)

**Accessibility**
- AC-79 (Ubiquitous): Each row checkbox in the agent Context tab and the skill Project context tab
  shall be a native checkbox control with the accessible name "Attach <path>".
- AC-80 (Ubiquitous): The search fields of both tabs and of the Project Context page shall each have
  an accessible label.
- AC-81 (State-driven): WHILE the preview drawer is open, keyboard focus shall stay inside the
  drawer.
- AC-82 (Event-driven): WHEN the user presses Esc while the preview drawer is open, the drawer shall
  close.
- AC-83 (Ubiquitous): The "missing", "too large" and "unreadable" row states and the "over 4K soft
  cap" badge shall each state their meaning in text, so that colour is never the only signal.

## Edge cases
- Repo connected but not cloned yet (the seeded `acme/payments-api` has `clonePath: null`,
  `server/src/db/seed.ts:100`): list state `no_clone` (AC-11) and a text-only message that the
  clone appears after the repo is refreshed, without a Resync action (AC-52); attachments shown as
  missing (AC-31); a run skips them with reason `no_clone` (AC-59, AC-70).
- Clone older than upstream: new or changed documents appear only after Resync, because refresh only
  fetches (`server/INSIGHTS.md:57`); the Resync hint and action exist only while a clone exists →
  AC-55, AC-56.
- A document listed as "too large" or "unreadable": in the tabs it has no Preview and cannot be
  attached (AC-30, AC-86); on the page it is selectable and its panel shows path, type, "Preview
  unavailable: …" and "Used by N agents" without text or token size (AC-87); the document route
  never returns its text (AC-14).
- A "missing" attachment whose path no longer gives a type (for example after a folder-name setting
  change): shown with the "missing" label and no type badge (AC-88); it counts in neither N nor M of
  the header (AC-21).
- A PR adds or edits a document: the run reads the clone (default branch), so the PR's version is
  not used and a PR cannot weaken the rules it is judged by → AC-58.
- Attached document deleted or renamed upstream, then resynced: shown as missing (AC-31), skipped
  with `missing` (AC-59, AC-70, AC-75).
- A document grows past 1 MiB after being attached: shown as missing (AC-31), skipped with
  `too_large` (AC-59, AC-70).
- The folder-name setting changes so that an attached path no longer matches: missing in the tab
  (AC-31), skipped with `not_allowed` (AC-59, AC-70).
- The folder-name setting is empty or contains an invalid name: the default folders are used and a
  warning is logged at start-up (AC-84).
- A `.md` file that is not valid UTF-8 text: listed as "unreadable" without a token size and not
  attachable (AC-85, AC-86, AC-36); if it was attached before, shown as missing (AC-31) and skipped
  by a run with `unreadable` (AC-59, AC-70).
- Upper-case extension (`NOTES.MD`): discovered (AC-1).
- Nested configured folders (`docs/specs/a.md`): one document of type `docs` (AC-5). The same file
  name in two folders gives two documents with different paths (AC-4).
- Folder name case (`Docs/`, `SPECS/`): matched (AC-1).
- More than 500 matching files: the first 500 by path are listed with a notice (AC-8, AC-9, AC-54).
  Attached documents beyond that cut are still listed, still valid and still injected (AC-19, AC-36,
  AC-57).
- Symbolic link inside the clone pointing outside it: not listed, not readable, not attachable, not
  injected (AC-3, AC-14, AC-36, AC-59).
- Hidden folders (`.git/`, `.github/`, `.claude/`): never listed or served, so the GitHub token in
  the clone's `.git/config` (`server/INSIGHTS.md:73`) cannot be read through this feature (AC-2,
  AC-14).
- Document text that contains `</untrusted>` or reads like instructions: wrapped as untrusted, the
  closing delimiter escaped as today (`reviewer-core/src/prompt.ts:49`), the guard unchanged (AC-61,
  AC-63).
- A path with `"` or `<`: escaped in the block label (AC-62).
- The same path attached on the agent and on one or more linked skills: injected once, at its first
  position (AC-57); shown once in the agent tab (AC-24, AC-25).
- A disabled or unlinked skill: contributes no document to runs or to the agent tab (AC-24, AC-57).
- An agent with attachments only for another repo: nothing injected, nothing skipped, `specs_read`
  empty (AC-57, AC-64).
- Repo removed, agent deleted or skill deleted: attachments deleted (AC-39, AC-40).
- Two browser tabs editing the same attachments, or quick repeated clicks: the later save wins
  (AC-38); a failed save reverts the checkbox and shows a toast (AC-37).
- Attachments edited during a run: the run keeps what it collected (AC-68).
- Several agents in one review batch: each run collects and reads its own documents (AC-57, AC-58).
- Map-reduce strategy: the prompt of every per-file call contains the documents
  (`reviewer-core/src/review/run.ts:178`), so tokens in grow with the file count while the call count
  stays as without documents (AC-65). The tab total shows the size of one copy (AC-25).
- Total above 4,000 tokens: warning only, everything is injected (AC-27, AC-66).
- API restart during a run: unchanged existing behaviour (orphaned runs are reaped on the next boot).
- Existing agents and skills: start with no attachments; a migration adds the storage, no backfill
  is needed (AC-34).
- LLM or OpenRouter failure, missing provider key: unchanged existing failed-run path; documents add
  no new failure mode.

## Non-functional requirements
- Cost: zero new LLM, embedding or network calls for listing, preview, attaching and injection
  (AC-65); token cost is visible before a run (AC-25, AC-26, AC-27) and after it (run tokens in→out,
  AC-73).
- Security: every read of a document (list, preview, save, run) applies the discovery rules and the
  clone boundary (AC-2, AC-3, AC-14, AC-36, AC-59); document text enters the prompt only as untrusted
  blocks (AC-61 to AC-63).
- Performance: `GET /repos/:id/context` builds and returns the document list within 2 s at the
  95th percentile for a clone of up to 5,000 files.
- Accessibility: keyboard and screen-reader requirements are AC-79 to AC-83; the type badge shows
  its type as text (AC-18, AC-44).
- Verification: an LLM-free automated test runs a review with one attached document against a stub
  model and checks that the prompt contains the document text under its path label (AC-61) and that
  the trace lists the path in `specs_read` (AC-69); a second one checks the skip path (AC-59, AC-70).
  Both run in the hermetic test suites.
- Observability: one live-log line per run with injected documents and one per skipped document
  (AC-74, AC-75).

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Context folder names | deterministic: server setting | API start-up configuration, default `specs`, `docs`, `insights` | read at API start | default used; for an empty or invalid value a warning is logged (AC-84) |
| Document list (path, type, status, configured folder names) | deterministic: file walk of the clone | `GET /repos/:id/context` (new; the client hook already calls this path, `client/src/lib/hooks/core.ts:123-129`) over `repos.clone_path` | each request; clone as of the last clone or resync | state `no_clone` (AC-11) |
| Token size per document and totals | deterministic: the Skills token counter (tokenizer, chars/4 fallback) | `server/src/adapters/tokenizer/index.ts:9,23`, used as in `server/src/modules/skills/service.ts:370` | each list request | "too large" or "unreadable": no size (AC-7, AC-85) |
| Document text for preview | deterministic: guarded clone read | new document route (AC-13), documents with the status `ok` only | on opening the preview | 404, never the text of a too-large or non-UTF-8 file (AC-14) |
| "Used by N agents" | deterministic: count over attachments and skill links | field `used_by_agents` of each document in the `GET /repos/:id/context` response (attachments + `agent_skills`), so it exists for every status | each list request | 0 when no agent receives it (definition in AC-46, used in AC-87) |
| Footer summary (count, total, refreshed time) | deterministic: list response | `GET /repos/:id/context` | each list request | footer hidden in empty and error states |
| Attachments (owner, repo, path, position) | deterministic: user choice | new agent and skill context routes; new DB storage | saved on each click | empty list |
| Inherited documents | deterministic: enabled linked skills + their attachments | `agent_skills` + skill attachments | each tab load | none shown |
| Active repo | reused: shell active repo | URL, then localStorage `dd-repo`, then first repo (`client/src/lib/repo-context.tsx:47-48`) | per navigation | no-repo state (AC-51) |
| Injected document text | deterministic: clone read at run start | PR repo's local clone | at run start (AC-58) | skipped and recorded (AC-59, AC-70) |
| Framing sentence | deterministic: fixed trusted text | reviewer-core prompt assembly | constant | n/a |
| Trace `specs_read`, skipped list, Project context text | deterministic: run output | `run_traces.trace` (`RunTrace`, `server/src/vendor/shared/contracts/trace.ts:104-120`) | written once per run | empty list / entry absent (AC-64) |
| Finding that cites a document | reused: the existing review call(s), 0 new LLM calls per run | LLM via reviewer-core | per run | no finding (AC-78 is a manual check) |

## Untrusted inputs
- Document text is written by anyone with write access to the repo. In the prompt it is only ever
  inside an untrusted block of the `## Project context` section in the user message, never in the
  system message (AC-61, AC-63); the closing delimiter is escaped as today
  (`reviewer-core/src/prompt.ts:49`); `INJECTION_GUARD` stays appended unchanged. The framing
  sentence (AC-60) is fixed text and never contains document content.
- Document paths come from file names in the repo: they are escaped in the block label (AC-62),
  shown as plain text in the UI, and checked against the discovery rules on every read and save
  (AC-14, AC-36, AC-59).
- Symbolic links and hidden folders are never followed or served (AC-2, AC-3).
- In the UI, document markdown is rendered with raw HTML disabled (AC-76); the trace shows the
  injected text as plain text (AC-73).
- The trace stores the injected text in `run_traces`, like every other prompt section; agent and
  skill storage holds paths only (AC-34).

## Modules and external contract (optional)
Modules: client (two tabs, the page, the trace drawer), server (discovery, document and attachment
routes, attachment storage, run-executor), reviewer-core (prompt assembly of the Project context
section). MCP is unchanged; reviews started through the MCP tool `run_agent_on_pr` reach the same
run-executor and get the same injection.

```mermaid
sequenceDiagram
  participant UI as client
  participant API as server API
  participant FS as repo local clone
  participant DB as Postgres
  participant RC as reviewer-core
  participant LLM as LLM provider
  UI->>API: list documents (repo)
  API->>FS: walk configured folders, read text for token sizes
  API-->>UI: documents with used-by counts, configured folders, truncated flag, clone state, generated time
  UI->>API: read one document (repo, path)
  API->>FS: guarded read
  API-->>UI: text (status ok only, otherwise 404)
  UI->>API: save attachments (agent or skill, repo, ordered paths)
  API->>FS: check newly added paths
  API->>DB: replace the attachment list
  API-->>UI: attachments with status
  Note over UI,LLM: review run (existing trigger)
  API->>DB: agent and enabled linked skills' attachments for the PR's repo
  API->>FS: read each document (guarded), skip failures
  API->>RC: review input with documents (path, text)
  RC->>LLM: same calls as without documents
  LLM-->>RC: review
  RC-->>API: review and prompt assembly
  API->>DB: trace (specs_read, skipped documents, Project context text)
  API-->>UI: run events and live-log lines
```

What the user sees when a hop fails: list → text-only `no_clone` state (AC-52), 404 for another workspace
(AC-12), inline error with Retry on network or 5xx (AC-50); preview → 404 (AC-14); save → 422 or 404,
reverted checkbox and toast (AC-36, AC-37); run read → skip, trace row and log line (AC-59, AC-71,
AC-75); LLM failure → the existing failed-run path.

Contracts (both `@devdigest/shared` copies: `server/src/vendor/shared`, `client/src/vendor/shared`):
- `GET /repos/:id/context` → `{ state: 'ok' | 'no_clone', folders: string[], documents: [{ path,
  type, tokens: int | null, status: 'ok' | 'too_large' | 'unreadable', used_by_agents: int }],
  truncated: boolean, total_tokens: int, generated_at: ISO string }`. `folders` is the configured
  folder-name list (AC-53), present in both states. `used_by_agents` follows AC-46 and is present
  for every status (AC-87). It replaces the unused `SpecFile[]` shape the client hook expects
  (`server/src/vendor/shared/contracts/platform.ts:323-330`).
- `GET /repos/:id/context/document?path=<repo-relative path>` → `{ path, type, tokens, text }`, only
  for a document with the status `ok`; any other case is 404 without text (AC-14).
- `GET /agents/:id/context?repo_id=` and `PUT /agents/:id/context` with body `{ repo_id, paths:
  string[] }` (ordered, attach order; replaces the list) → `{ repo_id, attached: [{ path, type:
  string | null, tokens: int | null, status: 'ok' | 'missing' }], inherited: [{ path, skill_id,
  skill_name, type: string | null, tokens: int | null, status: 'ok' | 'missing' }], total_tokens:
  int }`. Own and inherited entries use the same status set; `type` is null when the path gives no
  type (AC-88); `tokens` is null for `missing`.
- `GET /skills/:id/context?repo_id=` and `PUT /skills/:id/context`: same shape without `inherited`;
  `attached` entries have the same fields and the status set `'ok' | 'missing'`.
- `RunTrace`: `specs_read` holds the injected paths (AC-69); a new optional field `specs_skipped:
  [{ path, reason: 'missing' | 'too_large' | 'unreadable' | 'not_allowed' | 'no_clone' }]`
  (absent in older traces, AC-70); `prompt_assembly.specs` holds the whole Project context text as
  sent, framing sentence included (AC-73). Today it holds only the joined wrapped blocks
  (`reviewer-core/src/prompt.ts:217`).
- Review input (server → reviewer-core): `specs` carries each document's path and text, instead of
  text only (`reviewer-core/src/review/run.ts:60`, `prompt.ts:108`).
- DB-visible: new storage of attachments (owner agent or skill, repo, path, position), deleted with
  its repo, agent or skill (AC-39, AC-40); a new migration, no backfill.
- Server setting: the list of context folder names (AC-10), documented in the server env reference.

## Design references (optional)
- `agent-context` (`docs/design/canvas.jsx:89`): `ScreenAgents tab=Context` →
  `ProjectContextList` (`docs/design/context_docs.jsx:77-112`, `ContextDocRow` `:18-41`,
  `DocPreviewDrawer` `:44-60`).
- `skill-context` (`docs/design/canvas.jsx:113`): `ScreenSkillsLab tab=Context` →
  `SkillContextSection asTab` (`docs/design/context_docs.jsx:115-163`).
- `context` and `e-context` (`docs/design/canvas.jsx:179,200`): `ScreenContext`
  (`docs/design/screen_tour_context.jsx:103-137`); sidebar item WORKSPACE → Project Context
  (`docs/design/chrome.jsx:4-7`; today the WORKSPACE section has only Pull Requests,
  `client/src/vendor/ui/nav.ts:23-25`).
- Run trace: `docs/design/screen_trace.jsx:73,96`; mock data `docs/design/data_context.jsx`,
  `docs/design/data2.jsx:46`.
- Kept from the design: row layout, "N of M attached", "N attached", the inheritance note, the
  4,000-token warning badge, the preview drawer, the type badge with text.
- Changed or added against the design: no drag handle and no "Order matters" text (attach order);
  no "Serializes as" block (its grouped headings do not match the real prompt); token size on every
  row; repo selector; "missing", "too large" and "unreadable" rows; inherited group in the agent
  tab; "missing" rows without a type show no type badge; no "Used by N agents" in the tab drawer
  (page panel only); "too large" and "unreadable" rows have no Preview in the tabs, and on the page
  they open a panel with "Preview unavailable: too large" or "Preview unavailable: not UTF-8"
  instead of markdown; the page has search, a footer without "chunks" or "Indexed", no coverage
  ring, no New file, New folder, Upload or Edit, and no `.devdigest/specs/` folder; the empty state
  names the configured folders ("No documents found in specs/, docs/, insights/"); the Resync hint
  and action replace "Re-index" and appear only while the repo has a clone, and the "clone not
  available" state is text only ("the clone appears after the repo is refreshed"); the trace entry is
  labelled
  "Project context — attached specs" (the design adds "(untrusted)", the client today shows
  "Project context (dynamic)", `client/messages/en/runs.json:51`).
- Not covered by the design: loading, error, no-repo and no-clone states, truncated list, skipped
  documents in the trace, live-log lines, Resync hint.

## Open questions
- None. The seven earlier items were answered by the user: `.md` extension case (AC-1), the "Used by
  N agents" count (AC-46), the test repo for the live check (AC-78, chosen by the user before the
  check), an empty or invalid folder setting (AC-84), non-UTF-8 files (AC-85, AC-86), the list time
  target (Non-functional requirements), accessibility (AC-79 to AC-83).
