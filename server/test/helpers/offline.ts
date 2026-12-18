import type { IntentClassification } from '@devdigest/shared';
import { MockLLMProvider, MockSecretsProvider } from '../../src/adapters/mocks.js';
import type { ContainerOverrides } from '../../src/platform/container.js';

/** The PR intent every offline review run receives from the mocked OpenRouter classifier. */
export const OFFLINE_INTENT: IntentClassification = {
  intent: 'Offline test intent: exercise the review pipeline without network calls.',
  in_scope: [],
  out_of_scope: [],
  confidence: 'low',
};

/**
 * Container overrides that keep a review integration test off the network and off the
 * developer's own keys. A review run resolves the PR intent through
 * `featureLlm('review_intent')`, which defaults to OpenRouter, and reads linked issues from
 * GitHub. Without these overrides the container reads the real `~/.devdigest/secrets.json`
 * (`config.secretsPath`), calls OpenRouter and GitHub for real, and the run takes seconds of
 * network time, so tests waiting for it become flaky and spend money.
 * @param llm The test's own LLM providers (for example a mocked `openai`); they win over the
 *   offline defaults.
 * @returns `secrets` with no keys at all and `llm` with a mocked `openrouter` that answers the
 *   intent classifier with {@link OFFLINE_INTENT}.
 */
export function offlineOverrides(
  llm: ContainerOverrides['llm'] = {},
): Required<Pick<ContainerOverrides, 'secrets' | 'llm'>> {
  return {
    secrets: new MockSecretsProvider(),
    llm: {
      openrouter: new MockLLMProvider('openai', {
        structuredBySchema: { IntentClassification: OFFLINE_INTENT },
      }),
      ...llm,
    },
  };
}
