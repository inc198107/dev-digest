import { describe, expect, it } from 'vitest';
import type { ToolContext } from '../../src/application/tool.js';
import { ApiFailure } from '../../src/application/ports.js';
import { toCallToolResult } from '../../src/presentation/result.js';
import { z } from 'zod';
import { listAgentsTool } from '../../src/tools/list-agents.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';
import { agent } from '../fixtures/api-responses.js';

/** Test-only schema of the tool data (the data guarantee; tools register no outputSchema). */
const outputShape = {
  agents: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      model: z.string(),
      enabled: z.boolean(),
    }),
  ),
  total: z.number(),
};

function context(api: FakeApi): ToolContext {
  const fake = createFakeClock();
  const noop = (): void => undefined;
  return {
    api,
    config: { apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 600_000 },
    clock: fake.clock,
    sleep: fake.sleep,
    progress: { report: noop },
    signal: new AbortController().signal,
    logger: { info: noop, warn: noop, error: noop },
  };
}

describe('list_agents', () => {
  it('lists enabled agents first, then by name, with the four fields only', async () => {
    const api = createFakeApi();
    api.agents = [
      agent({ id: '1', name: 'Zed', enabled: false }),
      agent({ id: '2', name: 'Beta' }),
      agent({ id: '3', name: 'Alpha' }),
    ];
    const outcome = await listAgentsTool.handler({}, context(api));
    expect(outcome.kind).toBe('ok');
    if (outcome.kind !== 'ok') return;
    const agents = outcome.data.agents as Record<string, unknown>[];
    expect(agents.map((a) => a.name)).toEqual(['Alpha', 'Beta', 'Zed']);
    expect(Object.keys(agents[0] as object).sort()).toEqual(['description', 'enabled', 'model', 'name']);
    expect(agents[2]).toMatchObject({ enabled: false });
    expect(outcome.data.total).toBe(3);
  });

  it('never exposes system_prompt, even if the API object carries one', async () => {
    const api = createFakeApi();
    api.agents = [{ ...agent(), system_prompt: 'SECRET PROMPT' } as never];
    const outcome = await listAgentsTool.handler({}, context(api));
    expect(JSON.stringify(toCallToolResult(outcome))).not.toMatch(/system_prompt|SECRET PROMPT/);
  });

  it('truncates long descriptions to 200 characters on one line', async () => {
    const api = createFakeApi();
    api.agents = [agent({ description: `line one\n${'x'.repeat(500)}` })];
    const outcome = await listAgentsTool.handler({}, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    const description = (outcome.data.agents as { description: string }[])[0]?.description ?? '';
    expect(description.length).toBe(200);
    expect(description).not.toContain('\n');
  });

  it('caps the list at 50 agents', async () => {
    const api = createFakeApi();
    api.agents = Array.from({ length: 60 }, (_, i) => agent({ id: `a${i}`, name: `A${String(i).padStart(2, '0')}` }));
    const outcome = await listAgentsTool.handler({}, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(outcome.data.agents as unknown[]).toHaveLength(50);
    expect(outcome.data.total).toBe(60);
  });

  it('says so when no agent is enabled', async () => {
    const api = createFakeApi();
    api.agents = [agent({ enabled: false })];
    const outcome = await listAgentsTool.handler({}, context(api));
    expect(outcome.kind === 'ok' && outcome.headline).toMatch(/No enabled/);
  });

  it('returns api_unreachable when the API is down', async () => {
    const api = createFakeApi();
    api.failures.listAgents = [new ApiFailure({ kind: 'unreachable', route: 'GET /agents' })];
    const outcome = await listAgentsTool.handler({}, context(api));
    expect(outcome).toMatchObject({
      kind: 'error',
      code: 'api_unreachable',
      message: 'DevDigest API not reachable at http://localhost:3001; start it with ./scripts/dev.sh',
    });
  });

  it('data parses with its outputShape and the definition is flat and short', async () => {
    const api = createFakeApi();
    api.agents = [agent(), agent({ id: '2', name: 'Off', enabled: false })];
    const outcome = await listAgentsTool.handler({}, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(z.object(outputShape).safeParse(outcome.data).success).toBe(true);
    expect(listAgentsTool.description.length).toBeLessThanOrEqual(300);
    expect(listAgentsTool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(Object.keys(listAgentsTool.inputShape)).toEqual([]);
  });
});
