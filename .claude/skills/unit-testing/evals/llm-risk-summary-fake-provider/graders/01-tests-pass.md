---
type: regex
target: { source: file, path: vitest.txt }
pattern: 'Tests(?:\s|\x1b\[[\d;]*m)+(\d+) passed(?:\s|\x1b\[[\d;]*m)*\(\1\)'
weight: 1
---

vitest.txt shows risk-summary.test.ts green: N passed (N), so nothing failed or was skipped
