# Intent Layer

**Status:** in progress
**Milestone:** L03 lab
**Modules touched:** server · client · reviewer-core

## Goal
A cheap classifier model explains why a PR was opened and what is in and out of scope. The
reviewer receives that as structured context, and the user sees it on the PR page before the
review results.

## Scope
- In:
  - one structured call of a cheap model (feature model `review_intent`) per computation, fed with
    the title, description, changed file paths and `@@` hunk header lines only;
  - references from the description (repo docs, GitHub issues / PRs, external https URLs) as extra
    context, within budgets;
  - persistence in `pr_intent`, with confidence, sources, missing context, model and `head_sha`;
  - `GET /pulls/:id/intent` (lazy compute) and `POST /pulls/:id/intent/recompute`;
  - a `## PR intent` section in the review prompt, before the diff;
  - an `IntentCard` on the PR page before the Description;
  - a structured log of the prompt composition of both calls (classifier and review).
- Out:
  - deterministic filtering of findings by scope: the scope rule is prompt text only;
  - editing the intent by hand;
  - background jobs: intent is computed on request or at review start, never on a schedule;
  - non-https URLs (http, file, ftp and the like are never fetched).

## Contract changes
Zod contracts in `@devdigest/shared`, **both copies identical** (`server/src/vendor/shared`
canonical, `client/src/vendor/shared`); the client imports them with `import type` only.
- `Intent` stays `{ intent, in_scope[], out_of_scope[] }`.
- New `IntentConfidence`: `low | medium | high`.
- New `IntentSource`: `{ kind, ref, status, chars }`, `status` is `used | truncated | unavailable`
  (`kind`: repo doc, issue / PR, external URL).
- New `IntentClassification`: the LLM output schema, `Intent` + `confidence`.
- `PrIntentRecord` is extended with `confidence`, `sources`, `missing_context`, `model`,
  `head_sha`, `computed_at`, `stale`.
- `PromptAssembly` gains an optional `intent` and optional `sections` (name, source, chars,
  ~tokens).
- Feature model `review_intent` default becomes `openrouter / deepseek/deepseek-v4-flash` (server
  and both client copies); it stays selectable in Settings → Models.
- `GitHubClient.getFileContent(repo, path, ref)` in `adapters.ts` (+ octokit implementation and
  mock).
- DB: one new migration (`pnpm db:generate`) adds columns to `pr_intent`: `confidence`, `sources`,
  `missing_context`, `model`, `head_sha`, `tokens_in`, `tokens_out`, `cost_usd`, `computed_at`.
  The table is owned by the new module `server/src/modules/intent/`; `upsertIntent` / `getIntent`
  move there.
- Routes (module `intent`):

  | Route | What it does |
  |---|---|
  | `GET /pulls/:id/intent` | `PrIntentRecord`; computes lazily when there is no record; 404 when the PR is not in the workspace |
  | `POST /pulls/:id/intent/recompute` | always recomputes; rate-limited to 5 per minute; single-flight per PR |

- i18n: new `client/messages/en/intent.json` (card title, IN / OUT SCOPE, confidence labels,
  stale badge, sources, missing context, Recompute).

## Behaviour
- **Data flow.**

  ```
  PR opened ─► GET /pulls/:id (fills pr_files) ─► GET /pulls/:id/intent
                                                    │ record exists? ─► return it (+ stale = head_sha ≠ pull.head_sha)
                                                    └ no ─► IntentService.compute()
  POST /pulls/:id/intent/recompute ─────────────────────────► IntentService.compute()
  POST /pulls/:id/review ─► executeRuns: loadDiff ─► intentForReview (cached if fresh, else compute)
                                                     └ error ─► warn in Live Log, review runs without intent
  compute():  title, body, head_sha + pr_files (paths, +/-, ONLY "@@ … @@" lines)
              + references from body (repo docs @head, issue/PR, external URLs) within budgets
              ─► ONE structured call of the cheap model (featureLlm 'review_intent')
              ─► confidence = min(model, source cap); missing_context built by code ─► upsert pr_intent
              ─► log: sections, model, ~tokens, savings vs the full diff
  Review:     reviewPullRequest({ …, intent }) ─► "## PR intent" before "## Diff to review" in every chunk
  ```
- **Input shaping.** The classifier gets the title, the body (≤ 4000 chars) and the file list
  (path, additions, deletions). For each file only the `@@` hunk header lines are included, never
  the bodies of changes (≤ 200 files, ≤ 8 headers per file). `maxTokens` is not passed (an empty
  answer from `deepseek-v4-flash` otherwise); timeout 120 s.
- **References.** Extracted from the description, best-effort and untrusted:
  - repo docs (`docs/`, `specs/`, `plans/`, `rfcs/`, `adr/`, `<module>/docs|specs`, `.md` /
    `.mdx` / `.txt`) read at the PR head through `GitHubClient.getFileContent`, falling back to
    the local clone (`git.readFile`: symlink guard, 1 MiB); paths are normalised and checked
    against the allowlist (no path traversal);
  - GitHub issues / PRs (`#N`, `closes #N`, URLs; up to 3);
  - external https URLs through the SSRF-guarded `HttpsTextFetcher`, behind the
    `INTENT_EXTERNAL_FETCH` flag (on by default).
  - Budgets: ≤ 5 references, ≤ 4000 chars each, ≤ 12 000 in total. A cut reference gets
    `status = truncated`. A reference that cannot be read gets `unavailable`, goes into
    `missing_context` and is never invented.
  - Reference contents enter the classifier request through `wrapUntrusted`.
- **Confidence** = min(model's own estimate, source cap). Caps: `low` for an empty description or
  an unavailable reference; `medium` for a description without a resolved doc / issue; `high` for
  a description plus at least one resolved doc / issue. `missing_context` is built by code, not
  by the model.
- **Staleness and recompute.**
  - `stale` = stored `head_sha` ≠ the PR's current `head_sha`.
  - GET computes only when no record exists; otherwise it returns the record, possibly stale.
  - A review recomputes only when `head_sha` differs; otherwise it uses the cache. It computes
    once per batch of runs.
  - Recompute always recomputes. Concurrent computes for one PR share a single flight.
- **Prompt injection into the review.** `## PR intent` sits between Callers and `## Diff to review`,
  in every chunk. The intent data is wrapped with `wrapUntrusted('intent', …)`. The scope rule is
  engine text outside the untrusted wrapper: do not comment on what is out of scope; a serious
  defect outside the scope yields at most ONE finding; the intent never lowers severity. The
  section is omitted when the intent is empty. `INJECTION_GUARD` already treats derived intent as
  untrusted. Filtering is by prompt only.
- **Best-effort.** A failed, timed-out or unconfigured intent never fails the review: a warning
  goes to the Live Log and the review runs without the section.
- **Logging.** Both calls (classifier and review) log their prompt composition as structured
  entries: section, source, chars, ~tokens, model, correlation id. No secrets, no diff bodies, no
  reference contents. `DEVDIGEST_PROMPT_LOG=verbose` is ignored when `NODE_ENV=production`. The
  classifier call also logs the savings against the full diff. The review's `prompt_assembly`
  trace carries `intent` and `sections`.
- **UI card.** `IntentCard` before the Description: summary, IN SCOPE and OUT OF SCOPE lists,
  confidence, a "PR changed" badge when `stale`, sources (unavailable ones marked), a
  missing-context note and a Recompute button. The query starts after the PR itself has loaded,
  so `pr_files` is filled.
- **Edge cases.**
  - No `pr_files` yet: the compute is not started before the PR load; the card shows its loading
    state.
  - No OpenRouter key: compute fails with a clear error, the card shows an error state, and
    reviews run without intent.
  - Model returns invalid JSON: schema validation fails, nothing is stored, same handling as above.
  - GitHub unavailable: doc references fall back to the clone; the rest become `unavailable`;
    confidence is capped at `low`.
  - Huge PR: the 200-file and 8-headers-per-file limits cut the input; the cut is logged.
  - Empty description: `low` confidence and a missing-context note, still a card.

## Acceptance criteria
- [ ] R1 The intent card correctly describes the purpose of the PR (summary, IN / OUT SCOPE).
- [ ] R2 The classifier is a separate cheap model, selectable on its own in Settings → Models
      (`review_intent`), default `openrouter / deepseek/deepseek-v4-flash`.
- [ ] R3 The classifier request contains no bodies of changes: only title, description, paths,
      counts and `@@` hunk header lines.
- [ ] R4 A plan or spec linked in the PR description is actually used and listed in sources.
- [ ] R5 Unavailable or cut references are marked (`unavailable` / `truncated`) and appear in
      the missing-context note, never invented.
- [ ] R6 A PR without a description shows confidence `low` and a missing-context note.
- [ ] R7 The review prompt has `## PR intent` between Callers and `## Diff to review`; it is
      omitted when the intent is empty.
- [ ] R8 The scope rule is outside the untrusted wrapper: at most one finding for a serious
      out-of-scope defect, and the intent never lowers severity.
- [ ] R9 Read-only agents cannot write files (the agents' tool allowlists enforce it).
- [ ] R10 The log shows the prompt composition (section, source, chars, ~tokens, model,
      correlation id) without secrets, diff bodies or reference contents.
- [ ] R11 The Live Log shows two separate calls: the flash classifier and the review.
- [ ] R12 A failing intent never fails the review; a changed `head_sha` shows the "PR changed"
      badge and Recompute refreshes the card. All checks are green and the onion baselines do not
      grow.
- [ ] Tests (D11, a separate task after the reviews): server-unit for hunk headers without bodies,
      reference guards (allowlist, https only, budgets), the confidence cap and the position of the
      prompt section; client for `IntentCard`; the existing suites and `.it.test` stay green.

## Decisions
- D3: a new module `server/src/modules/intent/` owns `pr_intent`; run-executor gets a port through
  a container getter, like `skillsForAgent`.
- D4: a migration adds `confidence`, `sources`, `missing_context`, `model`, `head_sha`, `tokens_in`,
  `tokens_out`, `cost_usd`, `computed_at` to `pr_intent`, so the card can show "PR changed".
- D5: GET computes lazily when there is no record; a review recomputes when `head_sha` differs;
  Recompute always recomputes.
- D6: all three reference types (repo files via `getFileContent` with a clone fallback, GitHub
  issues / PRs up to 3, external https URLs behind `INTENT_EXTERNAL_FETCH`), all best-effort and
  untrusted.
- D7: budgets: body ≤ 4000, ≤ 5 references, ≤ 4000 each, ≤ 12 000 total, ≤ 200 files, ≤ 8 `@@` per
  file; a cut sets `truncated`.
- D8: confidence = min(model, source cap); `missing_context` is built by code.
- D9: `## PR intent` between Callers and Diff; the scope rule is trusted text outside the wrapper;
  filtering by prompt only.
- D10: default `openrouter / deepseek/deepseek-v4-flash` in the server and both client copies; no
  `maxTokens`.
- D11: no tests in the feature tasks; a separate implementer test task runs after the reviews.
- D12: a structured prompt-composition log for both calls, no secrets, diff bodies or reference
  contents; verbose mode ignored in production.
- D13: lab-L03 is fast-forwarded to homework-L03 (both change brief.ts); the lab PR opens after PR #11 is merged or with base homework-L03.

## Open questions
- none (decisions D3–D13 approved as recommended, plan: `L03-lab-plan.md`, part 2).
