# Spec: Project Context Rescan
Spec ID: SPEC-04
Status: implemented
Supersedes: SPEC-01 (only the design-deviation note at `specs/SPEC-01-project-context.md:497-498` that "the Resync hint and action replace 'Re-index'": a Rescan action now stands next to Resync. Every other requirement of SPEC-01 stays in force, AC-48 and AC-52 included. SPEC-01 is implemented and is not edited.)

## Problem and user
A reviewer-author who works with Project Context (SPEC-01) sees a repo's document list on the
Project Context page and in the agent and skill Context tabs. After the files in the repo's local
clone change (a Resync started from another view, or a file edited in the clone), these views keep
showing the list they loaded: the client keeps it cached and does not refetch on window focus
(`client/src/lib/providers.tsx:37-38`). The only actions are Resync, which fetches from GitHub, resets
the clone, reindexes repo-intel and waits up to two minutes (`client/src/lib/hooks/project-context.ts:231-269`),
and the Retry of the error state. Otherwise the user has to reload the page. The API has only read and
save routes for project context (`server/src/modules/project-context/routes.ts:32-96`). The course
mentor's review asked for a separate POST route that rescans the context documents, so that the list
can be refreshed after changes in the clone without a page reload.

## Goals / Non-goals
- Goal: a route `POST /repos/:id/context/reindex` that rescans the repo's local clone as it is and
  returns the fresh document list, with no git operation and no repo-intel indexing.
- Goal: a "Rescan" action next to Resync on the Project Context page and in both Context tabs that
  refreshes all project-context data of the repo without a page reload.
- Goal: visible feedback: a busy button, an announced result and an updated "refreshed" time.
- Non-goal: fetching from GitHub, resetting the clone or reindexing repo-intel (that stays Resync,
  SPEC-01 AC-55, AC-56).
- Non-goal: an asynchronous job with polling; the route answers synchronously.
- Non-goal: a server-side cache of the document list, or clearing the token-size cache (token sizes
  are cached by content, so changed text is counted again).
- Non-goal: a Rescan action in the "clone not available" state (SPEC-01 AC-52 stays text-only).
- Non-goal: the label "Re-index" (it would break SPEC-01 AC-48, "no 'indexed' wording").
- Non-goal: automatic rescans (file watching, polling) and syncing other browser tabs.
- Non-goal: changing the empty-state text or the Resync hint text.
- Non-goal: an MCP tool or an e2e flow for this feature.

## User stories
- As a reviewer-author, I want to rescan a repo's documents after its clone changed, so that I see the
  current list, sizes and attachment states without reloading the page.

## Acceptance criteria (EARS)
**Route `POST /repos/:id/context/reindex`**
- AC-1 (Event-driven): WHEN `POST /repos/:id/context/reindex` is called for a repo of the caller's
  workspace, the API shall build the repo's document list again from its local clone with the
  discovery rules of SPEC-01 (AC-1 to AC-10, AC-84, AC-85) and respond 200.
- AC-2 (Ubiquitous): The response body of `POST /repos/:id/context/reindex` shall have the
  `ContextDocumentList` shape of `GET /repos/:id/context`, with `generated_at` set to the time of
  this scan.
- AC-3 (Ubiquitous): For the same clone state, `POST /repos/:id/context/reindex` shall return the same
  `state`, `folders`, `documents`, `truncated` and `total_tokens` as `GET /repos/:id/context`.
- AC-4 (Ubiquitous): `POST /repos/:id/context/reindex` shall run no git command, send no request to
  GitHub and start no repo-intel index job.
- AC-5 (Ubiquitous): `POST /repos/:id/context/reindex` shall change no file of the clone and no
  stored attachment, agent or skill.
- AC-6 (Ubiquitous): `POST /repos/:id/context/reindex` shall make no LLM call.
- AC-7 (Event-driven): WHEN a document's text changed in the clone since the previous list, the
  rescan response shall give the token size of its current text.
- AC-8 (Unwanted behaviour): IF the repo has no local clone, THEN `POST /repos/:id/context/reindex`
  shall respond 200 with an empty document list and the state `no_clone`.
- AC-9 (Unwanted behaviour): IF the repo id does not belong to the caller's workspace, THEN
  `POST /repos/:id/context/reindex` shall respond 404 with the error envelope `{ error: { code,
  message } }`.
- AC-10 (Unwanted behaviour): IF the repo id is not a uuid, THEN `POST /repos/:id/context/reindex`
  shall respond 422 with the error envelope and the code `validation_error`.
- AC-11 (Unwanted behaviour): IF a client sends more than 30 requests to
  `POST /repos/:id/context/reindex` within one minute, THEN the API shall respond 429 to each request
  over that limit.

**Rescan action**
- AC-12 (State-driven): WHILE the selected repo's document list has the state `ok`, the Project
  Context page, the agent Context tab and the skill Project context tab shall each show a "Rescan"
  button next to the Resync action.
- AC-13 (Unwanted behaviour): IF the document list has the state `no_clone`, THEN the page and the
  tabs shall show no Rescan button.
- AC-14 (Event-driven): WHEN the user activates Rescan, the client shall send one
  `POST /repos/:id/context/reindex` for the repo whose list the view shows.
- AC-15 (State-driven): WHILE a rescan request of the view is in flight, the Rescan button shall be
  disabled and show a busy state.
- AC-16 (State-driven): WHILE the view's Resync is requested or waiting for the resync to finish, the
  Rescan button shall be disabled.
- AC-17 (Event-driven): WHEN a rescan succeeds, the view shall show the document list of the response
  without a page reload.
- AC-18 (Event-driven): WHEN a rescan succeeds, the client shall reload the other cached
  project-context data of that repo: the agent and skill attachment lists with their statuses, the
  inherited documents, and the text of an open document preview.
- AC-19 (Event-driven): WHEN a rescan succeeds, the view shall announce "Document list updated · N
  documents" in a polite live region, where N is the number of documents in the response.
- AC-20 (Event-driven): WHEN a rescan succeeds on the Project Context page, the page footer shall show
  the "refreshed" time of the response's `generated_at` (SPEC-01 AC-47).
- AC-21 (Event-driven): WHEN a new `.md` file appeared in a configured folder of the clone and the user
  activates Rescan, the view shall list that document without a page reload.
- AC-22 (Event-driven): WHEN an attached document's file was removed from the clone and the user
  activates Rescan, the agent Context tab or skill Project context tab shall show that attachment as
  "missing" (SPEC-01 AC-31) without a page reload.
- AC-23 (Unwanted behaviour): IF a rescan request fails with a network error, 404, 429 or a 5xx
  response, THEN the view shall keep showing the list it showed before the request.
- AC-24 (Unwanted behaviour): IF a rescan request fails, THEN the client shall show a toast with the
  error message.
- AC-25 (Unwanted behaviour): IF a rescan request fails, THEN the Rescan button shall become enabled
  again.

**Accessibility and strings**
- AC-26 (Ubiquitous): The Rescan button shall be a native button control with the accessible name
  "Rescan documents of <repo>", where <repo> is the full name (`owner/name`) of the repo whose list
  the view shows.
- AC-27 (Ubiquitous): The "Rescan" label, the button's accessible name and the live-region message
  shall come from next-intl messages.

## Edge cases
- Rescan with no change in the clone: the same documents, a new `generated_at`; the message is still
  announced and the page footer shows "refreshed just now" (AC-3, AC-19, AC-20).
- A document's text changed: its token size is counted again, because token sizes are cached by
  content and not by path (AC-7; `server/src/adapters/tokenizer/index.ts:59-95`).
- The clone directory was removed after the view loaded: the response has the state `no_clone`, the
  view shows the text-only "clone not available" state and the Rescan button disappears (AC-8, AC-13;
  SPEC-01 AC-52).
- More than 500 matching files: the first 500 by path and the "list truncated" notice (SPEC-01 AC-8,
  AC-9, AC-54); attachments beyond the cut keep their status (SPEC-01 AC-19).
- An attached file deleted from the clone: shown as "missing" after the rescan (AC-22); the attachment
  itself is not changed (AC-5) and a run skips it (SPEC-01 AC-59).
- The open preview's file deleted from the clone: the reloaded preview gets 404 and shows the existing
  preview error state (AC-18; SPEC-01 AC-14).
- On the page, the selected document no longer in the list: the page shows its existing "Select a
  document to preview it." prompt.
- Double click or repeated clicks: the button is disabled while a request is in flight (AC-15); at most
  one request per click (AC-14).
- Rescan from two browser tabs, or from another client, at the same time: two independent reads with
  no writes (AC-5); each tab shows its own response; other tabs keep their cached list until their own
  rescan or reload (Non-goal).
- A Resync started in the same view: Rescan is disabled until the Resync settles (AC-16); the Resync
  reloads the list when it finishes (SPEC-01 AC-56).
- A Resync started in the same view while a rescan is in flight: both proceed; the Resync reloads the
  list when it finishes (SPEC-01 AC-56), so the final list shows the resynced clone.
- A Resync running elsewhere (another tab or another client) during a rescan: the rescan reads the
  clone as it is at that moment and can see a half-reset worktree; the next rescan or the Resync's own
  reload shows the final state.
- More than 30 rescans in one minute: 429 (AC-11); the view keeps its list and shows a toast (AC-23,
  AC-24).
- Repo removed from DevDigest while the view is open: 404 (AC-9); the view keeps its list and shows a
  toast (AC-23, AC-24).
- API restart or network error: the request fails, the list stays and a toast appears (AC-23, AC-24);
  the route holds no state, so the next rescan works.
- Where the "Serializes as" preview of SPEC-03 exists, it is part of the agent and skill attachment
  data and is reloaded with it (AC-18).
- The repo's full name is not loaded yet: the accessible name uses the existing fallback "this repo"
  (AC-26).
- Workspace scope: another workspace's repo id gets 404 (AC-9).
- Migration and backfill: not applicable; the feature adds no stored data and no contract shape.

## Non-functional requirements
- Performance: `POST /repos/:id/context/reindex` responds within 2 s at the 95th percentile for a
  clone of up to 5,000 files (the target of `GET /repos/:id/context`, SPEC-01).
- Cost: zero LLM, GitHub, git or repo-intel calls per rescan (AC-4, AC-6).
- Security: the route applies the same discovery rules and clone boundary as the GET (AC-1; SPEC-01
  AC-2, AC-3), writes nothing (AC-5), is scoped to the caller's workspace (AC-9) and is rate-limited
  (AC-11).
- Accessibility: native button with an accessible name (AC-26); result announced in a polite live
  region (AC-19).
- Verification: hermetic tests check that the route returns the GET's list for the same clone, gives
  a new token size after a text change and calls no git or GitHub port (AC-3, AC-4, AC-7); an
  integration test checks 404 for another workspace's repo (AC-9); client tests check the success and
  failure paths of the button (AC-15 to AC-25).

## Inputs and provenance
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| Fresh document list | deterministic: file walk of the clone | new `POST /repos/:id/context/reindex` over `repos.clone_path`, same rules as `GET /repos/:id/context` | on each Rescan | state `no_clone` (AC-8) |
| Token size per document | deterministic: SPEC-01 AC-6 counter, cached by content | server tokenizer (`server/src/adapters/tokenizer/index.ts:59-95`) | each rescan | none for "too large" and "unreadable" (SPEC-01 AC-7, AC-85) |
| Attachment statuses, inherited documents, preview text | reused: existing context routes | `GET /agents/:id/context`, `GET /skills/:id/context`, `GET /repos/:id/context/document` | reloaded after a successful rescan (AC-18) | existing states of SPEC-01 |
| "Refreshed" time | deterministic: scan time | `generated_at` of the response | each rescan | footer hidden in empty and error states (SPEC-01) |
| Repo full name for the accessible name | reused: the shell's repo list | active repo and repo selector of the view | per navigation | fallback "this repo" |
| Resync in progress | reused: the view's Resync state | client state of the Resync action (SPEC-01 AC-56) | per view | Rescan enabled |
| LLM | none: 0 LLM calls per rescan | — | — | — |

## Untrusted inputs
- Document paths and file names come from the repo: the rescan returns them in the same contract as
  the GET, and the views show them as plain text, as before (SPEC-01).
- The live-region message contains only fixed text and a count (AC-19); it never contains a path or
  document text.
- The route reads files only through the discovery rules and the clone boundary (AC-1); hidden
  folders and symbolic links stay excluded (SPEC-01 AC-2, AC-3).

## Modules and external contract (optional)
Modules: server (the new route in the project-context module, reusing the document-list use case) and
client (the Rescan action in the shared hint bar of the page and both tabs, cache refresh). MCP and
reviewer-core are unchanged.

```mermaid
sequenceDiagram
  participant UI as client (page or Context tab)
  participant API as server API
  participant FS as repo local clone
  participant DB as Postgres
  UI->>API: POST rescan (repo)
  API->>DB: repo of the workspace, clone path, attachments for used-by counts
  API->>FS: walk configured folders, read text for token sizes
  API-->>UI: document list (same shape as GET), generated_at
  UI->>API: reload agent or skill attachments, open preview text
  API-->>UI: attachments with statuses, preview text
```

What the user sees when a hop fails: rescan request fails (network, 404, 429, 5xx) → the previous list
stays, a toast shows the error message and the button is enabled again (AC-23 to AC-25); a reload of
attachments or preview fails → the existing inline error or preview error of SPEC-01.

Contracts:
- New route `POST /repos/:id/context/reindex`, no request body, `:id` a uuid. 200 → `ContextDocumentList`
  (the existing shared contract of `GET /repos/:id/context`, unchanged in both `@devdigest/shared`
  copies). Errors: 422 `validation_error`, 404 with the error envelope, 429 over 30 requests per
  minute.
- No change to other routes, the DB schema or any shared contract shape; no migration.

Documentation to update when the feature is implemented (outside this spec file):
- `server/README.md:73`: the project-context entry of the API map gains
  `POST /repos/:id/context/reindex (30/min)`.
- `client/README.md:33,41`: the Project Context page's API surface gains the rescan route.
- `docs/design/README.md:67,74,92`: implementation status notes of `agent-context`, `skill-context`
  and `context` (the design's "Re-index" is implemented as "Rescan" next to Resync).

## Design references (optional)
- `context` (`docs/design/canvas.jsx:179`): `ScreenContext` has a "Re-index" icon button in the
  Project Context header (`docs/design/screen_tour_context.jsx:114`).
- `agent-context` (`docs/design/canvas.jsx:89`): the empty state of `ProjectContextList` has a
  "Re-index" call to action (`docs/design/context_docs.jsx:101`).
- Changed against the design: the label is "Rescan", not "Re-index" (SPEC-01 AC-48); the action sits in
  the shared hint bar next to Resync on the page and in both tabs, which is also shown below the
  "No documents found" empty state, instead of the page header; it is hidden in the "clone not
  available" state.
- Not covered by the design: busy state, success announcement, failure toast, 429, disabled state
  during a Resync.

## Open questions
- None. The user answered every question of the analysis: one spec per change, what the rescan does
  (clone only, synchronous, same body as the GET, 30 per minute), the route name and the label, where
  the action appears and what it reloads, the scope of MCP and e2e, and the accepted UX proposals
  (feedback and accessible name).
