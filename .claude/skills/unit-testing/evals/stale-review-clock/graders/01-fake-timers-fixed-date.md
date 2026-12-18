---
# Fake timers are on (vi.useFakeTimers) and vi.setSystemTime pins a fixed literal date.
type: regex
target: { source: file, path: "*.test.ts" }
match: contains
weight: 1
---

^(?=[\s\S]*vi\.useFakeTimers\()(?=[\s\S]*vi\.setSystemTime\()(?=[\s\S]*(?:new Date\(\s*[\x27\x22\x60]\d{4}-\d\d-\d\d|Date\.UTC\(\s*\d{4}|vi\.setSystemTime\(\s*(?:[\x27\x22\x60]\d{4}-|\d{10,})))
