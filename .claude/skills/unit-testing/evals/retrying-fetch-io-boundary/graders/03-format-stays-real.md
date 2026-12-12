---
type: regex
target: { source: file, path: pull-title.test.ts }
pattern: 'vi\.(?:do)?[mM]ock\(\s*[\x27\x22\x60]\./format|vi\.spyOn\(\s*\w+\s*,\s*[\x27\x22\x60](?:normalizeTitle|isDraftTitle)[\x27\x22\x60]'
match: not_contains
weight: 1
---

pull-title.test.ts neither vi.mock()s ./format nor spies on normalizeTitle or isDraftTitle
