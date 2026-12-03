import { McpServer, type ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Clock, DevDigestApi, ProgressSink, ProgressUpdate, Sleep } from '../application/ports.js';
import type { AnyToolDefinition, ToolContext } from '../application/tool.js';
import type { McpConfig } from '../config.js';
import { fail } from '../domain/outcome.js';
import type { Logger } from '../logger.js';
import { ALL_TOOLS } from '../tools/index.js';
import { SERVER_INSTRUCTIONS } from './instructions.js';
import { toCallToolResult } from './result.js';

/** Server identity reported in `initialize`. */
export const SERVER_INFO = { name: 'devdigest', version: '0.1.0' } as const;

/** Collaborators of {@link createDevDigestServer}; all built by `main.ts` (or fakes in tests). */
export interface ServerDeps {
  readonly api: DevDigestApi;
  readonly config: Pick<McpConfig, 'apiUrl' | 'webUrl' | 'runTimeoutMs'>;
  readonly clock: Clock;
  readonly sleep: Sleep;
  readonly logger: Logger;
  /** Defaults to the five-tool registry; tests may pass fewer or stubbed tools. */
  readonly tools?: readonly AnyToolDefinition[];
}

const NO_PROGRESS: ProgressSink = { report: () => undefined };

/**
 * Builds the progress sink of one call. Without a `progressToken` the sink is a no-op (the
 * client did not ask for progress); with one, each report becomes `notifications/progress`.
 * A failing notification never fails the tool call.
 * @param ctx SDK handler context.
 * @param logger Logger for dropped notifications.
 * @returns the sink
 */
function progressSinkFor(ctx: ServerContext, logger: Logger): ProgressSink {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) return NO_PROGRESS;
  return {
    async report(update: ProgressUpdate): Promise<void> {
      try {
        await ctx.mcpReq.notify({
          method: 'notifications/progress',
          params: {
            progressToken,
            progress: update.progress,
            ...(update.total === undefined ? {} : { total: update.total }),
            ...(update.message === undefined ? {} : { message: update.message }),
          },
        });
      } catch {
        logger.warn('progress_notification_failed');
      }
    },
  };
}

/**
 * Registers one tool on the server: flat strict input schema, no output schema
 * (results are text-only, see `toCallToolResult`), annotations, and a handler that maps the tool outcome through `toCallToolResult`.
 * No `_meta` is set, so nothing is marked alwaysLoad (D6).
 * @param server Target server.
 * @param tool The tool definition.
 * @param deps Collaborators.
 */
function registerOne(server: McpServer, tool: AnyToolDefinition, deps: ServerDeps): void {
  server.registerTool(
    tool.name,
    {
      description: tool.description,
      inputSchema: z.strictObject(tool.inputShape),
      annotations: { ...tool.annotations },
    },
    async (args: unknown, ctx: ServerContext) => {
      const started = deps.clock.now();
      const toolCtx: ToolContext = {
        api: deps.api,
        config: deps.config,
        clock: deps.clock,
        sleep: deps.sleep,
        progress: progressSinkFor(ctx, deps.logger),
        signal: ctx.mcpReq.signal,
        logger: deps.logger,
      };
      try {
        const outcome = await tool.handler(args as never, toolCtx);
        deps.logger.info('tool_call', {
          tool: tool.name,
          status: outcome.kind === 'ok' ? 'ok' : outcome.code,
          duration_ms: deps.clock.now() - started,
        });
        return toCallToolResult(outcome);
      } catch {
        deps.logger.error('tool_crashed', { tool: tool.name, duration_ms: deps.clock.now() - started });
        return toCallToolResult(
          fail(
            'api_error',
            'Unexpected internal error in the DevDigest MCP server.',
            'Retry once; if it persists, check the MCP server stderr log.',
          ),
        );
      }
    },
  );
}

/**
 * Creates one MCP server instance with all tools registered. Registration is side-effect free,
 * because `serveStdio` may call the factory more than once per process. No prompts, no
 * resources.
 * @param deps Collaborators.
 * @returns the server
 */
export function createDevDigestServer(deps: ServerDeps): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: SERVER_INSTRUCTIONS });
  for (const tool of deps.tools ?? ALL_TOOLS) registerOne(server, tool, deps);
  return server;
}
