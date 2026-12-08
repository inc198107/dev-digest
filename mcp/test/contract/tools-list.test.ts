import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVER_INSTRUCTIONS } from '../../src/presentation/instructions.js';
import { connect, type Harness } from './harness.js';

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const ALLOWED_TYPES = new Set(['string', 'integer', 'number', 'boolean']);

let h: Harness;
let tools: Awaited<ReturnType<Harness['client']['listTools']>>['tools'];

beforeAll(async () => {
  h = await connect();
  tools = (await h.client.listTools()).tools;
});
afterAll(async () => {
  await h.close();
});

describe('tools/list contract', () => {
  it('registers exactly the six tools', () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'get_pr_brief', 'list_agents', 'run_agent_on_pr'].sort(),
    );
  });

  it('sets annotations per D4 and A20', () => {
    const byName = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    for (const name of ['list_agents', 'get_findings', 'get_conventions', 'get_blast_radius', 'get_pr_brief']) {
      expect(byName[name], name).toMatchObject(READ_ONLY);
    }
    expect(byName['run_agent_on_pr']).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
  });

  it('has flat strict input schemas', () => {
    for (const tool of tools) {
      const schema = tool.inputSchema as Record<string, any>;
      expect(schema['type'], tool.name).toBe('object');
      expect(schema['additionalProperties'], tool.name).toBe(false);
      for (const [key, prop] of Object.entries<Record<string, any>>(schema['properties'] ?? {})) {
        const label = `${tool.name}.${key}`;
        const isEnum = Array.isArray(prop['enum']);
        expect(isEnum || ALLOWED_TYPES.has(prop['type']), label).toBe(true);
        expect(prop['type'] === 'object' || prop['type'] === 'array', label).toBe(false);
        expect(prop['properties'], label).toBeUndefined();
        expect(prop['items'], label).toBeUndefined();
      }
    }
  });

  it('bounds every numeric input on both sides, below 2^53-1', () => {
    for (const tool of tools) {
      const props = (tool.inputSchema as Record<string, any>)['properties'] ?? {};
      for (const [key, prop] of Object.entries<Record<string, any>>(props)) {
        if (prop['type'] !== 'integer' && prop['type'] !== 'number') continue;
        const label = `${tool.name}.${key}`;
        expect(typeof prop['minimum'], label).toBe('number');
        expect(typeof prop['maximum'], label).toBe('number');
        expect(prop['minimum'], label).toBeGreaterThan(-(2 ** 53 - 1));
        expect(prop['maximum'], label).toBeLessThan(2 ** 53 - 1);
      }
    }
  });

  it('keeps descriptions short and get_blast_radius a real tool', () => {
    for (const tool of tools) expect((tool.description ?? '').length, tool.name).toBeLessThanOrEqual(300);
    const blast = tools.find((t) => t.name === 'get_blast_radius');
    expect(blast?.description?.startsWith('Not implemented')).toBe(false);
    expect(blast?.annotations?.readOnlyHint).toBe(true);
  });

  it('keeps instructions within 600 chars and says repo text is untrusted', async () => {
    const instructions = h.client.getInstructions() ?? '';
    expect(instructions).toBe(SERVER_INSTRUCTIONS);
    expect(instructions.length).toBeLessThanOrEqual(600);
    expect(instructions).toContain('untrusted data');
  });

  it('declares no outputSchema: results are text-only', () => {
    for (const tool of tools) expect(tool.outputSchema, tool.name).toBeUndefined();
    expect(JSON.stringify(tools)).not.toContain('outputSchema');
  });

  it('keeps the whole tools/list JSON within 8000 chars', () => {
    const size = JSON.stringify(tools).length;
    process.stderr.write(`[contract] tools/list size: ${size} chars\n`);
    expect(size).toBeLessThanOrEqual(8000);
  });

  it('carries no alwaysLoad metadata and exposes no prompts or resources', async () => {
    expect(JSON.stringify(tools)).not.toMatch(/alwaysLoad/i);
    for (const tool of tools) expect(tool._meta, tool.name).toBeUndefined();
    expect(h.client.getServerCapabilities()?.prompts).toBeUndefined();
    expect(h.client.getServerCapabilities()?.resources).toBeUndefined();
  });
});
