import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ToolContext } from '../../src/application/tool.js';
import { getBlastRadiusTool } from '../../src/tools/get-blast-radius.js';
import { createFakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';

describe('get_blast_radius stub', () => {
  it('always answers not_implemented with milestone and next step, without touching the API', async () => {
    const api = createFakeApi();
    const fake = createFakeClock();
    const noop = (): void => undefined;
    const ctx: ToolContext = {
      api,
      config: { apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 600_000 },
      clock: fake.clock,
      sleep: fake.sleep,
      progress: { report: noop },
      signal: new AbortController().signal,
      logger: { info: noop, warn: noop, error: noop },
    };
    const outcome = await getBlastRadiusTool.handler({ repo: 'acme/payments-api', pr: 482 }, ctx);
    expect(outcome.kind).toBe('error');
    if (outcome.kind !== 'error') return;
    expect(outcome.code).toBe('not_implemented');
    expect(outcome.message).toContain('M4 Blast Radius');
    expect(outcome.message).toContain('getBlastRadius(repoId, files)');
    expect(outcome.next).toContain('get_findings');
    expect(api.methodsCalled()).toEqual([]);
  });

  it('has the stub description, flat bounded input and read-only annotations', () => {
    expect(getBlastRadiusTool.description.startsWith('Not implemented yet')).toBe(true);
    expect(getBlastRadiusTool.description.length).toBeLessThanOrEqual(300);
    expect(Object.keys(getBlastRadiusTool.inputShape)).toEqual(['repo', 'pr']);
    const schema = z.toJSONSchema(z.object(getBlastRadiusTool.inputShape)) as unknown as {
      properties: { pr: { minimum: number; maximum: number } };
    };
    expect(schema.properties.pr.minimum).toBe(1);
    expect(schema.properties.pr.maximum).toBe(1_000_000);
    expect(getBlastRadiusTool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });
});
