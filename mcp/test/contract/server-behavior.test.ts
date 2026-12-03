import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../../src/application/tool.js';
import { fail, ok } from '../../src/domain/outcome.js';
import { agent, repo } from '../fixtures/api-responses.js';
import { connect, type Harness } from './harness.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const progressTool = defineTool({
  name: 'progress_probe',
  description: 'Reports two progress updates.',
  inputShape: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(_args, ctx) {
    await ctx.progress.report({ progress: 1, total: 2, message: 'one' });
    await ctx.progress.report({ progress: 2, total: 2, message: 'two' });
    return ok('done', { fine: true });
  },
});

const abortTool = defineTool({
  name: 'abort_probe',
  description: 'Waits until the call is cancelled.',
  inputShape: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(_args, ctx) {
    await new Promise<void>((resolve) => {
      if (ctx.signal.aborted) resolve();
      ctx.signal.addEventListener('abort', () => resolve(), { once: true });
    });
    probe.aborted = ctx.signal.aborted;
    return fail('request_cancelled', 'cancelled', 'none');
  },
});
const probe = { aborted: false };

const errorTool = defineTool({
  name: 'error_probe',
  description: 'Fails with an error outcome.',
  inputShape: { n: z.number().int().min(1).max(10) },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler() {
    return fail('api_error', 'boom', 'retry');
  },
});

describe('progress gating', () => {
  it('forwards progress only when the client sent a progress token', async () => {
    h = await connect([progressTool]);
    const seen: Array<{ progress: number; total?: number; message?: string }> = [];
    const withToken = await h.client.callTool(
      { name: 'progress_probe', arguments: {} },
      { onprogress: (p) => seen.push(p) },
    );
    expect(withToken.isError).not.toBe(true);
    expect(seen.map((p) => p.progress)).toEqual([1, 2]);
    expect(seen[0]).toMatchObject({ total: 2, message: 'one' });

    const without = await h.client.callTool({ name: 'progress_probe', arguments: {} });
    expect(without.isError).not.toBe(true);
  });
});

describe('cancellation', () => {
  it('propagates the client abort to the tool signal', async () => {
    h = await connect([abortTool]);
    probe.aborted = false;
    const controller = new AbortController();
    const pending = h.client.callTool({ name: 'abort_probe', arguments: {} }, { signal: controller.signal });
    const settled = pending.then(
      () => 'resolved',
      () => 'rejected',
    );
    await new Promise((r) => setTimeout(r, 50));
    controller.abort();
    expect(await settled).toBe('rejected');
    await new Promise((r) => setTimeout(r, 50));
    expect(probe.aborted).toBe(true);
  });
});

describe('error and validation behavior of the SDK (A27, G5)', () => {
  it('returns isError without structuredContent for a failing tool', async () => {
    h = await connect([errorTool]);
    const r = await h.client.callTool({ name: 'error_probe', arguments: { n: 1 } });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
    expect((r.content as Array<{ text: string }>)[0]?.text).toContain('Error (api_error)');
  });

  it('answers an inputSchema violation with an isError result, not a JSON-RPC error', async () => {
    h = await connect([errorTool]);
    const r = await h.client.callTool({ name: 'error_probe', arguments: { n: 'abc' } });
    expect(r.isError).toBe(true);
    expect((r.content as Array<{ text: string }>)[0]?.text).toContain('Input validation error');
  });

  it('rejects unknown arguments (strict schema) and unknown tools', async () => {
    h = await connect();
    const extra = await h.client.callTool({ name: 'list_agents', arguments: { sneaky: 1 } });
    expect(extra.isError).toBe(true);
    await expect(h.client.callTool({ name: 'nope', arguments: {} })).rejects.toThrow(/not found/i);
  });

  it('returns ok results as one text block without structuredContent: headline, untrusted data, Next', async () => {
    h = await connect();
    h.api.agents = [];
    const agents = await h.client.callTool({ name: 'list_agents', arguments: {} });
    h.api.repos = [repo()];
    h.api.conventionList = { last_scan_at: null, candidates: [] };
    const conventions = await h.client.callTool({ name: 'get_conventions', arguments: { repo: 'acme/payments-api' } });
    for (const r of [agents, conventions]) {
      expect(r.isError).not.toBe(true);
      expect(r.structuredContent).toBeUndefined();
      expect(r.content).toHaveLength(1);
      const text = (r.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
      expect(text).toMatch(/^[^<\n]+\n<untrusted source="devdigest">\n\{.*\}\n<\/untrusted>\nNext: .+/s);
    }
    const convText = (conventions.content as Array<{ text: string }>)[0]?.text ?? '';
    expect(convText).toContain('"conventions":[]');
    expect(convText.split('\n').at(-1)).toMatch(/^Next: /);
  });

  it('exposes list_agents with an empty strict input schema and accepts missing arguments', async () => {
    h = await connect();
    const listed = await h.client.listTools();
    const tool = listed.tools.find((t) => t.name === 'list_agents');
    expect(tool?.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(Object.keys((tool?.inputSchema as { properties?: object }).properties ?? {})).toEqual([]);
    h.api.agents = [agent()];
    const r = await h.client.callTool({ name: 'list_agents' });
    expect(r.isError).not.toBe(true);
    const r2 = await h.client.callTool({ name: 'list_agents', arguments: {} });
    expect(r2.isError).not.toBe(true);
  });
});
