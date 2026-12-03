import type { CallToolResult } from '@modelcontextprotocol/server';
import type { ErrorOutcome, OkOutcome, ToolOutcome } from '../domain/outcome.js';
import { markUntrusted } from '../domain/untrusted.js';

/** Source label of the untrusted data block (matches reviewer-core's `source="..."` convention). */
export const UNTRUSTED_LABEL = 'devdigest';

/**
 * Text of an error result: `Error (<code>): <message> Next: <step>`. Contains only catalog
 * text and a truncated API message, never a stack trace or a response body.
 * @param outcome The error outcome.
 * @returns the text
 */
export function formatError(outcome: ErrorOutcome): string {
  return `Error (${outcome.code}): ${outcome.message} Next: ${outcome.next}`;
}

/**
 * Text block of a successful result, in three parts:
 * 1. the trusted `headline`,
 * 2. the data as compact JSON inside one untrusted marker (see {@link markUntrusted}),
 * 3. the trusted `next` line, when the outcome has one.
 * @param outcome The ok outcome.
 * @returns the text
 */
export function formatOk(outcome: OkOutcome): string {
  const data = markUntrusted(UNTRUSTED_LABEL, JSON.stringify(outcome.data));
  const next = outcome.next === undefined ? '' : `\nNext: ${outcome.next}`;
  return `${outcome.headline}\n${data}${next}`;
}

/**
 * Converts a tool outcome to the MCP result. Final shape is TEXT-ONLY (decision G3 revisited in
 * `docs/spike-results.md`).
 *
 * Ok: `content` holds ONE text block ({@link formatOk}); there is deliberately NO
 * `structuredContent` and tools register no `outputSchema`. Claude Code passes only
 * `structuredContent` to the model when it is present and drops the text block, which would lose
 * the trusted headline, the `<untrusted>` marker around repo-derived data and the `Next:` hint.
 * With text only, every client shows the model the same trust-split text.
 *
 * Error: `isError: true`, a single text block, no `structuredContent`.
 * @param outcome The outcome returned by a tool handler.
 * @returns the SDK result
 */
export function toCallToolResult(outcome: ToolOutcome): CallToolResult {
  if (outcome.kind === 'error') {
    return { isError: true, content: [{ type: 'text', text: formatError(outcome) }] };
  }
  return { content: [{ type: 'text', text: formatOk(outcome) }] };
}
