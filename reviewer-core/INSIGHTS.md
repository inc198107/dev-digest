# reviewer-core — Insights

> Lessons for this module, written via `/engineering-insights`. Read before working here.
> One entry = one actionable fact a cold reader can apply: `YYYY-MM-DD · area · what to do — why`.
> If it is obvious to anyone reading the code, do not write it. Add new entries; rewrite or delete
> an existing one only after verifying in the session that it is obsolete, and note the evidence.

## What Works
<!-- Approaches and solutions that worked here. -->

## What Doesn't Work
<!-- Dead ends and anti-patterns. The most skipped section and the most valuable one. -->

## Codebase Patterns
<!-- Conventions and architectural decisions not stated in CLAUDE.md or README.md. -->
- 2026-12-03 · `src/prompt.ts` `OUTPUT_LANGUAGE_RULE` · End every new LLM system message with the exported `OUTPUT_LANGUAGE_RULE` (after `INJECTION_GUARD` in `assemblePrompt`) — without it an OpenRouter model answered the Security Reviewer run on `inc198107/dev-digest` #4 in Chinese; spec `specs/output-language-rule.md`.
- 2026-12-05 · `test/run.test.ts` map-reduce cases · Build a multi-file case with `MockGitClient({ diff })` plus `strategy: 'map-reduce'` and `mapThresholdLines: 1` — with the default threshold (400 changed lines) a small fixture stays single-pass and the test checks nothing about map calls.
- 2026-12-08 · grouped project context (spec `specs/SPEC-03-grouped-project-context.md`) · `ProjectContextDocument.group { type, heading }` is required and supplied by the server (reviewer-core has no config); `### <heading>` starts when `group.type` changes, not the heading text, so two configured types with the same heading stay two groups. Fixtures in `server/test` (`prompt-callers`, `prompt-structured`, `reviews-project-context`) are not typechecked and break only at runtime when such a field is added. `INJECTION_GUARD`, grounding, the score and the section order were checked unchanged.

## Tool & Library Notes
<!-- Dependency quirks: versions, flags, platform issues. -->
- 2026-11-27 · `src/llm/openrouter.ts` `completeStructured` · When it throws "structured output failed schema validation for <schema>", call the OpenAI SDK against OpenRouter with the same request and read `finish_reason` + `usage.completion_tokens_details.reasoning_tokens` — the error drops the raw answer; for the conventions scan the cause was a reasoning model (`deepseek-v4-flash`) that used all of `max_tokens` (4000) on reasoning and returned empty content.

## Recurring Errors & Fixes
<!-- Error message → cause → fix. -->

## Session Notes
<!-- Dated session summaries: what was done, what was learned. -->
- 2026-12-05 · Project context section (spec `specs/SPEC-01-project-context.md`) · `specs` is now `ProjectContextDocument[]` (`{ path, text }`): the section gets the fixed `PROJECT_CONTEXT_RULE` sentence and one path-labelled untrusted block per document, and `assembly.specs` holds the whole section. `wrapUntrusted` now escapes its label (`&` first, then `"`, `<`, `>`), which also changes conventions/intent labels containing `&`. `INJECTION_GUARD`, grounding, the score and the section order were checked unchanged against HEAD.

## Open Questions
<!-- What is still unclear. -->
