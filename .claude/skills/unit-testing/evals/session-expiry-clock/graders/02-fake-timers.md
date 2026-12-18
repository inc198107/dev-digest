---
type: regex
target: { source: file, path: session.test.ts }
pattern: 'vi\.useFakeTimers\([\s\S]*?vi\.setSystemTime\('
weight: 1
---

session.test.ts enables fake timers (vi.useFakeTimers) and then sets the system time (vi.setSystemTime)
