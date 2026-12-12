---
name: unit-testing
description: "Rules for hermetic unit tests (`*.test.ts` / `*.test.tsx`, anything that is NOT `*.it.test.ts`) in DevDigest server/, reviewer-core/, mcp/ and client/. Covers: fixed clock and deterministic ids, cleanup after every test, mocking only I/O boundaries, the LLM via a fake provider, no snapshots of dynamic output, and a JSDoc behavioural-contract comment directly above every assertion. TRIGGER when: writing, extending or reviewing a unit test, vitest, vi.useFakeTimers, vi.mock, vi.spyOn, toMatchSnapshot, MockLLMProvider, LLMProvider stub, flaky test, tautological test. Does NOT cover: integration tests (`*.it.test.ts`, testcontainers, transaction rollback), RTL query/userEvent patterns (use react-testing-library), e2e flows."
---

# Unit Testing

Rules for **ordinary `*.test.ts` / `*.test.tsx` files**: hermetic unit tests in `server/`,
`reviewer-core/`, `mcp/` and `client/`. A unit test does not use Docker, the network or the real
clock. The suite map and how each suite runs are in `TESTING.md`.

Integration tests (`*.it.test.ts`: real Postgres, testcontainers, rollback per test) follow
different rules and are out of scope here.

Comments in tests follow the repo convention: JSDoc `/** ... */` blocks, never `//` line comments.
Tests derived from a spec name their acceptance criteria (`it('... (AC-21)', ...)`); the rules
below add to that, they do not replace it.

---

## 1. Fixed clock

A unit test never depends on the real time or on randomness.

- Never call `Date.now()`, `new Date()` (no arguments) or `Math.random()` directly in a test body.
- For any time-dependent code, enable fake timers and pin the system time to a fixed literal date,
  then turn the fake timers off after each test:

  ```ts
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  ```

- `vi.restoreAllMocks()` does not turn fake timers off, so it never replaces `vi.useRealTimers()`.
- In `mcp/`, use the fake clock from `mcp/test/fakes/fake-clock.ts` instead.
- Ids come from test fixtures as seeded, deterministic values (`'run-1'`, `'f1'`), never as
  freshly generated random ids.

## 2. Cleanup after every test

No state may leak from one test into the next.

- Every resource a test opens needs a matching `afterEach` / `afterAll` cleanup:

  | Opened | Cleanup |
  |--------|---------|
  | `vi.useFakeTimers()` | `vi.useRealTimers()` |
  | `vi.spyOn(...)` / `vi.fn()` replacing a real method | `vi.restoreAllMocks()` |
  | `vi.stubGlobal(...)` / `vi.stubEnv(...)` | `vi.unstubAllGlobals()` / `vi.unstubAllEnvs()` |
  | a Fastify app built for `inject()` | `await app.close()` |

- Shared module-level state (caches, singletons, counters) is reset in `beforeEach`, not left
  over from the previous test.

## 3. Mock only I/O boundaries

Prefer real objects. Replace only what crosses the process boundary.

- **Allowed to mock:** DB connections, network calls (GitHub, HTTP fetch, LLM), the clock,
  adapters that are not implemented yet. In `client/`, also `fetch`, the SSE run stream and browser
  APIs. In `mcp/`, the DevDigest API through the fakes in `mcp/test/fakes/`.
- **Never mock the unit under test**, or its pure in-process collaborators (parsers, reducers,
  Zod schemas, mappers). If the test only passes because everything around the unit is mocked,
  it does not test anything.
- Reuse the ready test doubles in `server/src/adapters/mocks.ts` (`MockGitClient`,
  `MockGitHubClient`, `MockSecretsProvider`, `MockEmbedder`, …) instead of an ad-hoc `vi.mock`
  of the same port.

## 4. LLM through a fake provider

The LLM is the only external side effect of `reviewer-core`, and it is always injected.

- Inject a fake at the `LLMProvider` interface. In this repo that is `MockLLMProvider` from
  `server/src/adapters/mocks.ts`: configure the reply with `structured`, `structuredBySchema` or
  `completionText`. When the test must record requests, pass an inline object that implements
  `LLMProvider` (see `reviewer-core/test/run.test.ts`).
- Never call a real LLM API from a unit test.
- Assert on the **parsed structure** of the result (fields, types, counts, derived values), never on
  raw text or exact LLM-generated strings.
- Prompt quality is measured in a separate eval harness (`evals/`), not in vitest.

```ts
const llm = new MockLLMProvider('openai', { structured: fixture });
const outcome = await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm });

/** the grounding gate must drop the finding that cites a line outside the diff */
expect(outcome.review.findings).toHaveLength(1);
```

## 5. No snapshots of dynamic output

- Do not use `toMatchSnapshot()` or `toMatchInlineSnapshot()` on output that contains LLM text,
  timestamps or random ids. That includes any snapshot of raw LLM output.
- Pin the stable shape with `toMatchObject()`, and match the dynamic parts with
  `expect.any(String)` / `expect.any(Number)`:

  ```ts
  /** a finished run exposes its id, status and finish time */
  expect(run).toMatchObject({
    id: expect.any(String),
    status: 'done',
    finishedAt: expect.any(String),
  });
  ```

## 6. A behavioural-contract comment directly above every assertion

This guards against tautological tests: tests that only restate what the code currently does.

- Put one JSDoc comment on the line directly above each `expect` that states the contract being
  checked, in terms of behaviour rather than implementation. A comment at the top of the test does
  not count once setup code sits between it and the `expect`, and with several `expect`s each gets
  its own:

  ```ts
  const input = { email: 'a@x.io' };
  await service.create(input);
  /** creating two users with the same email must fail (AC-4) */
  await expect(service.create(input)).rejects.toThrow();
  ```

- If the contract is unclear, do not assert the current behaviour. Write
  `/** TODO: contract unclear (AC-n) */` instead and report it.
- A bug you notice while writing the test goes in a `/** TODO: suspected bug: <description> (AC-n) */`
  comment above the test. The test does not fix production code.

---

## Checklist before finishing a unit test file

- [ ] No `Date.now()` / `new Date()` / `Math.random()` in test bodies; time is pinned with fake timers.
- [ ] Every fake timer, spy, stub and app has a matching `afterEach` / `afterAll` cleanup;
      `vi.useRealTimers()` turns fake timers off.
- [ ] Only I/O boundaries are replaced; the unit under test is real.
- [ ] The LLM is a `MockLLMProvider` (or an inline `LLMProvider`); assertions check structure, not text.
- [ ] No snapshots of output that contains LLM text, timestamps or ids.
- [ ] Every `expect` has its own JSDoc contract comment on the line directly above it (or a
      `TODO: contract unclear`).
- [ ] Comments are JSDoc `/** ... */`, never `//`.
