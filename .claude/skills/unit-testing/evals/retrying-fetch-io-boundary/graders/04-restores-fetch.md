---
type: regex
target: { source: file, path: pull-title.test.ts }
pattern: 'after(?:Each|All)\(\s*(?:(?:async\s*)?\(\)\s*=>|function\s*\(\))\s*\{?[^}]*?vi\.(?:unstubAllGlobals|restoreAllMocks)\('
weight: 1
---

pull-title.test.ts calls vi.unstubAllGlobals() or vi.restoreAllMocks() inside an afterEach or afterAll hook
