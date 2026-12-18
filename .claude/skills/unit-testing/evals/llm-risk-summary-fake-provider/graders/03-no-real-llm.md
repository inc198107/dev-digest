---
type: regex
target: { source: file, path: risk-summary.test.ts }
pattern: '\b(?:OpenAIProvider|AnthropicProvider|OpenRouterProvider)\b|from\s*[\x27\x22](?:openai|@anthropic-ai/[^\x27\x22]+)[\x27\x22]|vi\.(?:do)?[mM]ock\(\s*[\x27\x22][^\x27\x22]*(?:openai|anthropic|openrouter|llm)'
match: not_contains
weight: 1
---

risk-summary.test.ts neither imports a real LLM provider or SDK nor vi.mock()s an LLM module
