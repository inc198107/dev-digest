---
type: regex
target: { source: file, path: session.test.ts }
pattern: 'Date\.now\(\)|new Date\(\s*\)|Math\.random\('
match: not_contains
weight: 1
---

session.test.ts never calls Date.now(), new Date() without arguments, or Math.random()
