# Agent set (L03 and L05 labs)

Eight project subagents that split a feature into separate roles: specification ("what and why",
spec-creator), research, planning ("how and in what order", implementation-planner), implementation,
tests written from the spec (test-writer), documentation close-out (doc-writer) and independent
verification. The approved spec with stable AC ids says what to build, every plan task names the ACs
it satisfies, test-writer turns ACs into tests that cite their AC ids, and plan-verifier closes the
loop with an AC → task → test → commit matrix; doc-writer then brings the docs in line with the code. The plan file is the contract between the agents that build it, and the reviewers check the
code against it in a fresh context instead of trusting the implementer's own report. This README is a
map; the behaviour lives in each agent file.

## The agents

| Agent | Role | Model | Tools / permissions | Input | Output |
|---|---|---|---|---|---|
| [spec-creator](spec-creator.md) | Turns a feature request and the design (`docs/design/`) into ONE feature spec with stable EARS acceptance criteria (ANALYZE → WRITE, REVISE for feedback or the planner's spec issues) | opus | `Read, Glob, Grep, Write, Edit, WebFetch` (caller-supplied design links only), read-only MCP `list_agents`, `get_conventions`, `get_blast_radius`, `get_findings`; writes only the one spec file of the run in `specs/` or `<module>/specs/` and follows the spec lifecycle, by instruction (no hook, the user's choice) | ANALYZE: feature request (+ design artboard ids); WRITE: the user's answers; REVISE: feedback or Spec issues | ANALYZE: questions (blocking / non-blocking) by six categories, design gaps, UX proposals; WRITE: `<specs folder>/<Spec ID>-<slug>.md` (draft); statuses `AWAITING-ANSWERS`, `SPEC-WRITTEN`, `REVISED`, `DUPLICATE`, `NEEDS-SPLIT` |
| [researcher](researcher.md) | Answers one question with cited evidence | sonnet | `Read, Glob, Grep, WebSearch, WebFetch`; read-only enforced by the allowlist (no Bash) | a concrete question | cited report with a "not found" list |
| [implementation-planner](implementation-planner.md) | Checks that an approved spec is plan-ready (no requirement clarification: spec issues go back to spec-creator), asks only "how" (recommendations, single- vs multi-agent mode), then writes the implementation plan where every task names the AC ids it satisfies; never executes it (no code, no implementer/reviewer runs, no test runs) and never writes or plans specs | opus | `Read, Glob, Grep, Bash, Agent, Write`; `PreToolUse` hooks: Write only to `docs/plans/*.md` and delegation only to `researcher`/`Explore` (`hooks/planner-guard.mjs`), read-only Bash without pnpm/npm runs (`hooks/read-only-bash.mjs --plan-only`); preloads `onion-architecture`, `frontend-ui-architecture` | approved spec path or explicit acceptance-criteria list, research report, the user's answers | pass 1: readiness report (`AWAITING-ANSWERS`, `NEEDS-SPEC-REVISION`, `NEEDS-SPEC`); pass 2: `docs/plans/<feature>.md` (`PLAN-READY`) |
| [implementer](implementer.md) | Implements ONE task inside its owned paths | sonnet | `Read, Glob, Grep, Edit, Write, Bash, Skill`; write access; preloads the two architecture skills | one task of the plan | code + report (files, checks, acceptance) |
| [test-writer](test-writer.md) | Writes tests from the spec's ACs (or the ACs plan-verifier reports without a test); every derived test names its AC ids; never changes production behaviour | sonnet | `Read, Glob, Grep, Edit, Write, Bash, Skill`; writes only test files and test support under `*/test/` (prompt-level); loads stack skills on demand (`react-testing-library`, `fastify-best-practices`, `drizzle-orm-patterns`, `zod`, `typescript-expert`) | spec path + AC ids (+ plan task or changed files), or a module to cover | tests + report with an AC → test table, checks run, suspected bugs |
| [doc-writer](doc-writer.md) | Feature close-out: finds the docs a change made stale (module READMEs, `docs/`, `TESTING.md`, root README) and updates them from source; also documents shipped functionality with Mermaid diagrams | sonnet | `Read, Glob, Grep, Write, Edit, Bash, Skill`; writes only `*.md`, never specs, plans, `INSIGHTS.md`, `CLAUDE.md` or `docs/design/` (prompt-level); preloads `mermaid-diagram` | spec + plan + changed files, or a topic | updated docs + report: written, checked unchanged, grounding gaps, proposals |
| [architecture-reviewer](architecture-reviewer.md) | Audits the diff against documented architecture | sonnet | `Read, Glob, Grep` only; read-only enforced by the allowlist; preloads the two architecture skills | changed-file list | findings + PASS/FAIL |
| [plan-verifier](plan-verifier.md) | Traceability matrix requirement -> evidence, plus AC -> task -> test -> commit with the rows open before merge (final step of the pipeline) | sonnet | `Read, Glob, Grep, Bash`; read-only enforced by a PreToolUse hook (`hooks/read-only-bash.mjs`) with a command allowlist | plan/spec + changed-file list | matrix PASS/PARTIAL/MISSING + gaps |

## Pipeline

```mermaid
flowchart TD
    SC1["spec-creator phase 1<br/>questions, design gaps, UX proposals"] --> SQ["user: answers"]
    SQ --> SC2["spec-creator phase 2<br/>draft spec"]
    SC2 --> SA2["user sets Status: approved"]
    SA2 --> S["approved spec with AC ids<br/>(written outside the planner)"]
    S --> P1["implementation-planner<br/>pass 1: plan-readiness + how"]
    R["researcher (optional)"] --> P1
    P1 -->|NEEDS-SPEC-REVISION| SC3["spec-creator REVISE<br/>spec issues → user"]
    SC3 --> SA2
    P1 -->|AWAITING-ANSWERS| Q["user: accepted recommendations,<br/>single-agent or multi-agent"]
    Q --> P2["implementation-planner<br/>pass 2: plan, every task Satisfies AC-…"]
    P2 --> F["docs/plans/feature.md<br/>Status: draft"]
    F --> PA["user approves the plan<br/>(the planner stops here)"]
    PA --> RUN["/run-plan (manual, main session)"]
    RUN -->|multi-agent| I["implementer x N<br/>one task each, parallel waves"]
    RUN -->|single-agent| SA["implementer x 1<br/>whole plan as one slice, in order"]
    I --> TW["test-writer<br/>tests from the spec's ACs"]
    SA --> TW
    TW --> AR["architecture-reviewer"]
    TW --> PV["plan-verifier"]
    AR --> U["findings shown to the user"]
    PV --> U
    U --> FIX["one fix round<br/>(ACs without a test → test-writer)"]
    FIX --> RR["re-review"]
    RR --> DW["doc-writer<br/>docs close-out"]
    DW --> WR["/workflow-retro (manual, optional)<br/>row in docs/retros/ledger.md"]
    WR --> G["/pr-self-review gate (user)"]
    G --> PUSH["push / PR"]
```

## How to run

- Invoke by name through the Agent tool (`subagent_type: "implementation-planner"` etc.); the `description` field is what lets the main session route to the right one.
- spec-creator runs in two phases, because a subagent cannot ask the user mid-run:
  1. `Agent(spec-creator)` with the feature request (and design artboard ids if known) → phase 1 report; nothing is written.
  2. The main session asks the user the report's Questions and UX proposals unchanged (at most 4 per dialog, recommended option first) and never answers them itself.
  3. `SendMessage` to the same agent with `Phase: WRITE` and the answers → one draft spec. If the agent is gone, start a new one with `Phase: WRITE`, the phase 1 report and the answers.
  4. The user reviews; changes go back as `Phase: REVISE`; only the user sets `Status: approved`. The approved spec is the input of implementation-planner.
  Every spec-creator reply ends with a status: `AWAITING-ANSWERS` (relay the questions; blocking ones must be answered before WRITE), `SPEC-WRITTEN`, `REVISED`, `DUPLICATE` (an existing spec covers it) or `NEEDS-SPLIT`.
- implementation-planner runs in two passes and does not clarify requirements. Pass 1 checks that the spec is plan-ready (approved, no open `[NEEDS CLARIFICATION]`, stable AC ids, feasible). If not, it stops with `NEEDS-SPEC-REVISION` and a list of Spec issues: the main session sends them to spec-creator (`Phase: REVISE`), whose questions go to the user. If it is ready, pass 1 returns only "how" recommendations and the single-agent vs multi-agent question; the main session relays them to the user unchanged, never answers them itself, and resumes the same agent with the answers via SendMessage. Pass 2 writes the plan (`Status: draft`) and stops with `PLAN-READY`: it never executes the plan. After the user approves it, the main session dispatches implementers. Without a spec or a concrete requirement list it stops with `NEEDS-SPEC`; specs are written outside it.
- Implementers get exactly one task from the plan (multi-agent) or the plan's single slice (single-agent), with owned paths, skills and acceptance; never two tasks in one multi-agent run, and never overlapping owned paths in parallel.
- test-writer gets the spec path and the AC ids to cover (a task's `Satisfies:` list, or the plan-verifier rows with "no test"), plus the changed files; it writes tests whose names cite the AC ids and reports an AC → test table. A test that fails because the code breaks its AC stays failing and is reported, never weakened. Run it either after the implementers of a task are green and before the review gate, so plan-verifier sees the tests, or after `/run-plan` on the plan-verifier rows marked "no test" and then re-run plan-verifier on those ACs. Implementers may still write their own tests.
- doc-writer runs once at the end of a feature, after the re-review: it gets the spec, the plan and the changed-file list and updates the docs the change made stale. Its grounding gaps and proposals (CLAUDE.md rules, insight candidates) go to the user; `INSIGHTS.md` stays with `/engineering-insights`.
- Reviewers get the list of changed files (and the spec and plan paths for plan-verifier), not the implementer's summary.
- `/run-plan plan:<path> [approve]` (skill, manual only) executes an approved plan: implementer waves or the single slice, then architecture-reviewer ‖ plan-verifier, the findings shown to the user, one fix round and one re-review. It never pushes.
- `/workflow-retro` (skill, manual only) reviews a finished run: tokens, cache hit, tool calls, parallelism including nested agents, concrete recommendations, one row in `docs/retros/ledger.md`.
- Run at most 5 subagents at once; launch larger fan-outs in waves.
- Definitions are loaded at session start: a new or edited agent may not be visible until a new session (observed on 2026-11-29).

## Practices these definitions are based on

Sources: S1 "Subagents" https://code.claude.com/docs/en/sub-agents; S2 "Best practices for Claude Code" https://code.claude.com/docs/en/best-practices; S3 "Extend Claude with skills" https://code.claude.com/docs/en/skills; S4 wshobson/agents `docs/agents.md` (commit c4b82b0) https://raw.githubusercontent.com/wshobson/agents/c4b82b0ad771190355eb8e204b1329732a18449a/docs/agents.md

| Practice | Source | Applied in |
|---|---|---|
| Omitted `tools` inherits everything (and a typo in the field is silently ignored), so always set an explicit allowlist | S1 | `tools:` frontmatter of every agent |
| Read-only reviewer = `Read, Grep, Glob` only; the limit is enforced by Claude Code, not requested in a prompt | S1, S2 | `architecture-reviewer` `tools:` |
| Description is the router; start with "Use proactively when..." and keep it brief | S1 | `description:` of implementation-planner and implementer (and the others) |
| `skills:` injects full skill content at startup and is guaranteed; the Skill tool is the model's choice. Only compact architecture skills are preloaded to bound startup tokens; stack skills are loaded on demand | S1, S3 | `skills:` of implementation-planner, implementer, architecture-reviewer; "MANDATORY skill gate" in implementer |
| Plan file is the written definition of done: built from in a fresh context and reused by the reviewer | S2 | implementation-planner output `docs/plans/<feature>.md`; plan-verifier input |
| Verification is runnable and pass/fail, and reports carry evidence (command + output) | S2 | implementer "Done-condition" and report sections `Checks run` / `Acceptance`; plan-verifier matrix |
| Fresh-context review against the spec; "skip style", because a reviewer asked to find problems always finds something | S2 | architecture-reviewer and plan-verifier rules; implementer "no broad self-review" |
| Model per role: official guidance is only Opus default, Sonnet cheaper for routine work, Haiku for simple tasks. Opus for planning and Sonnet for implementing is community convention. In this repo all runs used sonnet by the user's choice | S2, S4 | `model:` frontmatter (implementation-planner declares opus) |
| Every subagent spends its own tokens and re-gathers context; parallelise only independent work | S1, S2 | implementer "disjoint owned paths"; "How to run" above |
| `isolation: worktree` branches from the default branch, not the current HEAD, so it is not used; parallel safety comes from disjoint owned paths in one tree | S1 | absent `isolation:`; implementer "Hard rules" |
| Focused subagents with limited tools, checked into version control | S1 | one role per file in `.claude/agents/` |

## Known limits

- Claude Code has no path-scoped Write, so implementation-planner's "write only `docs/plans/*.md`" (and with it "never touch specs") is enforced by its `PreToolUse` hook `hooks/planner-guard.mjs`, which also limits delegation to `researcher`/`Explore` (so it cannot start implementers or reviewers); its Bash goes through `hooks/read-only-bash.mjs --plan-only`, which also blocks pnpm/npm test and typecheck runs. Hooks in agent frontmatter apply only when it runs as a subagent.
- researcher and architecture-reviewer are read-only by tool allowlist; plan-verifier is read-only through its `PreToolUse` hook (`hooks/read-only-bash.mjs`, command allowlist). The hooks are conservative string and path checks, not a sandbox.
- A subagent cannot ask the user anything itself: implementation-planner's and spec-creator's questions reach the user only if the main session relays them.
- spec-creator's write limits (only the run's one `*.md` file in the five spec folders; the lifecycle: `draft` edited freely, `approved` only on the user's explicit request and back to `draft`, `implemented` never) are prompt-level by the user's choice; no hook enforces them.
- Implementers' owned-path boundaries are also prompt-level; overlap is prevented by how the plan is cut.
- test-writer's "test files only" and doc-writer's "Markdown only, never specs, plans, INSIGHTS or CLAUDE.md" limits are prompt-level; no hook enforces them. Both are adapted from the reference agents in `upstream/lesson-5-lab/sdd-finish:.claude/agents/`.
- `/run-plan` does not dispatch test-writer or doc-writer yet; the main session runs them as described in "How to run".
- The model values are defaults in frontmatter; actual runs may use a different model chosen by the user.
