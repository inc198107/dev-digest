import Anthropic from '@anthropic-ai/sdk';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  ChatMessage,
} from '@devdigest/shared';
import { withRetry, withTimeout } from '../../platform/resilience.js';
import { toJsonSchema, parseWithRepair } from '../../platform/structured.js';
import { estimateCost } from './pricing.js';
import { ExternalServiceError } from '../../platform/errors.js';

const DEFAULT_TIMEOUT = 60_000;
const DEFAULT_MAX_TOKENS = 4096;

/** Anthropic has no embeddings API; embeddings come from the OpenAI Embedder. */
function splitSystem(messages: ChatMessage[]): {
  system: string;
  rest: Anthropic.MessageParam[];
} {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const rest = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  return { system, rest };
}

/**
 * Anthropic LLMProvider.
 * - listModels: dynamic via GET /models.
 * - completeStructured: FORCED tool-use (single tool, input_schema = our JSON
 *   schema, tool_choice forces it), parse tool_use.input, Zod validate + reprompt.
 * - embed: NOT supported (throws) — use the OpenAI Embedder for vectors.
 */
export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic' as const;
  private client: Anthropic;

  private readonly singleAttempt: boolean;
  private readonly timeoutMs: number | undefined;

  /**
   * @param apiKey API key resolved through the SecretsProvider.
   * @param opts `singleAttempt` makes every call exactly one HTTP request: SDK `maxRetries: 0`,
   * SDK `timeout` of `timeoutMs` (it really aborts the request) and no `withRetry`. `baseURL`
   * overrides the SDK endpoint. Without options the behaviour is unchanged.
   */
  constructor(
    apiKey: string,
    opts: { singleAttempt?: boolean; timeoutMs?: number; baseURL?: string } = {},
  ) {
    this.singleAttempt = opts.singleAttempt === true;
    this.timeoutMs = opts.timeoutMs;
    this.client = new Anthropic({
      apiKey,
      ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
      ...(this.singleAttempt
        ? { maxRetries: 0, timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT }
        : {}),
    });
  }

  /**
   * Run one provider call with the retry/timeout policy of the current mode.
   * @param call Builds the request promise; receives per-call SDK options.
   * @param timeoutMs Per-request timeout.
   * @returns The call result.
   */
  private attempt<R>(
    call: (sdkOpts: { timeout: number } | undefined) => Promise<R>,
    timeoutMs: number,
  ): Promise<R> {
    if (this.singleAttempt) return call({ timeout: timeoutMs });
    return withRetry(() => withTimeout(call(undefined), timeoutMs));
  }

  async listModels(): Promise<ModelInfo[]> {
    return withRetry(async () => {
      // SDK 0.33 exposes models.list()
      const res = await this.client.models.list();
      return res.data.map((m) => ({
        id: m.id,
        provider: 'anthropic' as const,
        label: m.display_name,
      }));
    });
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return this.attempt(
      (sdkOpts) => this.doComplete(req, sdkOpts),
      req.timeoutMs ?? this.timeoutMs ?? DEFAULT_TIMEOUT,
    );
  }

  private async doComplete(
    req: CompletionRequest,
    sdkOpts: { timeout: number } | undefined,
  ): Promise<CompletionResult> {
    const { system, rest } = splitSystem(req.messages);
    const res = await this.client.messages.create(
      {
        model: req.model,
        system: system || undefined,
        messages: rest,
        max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
        temperature: req.temperature ?? 0.2,
      },
      sdkOpts,
    );
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const tokensIn = res.usage.input_tokens;
    const tokensOut = res.usage.output_tokens;
    return {
      text,
      model: req.model,
      tokensIn,
      tokensOut,
      costUsd: estimateCost(req.model, tokensIn, tokensOut),
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const toolName = req.schemaName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const maxRetries = req.maxRetries ?? (this.singleAttempt ? 0 : 2);
    const { system, rest } = splitSystem(req.messages);
    const messages: Anthropic.MessageParam[] = [...rest];
    let tokensIn = 0;
    let tokensOut = 0;
    let lastRaw = '';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const res = await this.attempt(
        (sdkOpts) =>
          this.client.messages.create(
            {
              model: req.model,
              system: system || undefined,
              messages,
              max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
              temperature: req.temperature ?? 0,
              tools: [
                {
                  name: toolName,
                  description: `Return the result as ${req.schemaName}.`,
                  input_schema: jsonSchema.schema as Anthropic.Tool.InputSchema,
                },
              ],
              tool_choice: { type: 'tool', name: toolName },
            },
            sdkOpts,
          ),
        req.timeoutMs ?? this.timeoutMs ?? DEFAULT_TIMEOUT,
      );
      tokensIn += res.usage.input_tokens;
      tokensOut += res.usage.output_tokens;

      const toolUse = res.content.find(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      );
      lastRaw = toolUse ? JSON.stringify(toolUse.input) : '';

      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: estimateCost(req.model, tokensIn, tokensOut),
          raw: lastRaw,
          attempts: attempt,
        };
      }
      messages.push({ role: 'assistant', content: res.content });
      messages.push({
        role: 'user',
        content: parsed.repromptMessage,
      });
    }

    throw new ExternalServiceError('Anthropic structured output failed schema validation', {
      raw: lastRaw,
    });
  }

  async embed(): Promise<number[][]> {
    throw new ExternalServiceError(
      'Anthropic does not provide embeddings; use the OpenAI Embedder.',
    );
  }
}
