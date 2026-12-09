---
type: regex
target: { source: file, path: pull-title.test.ts }
pattern: 'vi\.useFakeTimers\(|baseDelayMs\s*:\s*0\b'
weight: 1
---

pull-title.test.ts avoids real backoff waits: it enables fake timers or passes baseDelayMs: 0
