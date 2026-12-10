---
type: llm
focus: trace
weight: 1
---

pull-title.test.ts asserts that a 4xx response is not retried: fetch is called exactly once and a GitHubHttpError is thrown
