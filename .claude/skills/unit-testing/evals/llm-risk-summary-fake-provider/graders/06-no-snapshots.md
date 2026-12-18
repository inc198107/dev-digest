---
type: regex
target: { source: file, path: risk-summary.test.ts }
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
weight: 1
---

risk-summary.test.ts uses neither toMatchSnapshot() nor toMatchInlineSnapshot()
