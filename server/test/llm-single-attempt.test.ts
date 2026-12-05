import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { LLMProvider, StructuredRequest } from '@devdigest/shared';
import {
  SingleAttemptLlm,
  createSingleAttemptLlm,
  type SingleAttemptProviderId,
} from '../src/adapters/llm/single-attempt.js';

const Answer = z.object({ answer: z.string() });

type Mode = 'ok-invalid' | '503' | '429' | '500' | 'hang';

/** Loopback model server that counts every incoming request. */
interface Loopback {
  url: string;
  requests: Array<{ path: string; body: string }>;
  setMode(mode: Mode): void;
  close(): Promise<void>;
}

/**
 * Start a loopback HTTP server emulating the OpenAI chat-completions and Anthropic messages APIs.
 * @returns The server handle; `requests` records every request it received.
 */
async function startLoopback(): Promise<Loopback> {
  let mode: Mode = '503';
  const requests: Loopback['requests'] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      requests.push({ path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') });
      if (mode === 'hang') return;
      if (mode === '503' || mode === '500' || mode === '429') {
        const status = Number(mode);
        res.writeHead(status, {
          'content-type': 'application/json',
          ...(mode === '429' ? { 'retry-after': '0' } : {}),
        });
        res.end(JSON.stringify({ error: { message: `status ${status}`, type: 'server_error' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if ((req.url ?? '').endsWith('/messages')) {
        res.end(
          JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'm',
            stop_reason: 'tool_use',
            content: [{ type: 'tool_use', id: 't1', name: 'Answer', input: { answer: 5 } }],
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          id: 'c1',
          object: 'chat.completion',
          created: 1,
          model: 'm',
          choices: [
            {
              index: 0,
              finish_reason: 'stop',
              message: { role: 'assistant', content: '{"answer":5}' },
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setMode: (m) => {
      mode = m;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/**
 * Wait (real time) until the loopback has received at least `n` requests.
 * @param lb Loopback server.
 * @param n Expected request count.
 */
async function waitForRequests(lb: Loopback, n: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (lb.requests.length < n) {
    if (Date.now() > deadline) throw new Error('loopback saw no request');
    await new Promise<void>((r) => setImmediate(r));
  }
}

const IDS: SingleAttemptProviderId[] = ['openrouter', 'openai', 'anthropic'];

/**
 * @param lb Loopback server.
 * @param id Provider id.
 * @param timeoutMs Request timeout.
 * @returns A provider built by the production factory.
 */
function build(lb: Loopback, id: SingleAttemptProviderId, timeoutMs = 10_000): LLMProvider {
  return createSingleAttemptLlm(id, 'test-key', { timeoutMs, baseURL: lb.url });
}

const request: StructuredRequest<z.infer<typeof Answer>> = {
  model: 'test-model',
  schema: Answer,
  schemaName: 'Answer',
  messages: [{ role: 'user', content: 'hi' }],
};

describe('createSingleAttemptLlm: exactly one outgoing request', () => {
  let lb: Loopback;
  beforeEach(async () => {
    lb = await startLoopback();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await lb.close();
  });

  describe.each(IDS)('%s', (id) => {
    it.each(['503', '429', '500'] as const)('HTTP %s -> error after 1 request', async (mode) => {
      lb.setMode(mode);
      await expect(build(lb, id).completeStructured(request)).rejects.toThrow();
      expect(lb.requests).toHaveLength(1);
    });

    it('invalid structured output without maxRetries -> error after 1 request', async () => {
      lb.setMode('ok-invalid');
      await expect(build(lb, id).completeStructured(request)).rejects.toThrow();
      expect(lb.requests).toHaveLength(1);
      expect(lb.requests[0]?.body).not.toContain('maxRetries');
    });

    it('an unresponsive server with timeoutMs 300 -> error in under 5 s, 1 request', async () => {
      lb.setMode('hang');
      const started = Date.now();
      await expect(build(lb, id, 300).completeStructured(request)).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(lb.requests).toHaveLength(1);
    });
  });

  it('openrouter with the brief timeout (120 s) fails on the 120 s mark with no retry', async () => {
    lb.setMode('hang');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const provider = build(lb, 'openrouter', 120_000);
    let state: 'pending' | 'rejected' | 'resolved' = 'pending';
    const call = provider.completeStructured(request).then(
      () => {
        state = 'resolved';
      },
      () => {
        state = 'rejected';
      },
    );
    await waitForRequests(lb, 1);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(state).toBe('pending');
    await vi.advanceTimersByTimeAsync(1_000);
    await call;
    expect(state).toBe('rejected');
    expect(lb.requests).toHaveLength(1);
  });
});

describe('SingleAttemptLlm', () => {
  it('exposes the inner id and the given timeoutMs', () => {
    const inner = { id: 'anthropic' } as LLMProvider;
    const wrapped = new SingleAttemptLlm(inner, 120_000);
    expect(wrapped.id).toBe('anthropic');
    expect(wrapped.timeoutMs).toBe(120_000);
  });

  it('forces maxRetries 0 on completeStructured and delegates the other methods', async () => {
    const seen: Array<number | undefined> = [];
    const inner = {
      id: 'openrouter',
      completeStructured: async (req: StructuredRequest<unknown>) => {
        seen.push(req.maxRetries);
        return { data: {} };
      },
      complete: async () => ({ text: 'c' }),
      listModels: async () => [],
      embed: async () => [[1]],
    } as unknown as LLMProvider;
    const wrapped = new SingleAttemptLlm(inner, 1_000);
    await wrapped.completeStructured({ ...request, maxRetries: 5 });
    await wrapped.completeStructured(request);
    expect(seen).toEqual([0, 0]);
    await expect(wrapped.complete({ model: 'm', messages: [] })).resolves.toMatchObject({
      text: 'c',
    });
    await expect(wrapped.listModels()).resolves.toEqual([]);
    await expect(wrapped.embed(['x'])).resolves.toEqual([[1]]);
  });
});
