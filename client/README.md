# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)<br/>diff tab params: ?file=&line="]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · skills · context · evals)<br/>evals tab params: ?tab=evals&case="]
  EVALS["/eval<br/>eval overview: one row per agent, recent runs"] --> AGENTEVAL["/eval/agents/:id<br/>trend · run history · run results · compare"]
  EVALS -.-> AGENT
  PR -.->|"Turn into eval case (FindingCard)"| AGENT
  SKILLS["/skills<br/>opens the first skill · empty state<br/>create · import file/URL · community search"] -->|"redirect"| SKILL["/skills/:id<br/>skill list + editor (preview · config · stats · versions + diff)"]
  CONV["/repos/:repoId/conventions<br/>scan · accept · reword · reject<br/>create skill from accepted"] -->|"POST /skills (extracted)"| SKILL
  CTX["/repos/:repoId/context<br/>document list · search · preview · rescan"]
  MACFG["/repos/:repoId/multi-agent<br/>Configure run: PR + agents<br/>params: ?pr=&agents="]
  MARES["/repos/:repoId/multi-agent/:runId<br/>results: Columns · Tabs<br/>param: ?view=tabs"]
  MACFG -->|"start with 2+ agents"| MARES
  PR -.->|"Run review dropdown: 2+ agents"| MARES
  PR -.->|"Configure run"| MACFG
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /pulls/:id/blast · GET|POST /pulls/:id/brief · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss) · POST /findings/:id/eval-case"| API
  AGENTS -->|"/agents · /agents/:id · /agents/:id/skills"| API
  AGENT -->|"Evals tab: GET /agents/:id/eval-cases · GET|PUT|DELETE /eval-cases/:id · POST /eval-cases/:id/confirm<br/>POST|GET /agents/:id/eval-runs · GET /eval-runs/:id · POST /eval-runs/:id/cancel"| API
  EVALS -->|"GET /evals/dashboard"| API
  AGENTEVAL -->|"GET /agents/:id/eval-runs · /eval-runs/:id · /eval-runs/compare?old=&new= · POST /agents/:id/eval-runs<br/>POST /eval-runs/:id/cancel · PUT /eval-runs/:id/verdicts · PUT /eval-cases/:id (Fix the case)"| API
  SKILLS -->|"/skills · /skills/:id · /skills/:id/versions<br/>/skills/stats · /skills/:id/stats · /skills/community?q=<br/>POST /skills/import/(file|url) (preview, nothing stored)"| API
  CONV -->|"/repos/:id/conventions(/extract|/accepted)<br/>PUT · DELETE /conventions/:id"| API
  CTX -->|"GET /repos/:id/context · POST /repos/:id/context/reindex · /repos/:id/context/document?path="| API
  SETTINGS -->|"/settings · /providers"| API
  MACFG -->|"GET /agents · /agents/run-estimates · /repos/:id/pulls<br/>POST /pulls/:id/review {agentIds}"| API
  MARES -->|"GET /multi-agent-runs/:id (polls every 2 s while running)<br/>POST /multi-agent-runs/:id/cancel · POST /pulls/:id/review {agentIds, retryOf}<br/>POST /findings/:id/(accept|dismiss) · POST /findings/:id/eval-case"| API
```

The eval hooks are in `src/lib/hooks/eval.ts` (header lists every route). The Evals tab keeps the selected case
in `?case=<id>` (`AgentEditor/_components/EvalsTab`). The FindingCard action "Turn into eval case"
(`src/components/finding-card/_components/EvalCaseAction`) calls `POST /findings/:id/eval-case`, is disabled until the finding is
accepted or dismissed, is hidden when the review has no agent, and links to `/agents/:id?tab=evals&case=<id>`
after creation. While a run is `running` the eval pages refetch every 3 s and stop in a terminal status. Server
side: `../server/src/modules/eval/README.md`.

## Multi-agent review

SPEC-06; server side: [`../server/README.md`](../server/README.md#multi-agent-review-non-obvious). Strings are in
`messages/en/runs.json` (`configure.*`, results) and `prReview.json`; hooks in `src/lib/hooks/multi-agent.ts`.

| Surface | Route / place | Hooks and API |
|---|---|---|
| Configure run (`multi-agent/_components/ConfigureRun`) | `/repos/:repoId/multi-agent`, prefilled by `?pr=<number>` and `?agents=` | `usePulls`, `useAgents`, `useRunEstimates` (`GET /agents/run-estimates`), `useRunReview` (`POST /pulls/:id/review` with `agentIds`). With no agents it shows the no-agents empty state (`configure.noAgents`) |
| Results (`multi-agent/[runId]/_components/MultiAgentResults`) | `/repos/:repoId/multi-agent/:runId`; `?view=tabs` selects Tabs, anything else is Columns | `useMultiAgentRun` (`GET /multi-agent-runs/:id`, polls every 2 s while `running`), `useCancelMultiAgentRun` ("Cancel all"), `useRunReview` with `retryOf` ("Retry failed agents"). Columns and Tabs views, `AgentDisagreements` groups, `AlsoFlaggedBy` per finding |
| PR page Run review dropdown (`pulls/[number]/_components/RunReviewDropdown`) | PR detail header | `useRunEstimates`, `useRunReview`; always sends `agentIds`: one agent stays on the PR page, two or more navigate to the results page; a "Configure run" item opens `/repos/:repoId/multi-agent?pr=<number>` |
| Run history | PR detail, Agent runs tab (`RunHistory`) | `GET /pulls/:id/runs` rows carry `multi_agent_run_id` |

`GET /pulls/:id/multi-agent-runs` has no client hook yet. The sidebar entry "Multi-Agent Review" is highlighted for
any path containing `/multi-agent` (`app-shell/helpers.ts`).

Components shared by the PR page and the results page were promoted out of the PR route: `FindingCard`
(`src/components/finding-card/`, with `EvalCaseAction`) and `RunTraceDrawer` (`src/components/run-trace-drawer/`).
Both are in the showcase (`src/components/showcase`, `RunsShowcase.tsx`).

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
