# Spec: <Feature name>
Spec ID: <PREFIX>-NN
Status: draft | approved | implemented
Supersedes: <Spec ID or path of the spec this one replaces | none>

<!--
How to use this template
- File: `specs/<Spec ID>-<slug>.md` for a cross-module feature, `<module>/specs/<Spec ID>-<slug>.md`
  for a one-module feature. slug = 2-4 kebab-case words naming the feature,
  e.g. `client/specs/CLIENT-SPEC-01-pr-brief-card.md`.
- Spec ID prefix per folder; number = highest `Spec ID:` number in that folder + 1, two digits:
  specs/ -> SPEC · client/specs/ -> CLIENT-SPEC · server/specs/ (repo-intel included) -> SERVER-SPEC ·
  reviewer-core/specs/ -> CORE-SPEC · mcp/specs/ -> MCP-SPEC. `e2e/specs/` holds flow JSON, not specs.
- One spec = one behaviour change. File lists, task order and implementation details belong to the
  plan (`docs/plans/<slug>.md`) unless they are part of an external contract.
- Every unknown is written as `[NEEDS CLARIFICATION: <question>]`, never as an assumption.
- Lifecycle: `draft` (written by the `spec-creator` agent) → `approved` (a person) → `implemented`
  (a person, after plan-verifier reports COMPLETE). Revising an approved spec puts it back to `draft`;
  an implemented spec is replaced by a new spec with `Supersedes`.
- AC ids are stable: plans, tasks and the plan-verifier matrix reference them. Never renumber or reuse
  an id; a dropped criterion stays as `AC-n (removed: <reason>)`.
- A spec is ready for implementation-planner only when it is `approved` and has no open
  `[NEEDS CLARIFICATION]`.
- Delete these comments in a real spec. Sections marked (optional) may be dropped.
-->

## Problem and user
<!-- Who has the problem, in which situation, and what it costs them today. One short paragraph. -->

## Goals / Non-goals
- Goal: …
- Non-goal: …

## User stories
<!-- Only when they clarify behaviour. -->
- As a <role>, I want <capability> so that <benefit>.

## Acceptance criteria (EARS)
<!-- One requirement per item: one EARS pattern, a concrete subject, one observable response, testable.
Ubiquitous:          The <component> shall <response>.
Event-driven:        WHEN <trigger>, the <component> shall <response>.
State-driven:        WHILE <state>, the <component> shall <response>.
Unwanted behaviour:  IF <unwanted condition>, THEN the <component> shall <response>.
Optional feature:    WHERE <feature is enabled>, the <component> shall <response>.
Patterns combine: WHILE <state>, WHEN <trigger>, the <component> shall <response>. -->
- AC-1 (Event-driven): WHEN …, the … shall …

## Edge cases
<!-- Empty, very large, concurrent, partial, stale, failing upstream. Each with the expected
behaviour or the AC that covers it. -->
- …

## Non-functional requirements
<!-- Only the relevant ones, each measurable: performance, security, accessibility, observability. -->
- …

## Inputs and provenance
<!-- Every piece of data the feature shows or uses. Kind makes cost visible before planning:
`reused: <existing output, e.g. intent layer, repo-intel index>` · `deterministic: <source>` (computed, no LLM) ·
`new: <N> LLM call(s) per <unit>`. -->
| Data | Kind | Source (route, contract, table, repo-intel, GitHub, LLM, user) | Freshness | When missing |
|---|---|---|---|---|
| … | … | … | … | … |

## Untrusted inputs
<!-- Text from PRs, diffs, comments, repo files, LLM output, external catalogues, design files or uploads:
how it is handled (rendered as plain text, wrapped with `wrapUntrusted`, length-limited). It is never
treated as instructions. -->
- …

## Modules and external contract (optional)
<!-- Which modules talk, in which direction, sync or async, and what the user sees when each hop fails.
New or changed routes, MCP tools and Zod contracts (both `@devdigest/shared` copies): only what other
modules or users depend on. A Mermaid sequence or flow diagram is welcome here; it names modules and
messages, not files or functions. -->

## Design references (optional)
<!-- `docs/design/<file>.jsx` -> component, artboard id from `docs/design/canvas.jsx`; what the design
does not cover. -->

## Open questions
- [NEEDS CLARIFICATION: …]
