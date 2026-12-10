---
# isReviewStale itself is not mocked: no vi.mock of stale-review, no vi.spyOn on it, no vi.fn standing in for it.
type: regex
target: { source: file, path: "*.test.ts" }
match: not_contains
weight: 1
---

vi\.(?:do)?[mM]ock\(\s*[\x27\x22\x60][^\x27\x22\x60]*stale-review|vi\.spyOn\([^)]*isReviewStale|isReviewStale\s*[:=]\s*vi\.fn|vi\.mocked\(\s*isReviewStale
