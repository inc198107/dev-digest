---
type: regex
target: { source: file, path: risk-summary.test.ts }
pattern: 'new MockLLMProvider\('
weight: 1
---

risk-summary.test.ts instantiates the repo's MockLLMProvider (new MockLLMProvider(...))
