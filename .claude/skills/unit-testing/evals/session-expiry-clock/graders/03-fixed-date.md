---
type: regex
target: { source: file, path: session.test.ts }
pattern: 'new Date\(\s*[\x27\x22\x60]\d{4}-\d\d-\d\d|Date\.UTC\(\s*\d{4}|vi\.setSystemTime\(\s*(?:[\x27\x22\x60]\d{4}-|\d{10,})'
weight: 1
---

session.test.ts pins the clock to a fixed literal date (an ISO date string, Date.UTC or an epoch number)
