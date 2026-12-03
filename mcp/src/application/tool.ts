import type { z } from 'zod';
import type { McpConfig } from '../config.js';
import type { Logger } from '../logger.js';
import type { ToolOutcome } from '../domain/outcome.js';
import type { Clock, DevDigestApi, ProgressSink, Sleep } from './ports.js';

/** Tool annotations; all four hints are always set explicitly (A20). */
export interface ToolAnnotationsSpec {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

/** Everything a handler may use; built per call by the presentation layer. */
export interface ToolContext {
  readonly api: DevDigestApi;
  /** Only the values tools need. */
  readonly config: Pick<McpConfig, 'apiUrl' | 'webUrl' | 'runTimeoutMs'>;
  readonly clock: Clock;
  readonly sleep: Sleep;
  /** No-op when the client sent no progress token. */
  readonly progress: ProgressSink;
  /** Aborts when the client cancels the call (A7). */
  readonly signal: AbortSignal;
  readonly logger: Logger;
}

/** Parsed arguments of a tool whose input shape is `S`. */
export type ToolArgs<S extends z.ZodRawShape> = z.output<z.ZodObject<S>>;

/**
 * A tool, independent of the MCP SDK. `presentation/server.ts` registers it with
 * `z.object(inputShape)` and converts the returned outcome with `toCallToolResult`.
 * `handler` uses method syntax so definitions with different shapes fit one registry type.
 */
export interface ToolDefinition<S extends z.ZodRawShape = z.ZodRawShape> {
  /** Tool name without a `devdigest_` prefix (D3). */
  readonly name: string;
  /** At most ~300 characters, key words first (D6). */
  readonly description: string;
  /** Flat zod 4 shape (string/integer/number/boolean/enum only, R9). */
  readonly inputShape: S;
  readonly annotations: ToolAnnotationsSpec;
  /**
   * Runs the tool. Must not throw for expected failures: return an error outcome instead.
   * @param args Validated arguments.
   * @param ctx Collaborators.
   * @returns the outcome
   */
  handler(args: ToolArgs<S>, ctx: ToolContext): Promise<ToolOutcome>;
}

/** Registry element type. */
export type AnyToolDefinition = ToolDefinition<z.ZodRawShape>;

/**
 * Identity helper that infers the shape so `handler` args are typed from `inputShape`.
 * @param definition The tool.
 * @returns the same definition, widened to the registry type
 */
export function defineTool<S extends z.ZodRawShape>(definition: ToolDefinition<S>): AnyToolDefinition {
  return definition as unknown as AnyToolDefinition;
}
