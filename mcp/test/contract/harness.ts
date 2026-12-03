import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { AnyToolDefinition } from '../../src/application/tool.js';
import { silentLogger } from '../../src/logger.js';
import { createDevDigestServer } from '../../src/presentation/server.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';

/** A connected in-memory client and server. */
export interface Harness {
  readonly client: Client;
  readonly api: FakeApi;
  close(): Promise<void>;
}

/**
 * Connects an SDK client to a `createDevDigestServer` instance over the in-memory transport.
 * @param tools Optional tool override (defaults to the five-tool registry).
 * @returns the harness
 */
export async function connect(tools?: readonly AnyToolDefinition[]): Promise<Harness> {
  const api = createFakeApi();
  const fake = createFakeClock();
  const server = createDevDigestServer({
    api,
    config: { apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 600_000 },
    clock: fake.clock,
    sleep: fake.sleep,
    logger: silentLogger,
    ...(tools === undefined ? {} : { tools }),
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'contract-test', version: '0.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    api,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
