# Spec: Grouped Project Context
Spec ID: SPEC-03
Status: implemented
Supersedes: SPEC-01 (only these parts: the Non-goal at `specs/SPEC-01-project-context.md:33` as far as it excludes the skill "Serializes as" preview and states "the injection order is the attach order"; AC-61 "in collection order", now the grouped order of AC-8; AC-69 "in injection order", now the order of the grouped section, AC-15; the design-deviation note "no 'Serializes as' block" at line 490. Every other requirement of SPEC-01 stays in force. SPEC-01 is implemented and is not edited.)

## Problem and user
A reviewer-author attaches specs, design docs and insights to agents and skills (SPEC-01), and every
review of the repo receives them in one `## Project context` section as flat untrusted blocks in
attach order, each labelled only by its path (`reviewer-core/src/prompt.ts:190-194`). The reviewing
model cannot tell from the layout which documents are binding specifications, which are reference
docs and which are recorded lessons, so it weighs them alike. The course mentor's review of the
Project Context lab asked for the documents to be grouped under "Project specifications", "Project
docs" and "Project insights", so that the agent sees where each document comes from. The skill
editor design has a "Serializes as" preview of that grouping (`docs/design/context_docs.jsx:125-131,160-162`),
but SPEC-01 left it out because its headings did not match the real prompt (SPEC-01 line 490). Today the
author cannot see, before a run, how the attached documents are laid out in the prompt.

## Goals / Non-goals
- Goal: group the documents of the `## Project context` section under fixed trusted sub-headings,
  one per document type, inside the single existing section, with no new LLM call.
- Goal: show the same grouping, paths only, as a "Serializes as" preview in the skill Project
  context tab and in the agent Context tab, built by the same rule as the run.
- Goal: show a token subtotal per group in the preview.
- Non-goal: one `##` section per group, as the design draws it (rejected by the user: it would change
  the prompt section list and the single trace entry).
- Non-goal: changing the framing sentence (SPEC-01 AC-60), `INJECTION_GUARD`, the system message, the
  order of prompt sections, the grounding gate, the score formula, the findings contract, the
  `RunTrace` contract or the live-log lines.
- Non-goal: grouping the documents in the PR Brief prompt (SPEC-02); it stays as it is.
- Non-goal: an MCP tool or an e2e flow for this feature.
- Non-goal: document text or the framing sentence in the preview; "missing" attachments in the
  preview.
- Non-goal: mapping document types to headings in the client; the client shows the headings the API
  returns.
- Non-goal: a footer hint in the agent Context tab that lists the groups ("Sent as …") (proposed,
  rejected by the user: the preview covers it).
- Non-goal: drag-reorder of groups or documents, configurable group headings, a UI for the
  folder-name setting.
- Non-goal: rewriting traces stored before this feature.

## User stories
- As a reviewer-author, I want the review prompt to group attached documents by their source folder,
  so that the reviewing agent knows whether a document is a specification, a doc or an insight.
- As a reviewer-author, I want to see in the Context tab how my attachments will be laid out in the
  prompt, so that I know what the agent receives before I run a review.

## Acceptance criteria (EARS)
**Grouping rule** (shared by the run and the preview)
- AC-1 (Ubiquitous): The grouping rule shall put each document into the group of its type, where the
  type is the configured folder name of SPEC-01 AC-5.
- AC-2 (Ubiquitous): The grouping rule shall give the group of the type `specs`, `docs` or
  `insights`, compared case-insensitively, the heading "Project specifications", "Project docs" or
  "Project insights" respectively.
- AC-3 (Ubiquitous): The grouping rule shall give the group of any other type X the heading
  "Project X", with X spelled as in the folder-name setting (`adr` gives "Project adr").
- AC-4 (Ubiquitous): The grouping rule shall order the groups by the position of their type in the
  configured folder-name list (default `specs`, `docs`, `insights`).
- AC-5 (Ubiquitous): The grouping rule shall keep the documents inside a group in collection order
  (SPEC-01 AC-57: the agent's attachments in attach order, then each enabled linked skill's
  attachments in skill link order, first occurrence of a path only).
- AC-6 (Ubiquitous): The grouping rule shall leave out every group that has no document.

**Review prompt**
- AC-7 (Ubiquitous): The `## Project context` section shall start with its heading line followed by
  the framing sentence of SPEC-01 AC-60, both unchanged.
- AC-8 (Ubiquitous): After the framing sentence, the `## Project context` section shall contain, for
  each group in the order of AC-4, one line `### <group heading>` followed by the untrusted blocks of
  that group's documents in the order of AC-5.
- AC-9 (Ubiquitous): Every group heading line shall stand outside every untrusted block.
- AC-10 (Ubiquitous): A group heading shall be built only from the folder-name setting and the fixed
  texts of AC-2 and AC-3, never from a document path or a document's text.
- AC-11 (Ubiquitous): The feature shall leave the `INJECTION_GUARD` text, the system message, the
  order of prompt sections, the grounding gate and the score formula unchanged.
- AC-12 (Ubiquitous): A review run with grouped documents shall make the same number of LLM calls as
  the same run had before this feature.
- AC-13 (Event-driven): WHEN a review run uses the map-reduce strategy, every per-file call shall carry
  the same grouped `## Project context` section, with the same groups and order.
- AC-14 (Unwanted behaviour): IF a run injects no document, THEN the review prompt shall contain no
  `## Project context` section and no group heading line.

**Run trace**
- AC-15 (Ubiquitous): The run trace field `specs_read` shall list the paths of the injected documents
  in the order in which they appear in the `## Project context` section.
- AC-16 (Ubiquitous): The trace field `prompt_assembly.specs` shall hold the whole grouped section as
  sent, group heading lines included, so that the expanded "Project context — attached specs" entry
  of the run trace drawer shows them (SPEC-01 AC-73).
- AC-17 (Ubiquitous): The prompt assembly of a run shall record the grouped section as one section
  named "Project context", as before this feature.
- AC-18 (Ubiquitous): The `RunTrace` contract shall keep its fields and their types unchanged.
- AC-19 (Ubiquitous): The run trace drawer shall show a trace stored before this feature with its
  stored, ungrouped Project context text.

**Outline in the context routes**
- AC-20 (Ubiquitous): The responses of `GET /skills/:id/context` and `PUT /skills/:id/context` shall
  contain the field `outline`: the groups that the grouping rule builds from the skill's attachments
  for the repo with the status `ok`, in attach order.
- AC-21 (Ubiquitous): The responses of `GET /agents/:id/context` and `PUT /agents/:id/context` shall
  contain the field `outline`: the groups that the grouping rule builds from the documents a review run
  of that agent for that repo would inject, that is the agent's own attachments and the inherited
  attachments with the status `ok`, in collection order, each path once.
- AC-22 (Ubiquitous): Each `outline` group shall carry its type, its heading, its token subtotal and
  the paths of its documents in order.
- AC-23 (Ubiquitous): The token subtotal of an `outline` group shall be the sum of the token sizes of
  its documents, counted with the SPEC-01 AC-6 counter, each path once.
- AC-24 (Unwanted behaviour): IF an attachment, own or inherited, has the status `missing`, THEN
  `outline` shall not contain its path.
- AC-25 (Unwanted behaviour): IF the owner has no attachment with the status `ok` for the repo, or the
  repo has no local clone, THEN `outline` shall be an empty list.
- AC-26 (Ubiquitous): For the same attachments and the same clone state, the group headings and the
  path order of an agent's `outline` shall equal the group heading lines and the document order of
  the `## Project context` section that a review run of that agent for that repo sends.

**"Serializes as" preview in the tabs**
- AC-27 (Ubiquitous): The skill Project context tab shall show, below its document list, a block
  labelled "Serializes as" that renders the skill's `outline` for the selected repo.
- AC-28 (Ubiquitous): The agent Context tab shall show, below its document list and its inherited
  documents, a block labelled "Serializes as" that renders the agent's `outline` for the selected repo.
- AC-29 (Ubiquitous): The "Serializes as" block shall render, as preformatted plain text, the line
  `## Project context`, then for each `outline` group the line `### <heading>` followed by one line
  `- <path>` per document, in `outline` order.
- AC-30 (Ubiquitous): The "Serializes as" block shall show each group's token subtotal as
  "≈ N tokens", N in the format of SPEC-01 AC-20, next to the group's `### <heading>` line and outside
  that line's text, so that the line text equals the heading line the run sends.
- AC-31 (Ubiquitous): The "Serializes as" block shall show no document text and no framing sentence.
- AC-32 (Unwanted behaviour): IF `outline` is empty, THEN the tab shall show no "Serializes as" block.
- AC-33 (State-driven): WHILE the tab's document list or the owner's attachments are loading or have
  failed to load, the tab shall show no "Serializes as" block (the tab shows the loading or error
  state of SPEC-01 AC-49, AC-50).
- AC-34 (Event-driven): WHEN an attachment save succeeds and no other save of the same owner and repo
  is pending, the "Serializes as" block shall show the `outline` of that save's response.
- AC-35 (Unwanted behaviour): IF an attachment save fails, THEN the "Serializes as" block shall keep
  the `outline` it showed before the save.
- AC-36 (Event-driven): WHEN the user types in the tab's search field, the "Serializes as" block shall
  stay unchanged.
- AC-37 (Event-driven): WHEN the user selects another repo in the tab's repo selector, the "Serializes
  as" block shall show the `outline` for that repo.
- AC-38 (Ubiquitous): The "Serializes as" block shall be exposed to assistive technology as one
  preformatted text region with the accessible name "Serializes as".
- AC-39 (Ubiquitous): The "Serializes as" label and the "≈ N tokens" subtotal text shall come from
  next-intl messages; group headings and paths shall be shown as the API returns them.

## Edge cases
- The same path attached on the agent and on a linked skill: it appears once, in the group of its
  type, at its first occurrence (AC-5, AC-21; SPEC-01 AC-57).
- Nested configured folders (`docs/specs/a.md`): the type is `docs` (SPEC-01 AC-5), so the document
  is under "Project docs" (AC-1, AC-2).
- Documents of only one type: one group heading is still written (AC-8) and shown (AC-29).
- Folder-name setting `adr,specs`: the groups are "Project adr", then "Project specifications"
  (AC-3, AC-4).
- Folder-name setting with another letter case (`Specs`): the heading is "Project specifications"
  (AC-2).
- Two configured names that give the same heading text (`specs` and `specifications`): two separate
  groups with the same heading text, in configured order; each block is still labelled by its path
  (AC-4, AC-8).
- The folder-name setting changed after a document was attached, so its path has no type: the
  attachment is "missing" and skipped (SPEC-01 AC-31, AC-59), so it is in no group (AC-24) and not
  in the prompt.
- An attachment whose file is absent, too large or not UTF-8: "missing" in the tab, left out of the
  preview (AC-24) and skipped by the run (SPEC-01 AC-59).
- Repo without a local clone: every attachment is "missing" (SPEC-01 AC-31), `outline` is empty and
  no block is shown (AC-25, AC-32).
- Document text that contains lines such as `### Project specifications`, `## Project context` or
  `</untrusted>`: the text stays inside its untrusted block with the closing delimiter escaped as
  today (SPEC-01 AC-61, AC-63) and creates no group (AC-9, AC-10).
- Map-reduce strategy: every per-file call carries the same grouped section (AC-13); the call count
  stays the same (AC-12).
- More than 500 documents in the repo: attachments beyond the list cut are still `ok`, so they are in
  `outline` and in the prompt (SPEC-01 AC-19, AC-57).
- Many attachments (up to 1,000 paths per owner and repo, the existing save limit): the preview lists
  every path (AC-29).
- A disabled or unlinked skill: its documents are not in the agent's `outline` (AC-21) and not in the
  run (SPEC-01 AC-57).
- A skill's attachments saved while an agent that links it is open in another view: the agent
  attachment data is reloaded after a skill save (existing behaviour), so the agent's "Serializes as"
  block shows the new `outline` on its next load (AC-21, AC-28).
- Rapid repeated checkbox clicks: saves go out one at a time and the later save wins (SPEC-01 AC-38);
  the block shows the response of the last save (AC-34); a failed save leaves it unchanged (AC-35).
- The clone changes between loading the tab and starting a run: the run reads the clone at its start
  (SPEC-01 AC-58), so the run can differ from a stale preview until the list is reloaded (Resync,
  SPEC-01 AC-56).
- Token totals: the tab total (SPEC-01 AC-25, AC-26) counts the same documents as `outline` (missing
  excluded, each path once), so it equals the sum of the group subtotals (AC-23).
- Traces stored before this feature: shown as stored (AC-19).
- Another workspace's agent, skill or repo id: 404 with the error envelope, unchanged (SPEC-01 AC-12).
- i18n: group headings are prompt text produced by the server in English and are not translated
  (AC-39).
- Migration and backfill: not applicable; the feature adds no stored data.
- LLM or OpenRouter failure, missing provider key, API restart during a run: unchanged existing
  behaviour; the grouping adds no failure mode.

## Non-functional requirements
- Cost: zero new LLM, embedding or network calls (AC-12). The prompt grows by one line per non-empty
  group, at most one line per configured folder name.
- Performance: building `outline` reads no file beyond the reads the agent and skill context routes
  already make; a test with a counting fake reader checks that the read count is unchanged.
- Security: group headings are trusted text built only from the server setting and fixed texts
  (AC-9, AC-10); `INJECTION_GUARD` and the untrusted wrapping are unchanged (AC-11).
- Accessibility: the preview is one labelled preformatted region (AC-38) and states token subtotals in
  text (AC-30).
- Verification: hermetic tests check (1) a prompt with documents of two types has the group heading
  lines in configured order with the blocks under them (AC-8); (2) for one agent and clone state, the
  `outline` order equals the `specs_read` order of a stub-model run (AC-15, AC-26); (3) the tab renders
  `outline` as specified (AC-29, AC-30, AC-32).

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Document type | deterministic: path + folder-name setting | SPEC-01 AC-5 (`server/src/modules/project-context/domain.ts:50-72`), setting `PROJECT_CONTEXT_FOLDERS` | setting read at API start; type per request and per run | no type: the document is "missing" or skipped and is in no group (AC-24) |
| Group heading | deterministic: fixed texts + folder-name setting | AC-2, AC-3 | constant per API start | n/a |
| Group order | deterministic: order of the folder-name setting | `server/src/platform/config.ts:89-114` (order kept, duplicates removed) | API start | default `specs`, `docs`, `insights` |
| Order inside a group | deterministic: collection order | SPEC-01 AC-57 (attachments, skill links) | per request and per run | n/a |
| Grouped `## Project context` section | deterministic: prompt assembly | reviewer-core prompt assembly | per LLM call of a run | section absent (AC-14) |
| `outline` (groups, headings, paths) | deterministic: the grouping rule over attachments with the status `ok` | new field of `AgentContext` and `SkillContext` (`GET`/`PUT /agents/:id/context`, `GET`/`PUT /skills/:id/context`) | each GET and PUT | empty list (AC-25) |
| Group token subtotal | deterministic: SPEC-01 AC-6 token counter | token sizes the context routes already compute | each GET and PUT | group absent |
| `specs_read` order | deterministic: run output | `run_traces.trace` (`RunTrace`) | written once per run | empty list |
| Review findings | reused: the existing review call(s), 0 new LLM calls per run | LLM via reviewer-core | per run | unchanged failed-run path |

## Untrusted inputs
- Document text: unchanged handling, only inside untrusted blocks of the `## Project context`
  section, closing delimiter escaped, never in the system message (SPEC-01 AC-61, AC-63). The group
  heading lines are outside the blocks and never contain document text or paths (AC-9, AC-10).
- Document paths: escaped in block labels as before (SPEC-01 AC-62); in the preview shown as plain
  preformatted text, never rendered as markdown or HTML (AC-29).
- The folder-name setting is operator-controlled server configuration, validated at start-up
  (SPEC-01 AC-84), and is the only variable input of a heading (AC-3, AC-10).

## Modules and external contract (optional)
Modules: reviewer-core (assembly of the grouped section), server (grouping rule, `outline` in the
context routes, documents with their group in the review input, `specs_read` order), client (the
"Serializes as" block in both tabs). MCP is unchanged; reviews started through the MCP tool
`run_agent_on_pr` reach the same run path and get the same grouping. The PR Brief prompt is unchanged.

```mermaid
sequenceDiagram
  participant UI as client (Context tabs)
  participant API as server API
  participant FS as repo local clone
  participant DB as Postgres
  participant RC as reviewer-core
  participant LLM as LLM provider
  UI->>API: get or save attachments (agent or skill, repo)
  API->>DB: attachments, enabled linked skills
  API->>FS: guarded reads (status, token size)
  API-->>UI: attachments, inherited, total, outline (groups, headings, subtotals, paths)
  Note over UI,LLM: review run (existing trigger)
  API->>DB: attachments of the agent and its enabled linked skills
  API->>FS: read each document, skip failures
  API->>RC: review input: documents with path, text and group
  RC->>LLM: same calls as before, section with group sub-headings
  LLM-->>RC: review
  RC-->>API: review and prompt assembly (grouped section)
  API->>DB: trace (specs_read in section order, prompt_assembly.specs)
```

What the user sees when a hop fails: a context GET fails → the tab's inline error with Retry and no
block (AC-33; SPEC-01 AC-50); a save fails → reverted checkbox, toast, unchanged block (AC-35;
SPEC-01 AC-37); a document cannot be read at run time → skipped, trace row and log line (SPEC-01
AC-59, AC-71, AC-75); LLM failure → the existing failed-run path.

Contracts (both `@devdigest/shared` copies: `server/src/vendor/shared`, `client/src/vendor/shared`):
- `AgentContext` and `SkillContext` (responses of `GET`/`PUT /agents/:id/context` and
  `GET`/`PUT /skills/:id/context`) gain `outline: [{ type: string, heading: string, tokens: int,
  paths: string[] }]`, ordered by AC-4, paths ordered by AC-5, empty when nothing with the status
  `ok` is attached (AC-20 to AC-25). All existing fields are unchanged.
- Review input (server → reviewer-core): each project-context document carries its group (type and
  heading) in addition to its path and text.
- `RunTrace`: unchanged (AC-18); only the order of `specs_read` (AC-15) and the content of
  `prompt_assembly.specs` (AC-16) change.
- No new route, no DB change, no migration.

Documentation to update when the feature is implemented (outside this spec file):
- `docs/agent-prompts/README.md:43-70`: the layout of `## Project context` with the group sub-headings,
  their order and the heading texts.
- `docs/design/README.md:67,74`: implementation status of the `agent-context` and `skill-context`
  artboards ("Serializes as" now implemented with `###` sub-headings).

## Design references (optional)
- `skill-context` (`docs/design/canvas.jsx:113`): `ScreenSkillsLab tab=Context` →
  `SkillContextSection asTab` (`docs/design/context_docs.jsx:115-163`); the grouped preview is built at
  `:125-131` and drawn at `:160-162`.
- `agent-context` (`docs/design/canvas.jsx:89`): `ProjectContextList` (`docs/design/context_docs.jsx:77-112`);
  the design has no preview there, only the text that documents go into one `## Project context`
  block (`:97-98`, `:109-110`).
- Kept from the design: the label "Serializes as", one `- <path>` line per document, the three default
  heading texts and their order, empty groups left out, no block when nothing is attached.
- Changed against the design: the preview starts with `## Project context` and the groups are `###`
  sub-headings inside it (the design draws `## Project specifications` and so on, which disagrees with
  the agent tab's single `## Project context` block); a token subtotal per group; the preview also in
  the agent Context tab, with inherited documents; "missing" attachments left out; headings for other
  configured folder names ("Project X"); group order follows the folder-name setting.
- Not covered by the design: loading and error states, missing attachments, other folder names,
  inherited documents, the prompt itself.

## Open questions
- None. The user answered every question of the analysis: one spec per change, the prompt shape
  (sub-headings inside one section), group order and empty groups, headings for other folder names,
  where the preview appears and what it shows, missing attachments, one grouping rule for run and
  preview, framing sentence and trace unchanged, scope of the PR Brief, MCP and e2e, and the
  accepted and rejected UX proposals.
