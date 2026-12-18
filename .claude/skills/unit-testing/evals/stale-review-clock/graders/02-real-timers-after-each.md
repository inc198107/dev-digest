---
# An afterEach hook calls vi.useRealTimers().
type: regex
target: { source: file, path: "*.test.ts" }
match: contains
weight: 1
---

afterEach\(\s*(?:(?:async\s*)?\(\)\s*=>|function\s*\(\))\s*\{?[^}]*?vi\.useRealTimers\(
