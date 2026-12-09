---
type: regex
target: { source: file, path: risk-summary.test.ts }
pattern: '^(?=[\s\S]*generatedAt)(?=[\s\S]*(?:vi\.setSystemTime\(|generatedAt[^\n]*expect\.any\(String\)))'
weight: 1
---

risk-summary.test.ts checks generatedAt with a pinned clock (vi.setSystemTime) or with expect.any(String)
