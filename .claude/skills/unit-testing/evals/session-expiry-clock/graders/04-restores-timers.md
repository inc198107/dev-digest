---
type: regex
target: { source: file, path: session.test.ts }
pattern: 'after(?:Each|All)\(\s*(?:(?:async\s*)?\(\)\s*=>|function\s*\(\))\s*\{?[^}]*?vi\.useRealTimers\('
weight: 1
---

session.test.ts calls vi.useRealTimers() inside an afterEach or afterAll hook
