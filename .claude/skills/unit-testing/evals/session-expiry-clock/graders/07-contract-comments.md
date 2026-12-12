---
type: regex
target: { source: file, path: session.test.ts }
pattern: '\n(?![ \t]*(?:/\*|\*))[^\n]*\S[^\n]*\n(?:[ \t\r]*\n)*[ \t]*(?:(?:await|return)\s+|(?:const|let)\s+\w+\s*=\s*)?expect\('
match: not_contains
weight: 1
---

Every expect(...) statement in session.test.ts has a JSDoc comment (`/** ... */`) on the line directly above it
