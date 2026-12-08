import { OpenRouterProvider } from '@devdigest/reviewer-core';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { OpenAIProvider } from './openai.js';
import { AnthropicProvider } from './anthropic.js';

/** Provider ids the single-attempt factory can build. */
export type SingleAttemptProviderId = 'openai' | 'anthropic' | 'openrouter';

/**
 * Wraps any LLMProvider so that a structured call is exactly one model request: the repair
 * re-prompt loop is switched off regardless of what the caller passes (`maxRetries: 0`).
 * SDK-level retries are switched off by `createSingleAttemptLlm` when it builds the inner provider.
 */
export class SingleAttemptLlm implements LLMProvider {
  readonly id: LLMProvider['id'];

  /**
   * @param inner Provider to delegate to.
   * @param timeoutMs Request timeout the inner provider was built with (informational, for wiring checks).
   */
  constructor(
    private readonly inner: LLMProvider,
    readonly timeoutMs: number,
  ) {
    this.id = inner.id;
  }

  /**
   * @param req Structured request; any caller-supplied `maxRetries` is overridden with 0.
   * @returns The inner provider's result.
   */
  completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    return this.inner.completeStructured({ ...req, maxRetries: 0 });
  }

  /**
   * @param req Completion request, passed through unchanged.
   * @returns The inner provider's result.
   */
  complete(req: CompletionRequest): Promise<CompletionResult> {
    return this.inner.complete(req);
  }

  /** @returns The inner provider's model list. */
  listModels(): Promise<ModelInfo[]> {
    return this.inner.listModels();
  }

  /**
   * @param texts Texts to embed, passed through unchanged.
   * @returns The inner provider's vectors.
   */
  embed(texts: string[]): Promise<number[][]> {
    return this.inner.embed(texts);
  }
}

/**
 * Build a provider that makes one HTTP request per structured call: SDK `maxRetries: 0`, a real
 * SDK timeout, no repair loop. Used by features where a retry would double cost or latency.
 *
 * @param id Provider id.
 * @param apiKey API key resolved through the SecretsProvider.
 * @param opts `timeoutMs` request timeout; `baseURL` endpoint override (tests); `estimateCost`
 * cost estimator for OpenRouter.
 * @returns A `SingleAttemptLlm` around the real provider.
 */
export function createSingleAttemptLlm(
  id: SingleAttemptProviderId,
  apiKey: string,
  opts: {
    timeoutMs: number;
    baseURL?: string;
    estimateCost?: (model: string, tokensIn: number, tokensOut: number) => number | null;
  },
): SingleAttemptLlm {
  const { timeoutMs, baseURL, estimateCost } = opts;
  let inner: LLMProvider;
  if (id === 'openrouter') {
    /** onion-allow adapter-built-in-root: this factory is the single-attempt wiring point, called only from the container (D2) */
    inner = new OpenRouterProvider(apiKey, {
      ...(baseURL ? { baseURL } : {}),
      timeoutMs,
      maxRetries: 0,
      ...(estimateCost ? { estimateCost } : {}),
    });
  } else if (id === 'openai') {
    inner = new OpenAIProvider(apiKey, { singleAttempt: true, timeoutMs, baseURL });
  } else {
    inner = new AnthropicProvider(apiKey, { singleAttempt: true, timeoutMs, baseURL });
  }
  return new SingleAttemptLlm(inner, timeoutMs);
}
