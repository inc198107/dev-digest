---
type: regex
target: { source: file, path: session.test.ts }
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
weight: 1
---

session.test.ts uses neither toMatchSnapshot() nor toMatchInlineSnapshot()
