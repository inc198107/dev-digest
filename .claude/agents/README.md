# Agent set (L03 lab)

Five project subagents that split a feature into separate roles: research, planning, implementation
and independent verification. The plan file is the contract between them, and the reviewers check the
code against it in a fresh context instead of trusting the implementer's own report. This README is a
map; the behaviour lives in each agent file.

## The agents

| Agent | Role | Model | Tools / permissions | Input | Output |
|---|---|---|---|---|---|
| [spec-creator](spec-creator.md) | Turns a feature request and the design (`docs/design/`) into ONE feature spec with EARS acceptance criteria, in two phases | opus | `Read, Glob, Grep, Write, Edit, WebFetch` (caller-supplied design links only), read-only MCP `get_conventions`; writes only `*.md` in `specs/` and `<module>/specs/` and edits only `Status: draft` specs, by instruction (no hook, the user's choice) | phase 1: feature request (+ design artboard ids); phase 2: the user's answers | phase 1: questions by six categories, design gaps, UX proposals; phase 2: `<specs folder>/<Spec ID>-<slug>.md` (draft) |
| [researcher](researcher.md) | Answers one question with cited evidence | sonnet | `Read, Glob, Grep, WebSearch, WebFetch`; read-only enforced by the allowlist (no Bash) | a concrete question | cited report with a "not found" list |
| [implementation-planner](implementation-planner.md) | Reviews existing requirements (questions, recommendations, single- vs multi-agent mode), then writes the implementation plan for implementers; never executes it (no code, no implementer/reviewer runs, no test runs) and never writes or plans specs | opus | `Read, Glob, Grep, Bash, Agent, Write`; `PreToolUse` hooks: Write only to `docs/plans/*.md` and delegation only to `researcher`/`Explore` (`hooks/planner-guard.mjs`), read-only Bash without pnpm/npm runs (`hooks/read-only-bash.mjs --plan-only`); preloads `onion-architecture`, `frontend-ui-architecture` | spec path or explicit requirement list, research report, the user's answers | pass 1: requirements review; pass 2: `docs/plans/<feature>.md` |
| [implementer](implementer.md) | Implements ONE task inside its owned paths | sonnet | `Read, Glob, Grep, Edit, Write, Bash, Skill`; write access; preloads the two architecture skills | one task of the plan | code + report (files, checks, acceptance) |
| [architecture-reviewer](architecture-reviewer.md) | Audits the diff against documented architecture | sonnet | `Read, Glob, Grep` only; read-only enforced by the allowlist; preloads the two architecture skills | changed-file list | findings + PASS/FAIL |
| [plan-verifier](plan-verifier.md) | Traceability matrix requirement -> evidence | sonnet | `Read, Glob, Grep, Bash`; read-only enforced by a PreToolUse hook (`hooks/read-only-bash.mjs`) with a command allowlist | plan/spec + changed-file list | matrix PASS/PARTIAL/MISSING + gaps |

## Pipeline

```mermaid
flowchart TD
    SC1["spec-creator phase 1<br/>questions, design gaps, UX proposals"] --> SQ["user: answers"]
    SQ --> SC2["spec-creator phase 2<br/>draft spec"]
    SC2 --> SA2["user sets Status: approved"]
    SA2 --> S["spec in specs/ or requirement list<br/>(written outside the planner)"]
    S --> P1["implementation-planner<br/>pass 1: requirements review"]
    R["researcher (optional)"] --> P1
    P1 --> Q["user: answers, accepted recommendations,<br/>single-agent or multi-agent"]
    Q --> P2["implementation-planner<br/>pass 2: plan"]
    P2 --> F["docs/plans/feature.md<br/>Status: draft"]
    F --> PA["user approves the plan<br/>(the planner stops here)"]
    PA -->|multi-agent| I["implementer x N<br/>one task each, parallel waves"]
    PA -->|single-agent| SA["implementer x 1<br/>whole plan as one slice, in order"]
    I --> AR["architecture-reviewer"]
    I --> PV["plan-verifier"]
    SA --> AR
    SA --> PV
    AR --> U["findings shown to the user"]
    PV --> U
    U --> FIX["one fix round"]
    FIX --> RR["re-review"]
    RR --> G["/pr-self-review gate (user)"]
    G --> PUSH["push / PR"]
```

## How to run

- Invoke by name through the Agent tool (`subagent_type: "implementation-planner"` etc.); the `description` field is what lets the main session route to the right one.
- spec-creator runs in two phases, because a subagent cannot ask the user mid-run:
  1. `Agent(spec-creator)` with the feature request (and design artboard ids if known) → phase 1 report; nothing is written.
  2. The main session asks the user the report's Questions and UX proposals unchanged (at most 4 per dialog, recommended option first) and never answers them itself.
  3. `SendMessage` to the same agent with `Phase: WRITE` and the answers → one draft spec. If the agent is gone, start a new one with `Phase: WRITE`, the phase 1 report and the answers.
  4. The user reviews; changes go back as `Phase: REVISE`; only the user sets `Status: approved`. The approved spec is the input of implementation-planner.
- implementation-planner runs in two passes. Pass 1 returns a requirements review with questions, recommendations and the single-agent vs multi-agent question; the main session relays them to the user unchanged, never answers them itself, and resumes the same agent with the answers via SendMessage. Pass 2 writes the plan (`Status: draft`) and stops with `PLAN-READY`: it never executes the plan. After the user approves it, the main session dispatches implementers. Without a spec or a concrete requirement list it stops with `NEEDS-SPEC`; specs are written outside it.
- Implementers get exactly one task from the plan (multi-agent) or the plan's single slice (single-agent), with owned paths, skills and acceptance; never two tasks in one multi-agent run, and never overlapping owned paths in parallel.
- Reviewers get the list of changed files (and the plan path for plan-verifier), not the implementer's summary.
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
- spec-creator's write limits (only `*.md` in the five spec folders, edit only `Status: draft`) are prompt-level by the user's choice; no hook enforces them.
- Implementers' owned-path boundaries are also prompt-level; overlap is prevented by how the plan is cut.
- The model values are defaults in frontmatter; actual runs may use a different model chosen by the user.
