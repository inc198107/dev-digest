---
# Every expect(...) has a JSDoc comment (`/** ... */`) with the expected behaviour on the line directly above it.
type: regex
target: { source: file, path: "*.test.ts" }
match: not_contains
weight: 1
---

\n(?![ \t]*(?:/\*|\*))[^\n]*\S[^\n]*\n(?:[ \t\r]*\n)*[ \t]*(?:(?:await|return)\s+|(?:const|let)\s+\w+\s*=\s*)?expect\(
