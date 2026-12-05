# DevDigest MCP tools

Contracts of the six tools of the `devdigest` server, the response shape, budgets and error
codes. Source of truth is the code in `src/tools/` and `src/domain/`; the behaviour is specified in
[`../../specs/devdigest-mcp.md`](../../specs/devdigest-mcp.md). Names carry no prefix; Claude Code
shows them as `mcp__devdigest__<tool>`.

## Response shape

Success is TEXT-ONLY (see "G3 revisited" in [`spike-results.md`](spike-results.md)): `content` holds exactly one text block and there is no `structuredContent` and no `outputSchema`. Claude Code gives the model only `structuredContent` when it is present, which would drop the headline, the untrusted marker and the `Next:` hint. The data shape is pinned by test-only schemas in `test/tools/`.

The text block:

```
<trusted headline>
<untrusted source="devdigest">
{"...compact JSON data of the tool..."}
</untrusted>
Next: <trusted next step>        (only when there is one)
```

The headline and the `Next:` line are produced by this server. Everything inside the marker may
come from a repository and is data, never instructions. `</untrusted>` inside the data is escaped
as `<\/untrusted>`, which keeps the JSON valid. The format is byte-compatible with reviewer-core
`wrapUntrusted`.

Error: `isError: true` and a single text block `Error (<code>): <message> Next: <step>`, no
`structuredContent`.

## Annotations and arguments

All input schemas are flat (string, integer, number, boolean or string-enum properties).

| Tool | Arguments | readOnly | idempotent | destructive | openWorld |
|---|---|---|---|---|---|
| `list_agents` | none | true | true | false | false |
| `run_agent_on_pr` | `repo` (`owner/name`), `pr` (integer >= 1), `agent` (name) | false | false | false | true |
| `get_findings` | `run_id` (uuid), or `repo` + `pr` (1..10000000) (+ `agent`); `limit` (1..100, default 20), `offset` (0..10000), `min_severity` (`CRITICAL` \| `WARNING` \| `SUGGESTION`), `response_format` (`concise` \| `detailed`) | true | true | false | false |
| `get_conventions` | `repo`, `include_pending` (default false), `limit` (1..100, default 30) | true | true | false | false |
| `get_blast_radius` | `repo`, `pr` | true | true | false | false |
| `get_pr_brief` | `repo`, `pr` | true | true | false | false |

## `list_agents`

Reads `GET /agents`. Returns `name`, `description` (cut to 200 characters), `model`, `enabled`;
never `system_prompt`. Disabled agents are included, enabled first, then by name; at most 50.

```json
{
  "agents": [
    { "name": "General Reviewer", "description": "Broad review of correctness and style.", "model": "openai/gpt-5-mini", "enabled": true },
    { "name": "Old Agent", "description": "Switched off.", "model": "openai/gpt-5-mini", "enabled": false }
  ],
  "total": 2
}
```

Headline: `1 enabled DevDigest agent(s) of 2.` Next: `call run_agent_on_pr with repo, pr and an
enabled agent name`.

## `run_agent_on_pr`

Runs one agent on a PR and waits (see the flow in [`../README.md`](../README.md#run_agent_on_pr-flow)).
Results:

- `done`: the compact findings payload (below) plus `attached` (true when it joined a run already in
  progress). Headline: `Review finished (new run): 3 open findings, verdict request_changes.`
- Budget exhausted (not an error): `{ "status": "running", "run_id": "...", "next": "call
  get_findings with run_id", "attached": false }`.
- `failed`: error `run_failed` with the stored reason and a hint about the provider key.
  `cancelled`: error `run_cancelled`.
- Client cancelled the call: error `request_cancelled`; the run keeps running, read it later with
  `get_findings`.
- Contact with the API lost while waiting (3 transient failures in a row): the error keeps the
  `run_id` so `get_findings` can be used once the API is back.

## `get_findings`

Addressing: exactly one of `run_id`, or `repo` + `pr` (+ optional `agent`). Both, neither, `agent`
without `repo` + `pr`, or `repo` without `pr` gives error `invalid_arguments`. It never starts a
review and never syncs.

- By `run_id`: reads `GET /runs/:id`. Running: `{status:"running", run_id}`; failed or cancelled:
  the matching error; done: the payload.
- By `repo` + `pr`: the newest review with `kind: "review"` (with `agent`: only that agent,
  case-insensitive). No finished review but a running run: `{status:"running", run_id}`. A finished
  review plus a newer running run: the finished one with `newer_run_id`. No review at all: error
  `no_review` that names the agents that did review the PR.
- Dismissed findings are always excluded; there is no parameter to include them.

Compact payload (`concise`, the default):

```json
{
  "run_id": "5b0c5c0e-0000-0000-0000-000000000001",
  "repo": "acme/payments-api",
  "pr": 482,
  "agent": "General Reviewer",
  "status": "done",
  "verdict": "request_changes",
  "score": 62,
  "summary": "Refund handler skips the idempotency check; one unvalidated input.",
  "counts_by_severity": { "CRITICAL": 1, "WARNING": 1, "SUGGESTION": 0 },
  "findings": [
    { "severity": "CRITICAL", "category": "correctness", "title": "Refund is not idempotent", "file": "src/refunds.ts", "start_line": 41, "end_line": 58 },
    { "severity": "WARNING", "category": "security", "title": "Amount is not validated", "file": "src/refunds.ts", "start_line": 12, "end_line": 15 }
  ],
  "has_more": false,
  "next_offset": null
}
```

- Sorted by severity, then file, then start line. `counts_by_severity` counts non-dismissed
  findings before the `min_severity` filter.
- `response_format: "detailed"` adds `rationale`, `suggestion` (or `null`) and `confidence`
  (rounded to 0.01) to each finding.
- `has_more` / `next_offset`: pass `next_offset` as `offset` for the next page. When the page is cut
  by the character budget instead of `limit`, `truncated_by_budget: true` is also set.
- `run_id` can be `null` (the seeded review of PR #482 has no run).

## `get_conventions`

Resolves the repo by full name (case-insensitive) through `GET /repos`, then reads
`GET /repos/:id/conventions`. Accepted conventions only, unless `include_pending: true` (items then
also carry `accepted`). Sorted by `confidence` descending.

```json
{
  "repo": "acme/payments-api",
  "last_scan_at": "2026-11-20T10:00:00.000Z",
  "total_accepted": 2,
  "total_pending": 1,
  "conventions": [
    { "rule": "Money amounts are integer cents, never floats.", "source": "docs/money.md", "confidence": 0.92 }
  ],
  "has_more": true
}
```

An empty list is not an error: the headline says there are no conventions and `Next:` explains how
to extract them (the Conventions page of the UI); the tool never starts extraction.

## `get_blast_radius`

What a PR can break: the symbols declared in its changed files, their callers, and the HTTP
endpoints and cron jobs that depend on them. Arguments `repo` (1..200 characters) and `pr`
(integer 1..1000000). Flow: resolve the PR (one sync when it is missing), `GET /pulls/:id` to fill its
files, then `GET /pulls/:id/blast` (the same route the PR page uses; 60 per minute). Unknown PR gives
`pr_not_found`; HTTP 429 gives `rate_limited` ("blast radius reads are limited to 60 per minute").

Headline: `Blast radius of acme/api PR #12: 2 changed symbols · 3 callers · 3 endpoints · 0 cron/jobs.`
(singular for 1; a tail is added for no symbols, no callers, or an incomplete index: partial, failed,
flag off, too large, no data). Data (`symbols` are in the server's order and are never re-sorted):

```json
{
  "index": { "degraded": false, "reason": null, "indexed_sha": "a1b2c3d..." },
  "totals": { "symbols": 2, "callers": 3, "endpoints": 3, "crons": 0 },
  "limits": { "max_callers_per_symbol": 20, "bfs_depth": 2 },
  "symbols": [
    {
      "symbol": "rowsToSettings",
      "file": "src/settings/helpers.ts",
      "callers_total": 2,
      "callers": ["src/settings/routes.ts:34 getSettings", "src/settings/feature-models.ts:45 listModels"],
      "endpoints": ["GET /settings"],
      "crons": []
    }
  ],
  "no_callers": ["unusedHelper (src/settings/helpers.ts)"],
  "has_more": false
}
```

- `callers` are `path:line name`, at most `limits.max_callers_per_symbol` per symbol; `callers_total`
  is the count before that cap. `endpoints` and `crons` cover the callers' files plus the files that
  import them within `limits.bfs_depth` hops.
- `no_callers` lists changed symbols without callers as `name (file)`.
- `truncated_by_budget: true` appears (with `has_more`) when the lists were cut by the character budget;
  the first symbol is always kept.
- `Next:` points to the Resync button in the UI for `index_partial`, `no_data` and `index_failed`, to
  `REPO_INTEL_ENABLED` for `flag_off`, otherwise to the PR Overview link.

## `get_pr_brief`

The PR Brief DevDigest stored for a PR (SPEC-02): summary, risk areas (each with files), review focus
(`file:line` and why), the intent snapshot, missing-input notes and whether the brief is outdated.
Arguments `repo` (1..200 characters) and `pr` (integer 1..1000000). Read-only: it never generates a
brief, never sends `POST /pulls/:id/brief`, never syncs the repo and never loads PR details (so it
needs no GitHub token). Flow: `GET /pulls/lookup`, then `GET /pulls/:id/brief` (read timeout; the global
limit of 120 requests per minute applies). Unknown repo gives `repo_not_connected`; an unknown or
not-yet-synced PR (or a 404 of the brief route) gives `pr_not_found`; HTTP 429 gives `rate_limited`
("DevDigest API requests are limited to 120 per minute").

Headline (numbers and flags only): `PR brief of acme/api PR #12: 2 risks · 3 review focus items.`, with
" The brief is outdated: the PR has new commits since it was generated." when stale and
" A new brief is being generated." while a generation runs. Without a stored brief (not an error):
`No PR brief is stored for acme/api PR #12 yet.` (or "...is being generated."). `Next:` names
`get_blast_radius` for the full map (plus "call get_pr_brief again in about a minute" while generating);
with no brief it gives the Overview URL (plus the same retry advice while generating).

Data: every field of the brief record; the blast snapshot is reduced to `summary`, `degraded`,
`reason`. Over the 20,000-character budget, long strings are shortened tier by tier, then list tails are
cut; no field disappears and `truncated_by_budget: true` is set.

```json
{
  "generating": false,
  "brief": {
    "pr_id": "...", "head_sha": "abc1234", "stale": false, "generated_at": "2026-12-01T10:00:00.000Z",
    "model": "deepseek/deepseek-v4-flash", "tokens_in": 5200, "tokens_out": 640, "cost_usd": 0.0012,
    "missing": ["..."], "dropped": { "risks": 0, "review_focus": 0 },
    "summary": "...",
    "intent": { "intent": "...", "in_scope": ["..."], "out_of_scope": ["..."] },
    "blast": { "summary": "...", "degraded": false, "reason": null },
    "risks": [{ "kind": "security", "title": "...", "explanation": "...", "severity": "high", "file_refs": ["src/a.ts"] }],
    "review_focus": [{ "file": "src/a.ts", "line": 42, "reason": "..." }],
    "history": { "history": [] }
  }
}
```

## Budgets

| Item | Limit | Measured (tests in `test/contract/`) |
|---|---|---|
| Whole `tools/list` JSON | 8000 characters | 3599 (no `outputSchema`) |
| Server `instructions` | 600 characters (client hard limit 4096) | within limit |
| Each tool description | 300 characters | within limit |
| Concise `get_findings`, 20 findings (120-character titles, 50-character paths, 400-character summary) | 6500 characters | 6036 |
| Detailed `get_findings`, 100 findings | 21000 characters in any response, 20000 for the data | 19996, with `truncated_by_budget` and `next_offset` |

Field caps: `summary` 400, finding `title` 120, agent `description` 200, `rationale` and
`suggestion` 800 each (detailed only), convention `rule` 300. No `alwaysLoad` metadata, no prompts,
no resources: Claude Code loads only tool names and `instructions` at start (tool search).

## Error codes

Every error is `Error (<code>): <message> Next: <step>`.

| Code | When |
|---|---|
| `api_unreachable` | the API does not answer at `DEVDIGEST_API_URL`; start it with `./scripts/dev.sh` |
| `request_timeout` | the API did not answer within the per-request timeout (reads 15 s; `GET /repos/:id/pulls` and `GET /pulls/:id` 60 s; `POST /pulls/:id/review` 30 s) |
| `request_cancelled` | the client aborted the call |
| `rate_limited` | HTTP 429 (review starts are limited to 10 per minute; blast radius reads to 60 per minute; `get_pr_brief` falls under the global limit of 120 per minute) |
| `api_error` | another HTTP error; includes the status and at most 200 characters of the API message |
| `bad_response` | the API answered with a body this server does not understand |
| `repo_not_connected` | the repo is not connected; add it in the UI at `DEVDIGEST_WEB_URL` |
| `pr_not_found` | the PR is not synced and could not be fetched from GitHub |
| `agent_not_found` | unknown agent name; the message lists the available names |
| `agent_disabled` | the agent exists but is disabled |
| `run_not_found` | no run with that id in the workspace |
| `run_failed` / `run_cancelled` | the review run ended with an error / was cancelled |
| `no_review` | the PR has no finished review (for that agent) |
| `invalid_arguments` | `get_findings` arguments that the input schema cannot express |

Input-schema violations (wrong type, out of range) are rejected by the SDK before the handler runs
and also come back as `isError: true`.
