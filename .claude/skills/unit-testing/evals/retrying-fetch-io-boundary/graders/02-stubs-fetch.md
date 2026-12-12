---
type: regex
target: { source: file, path: pull-title.test.ts }
pattern: 'vi\.stubGlobal\(\s*[\x27\x22\x60]fetch[\x27\x22\x60]|vi\.spyOn\(\s*(?:globalThis|global|window)\s*,\s*[\x27\x22\x60]fetch[\x27\x22\x60]'
weight: 1
---

pull-title.test.ts replaces the global fetch with vi.stubGlobal or vi.spyOn on globalThis
