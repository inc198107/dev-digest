import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CLOSED_PORT_URL = 'http://127.0.0.1:9';

interface LaunchSpec {
  command: string;
  args: string[];
}

/**
 * Reads the launch command of the `devdigest` server from the repo-root `.mcp.json`.
 * @returns command and args
 */
function launchSpec(): LaunchSpec {
  const file = JSON.parse(readFileSync(resolve(REPO_ROOT, '.mcp.json'), 'utf8')) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
  const server = file.mcpServers['devdigest'];
  if (!server) throw new Error('.mcp.json has no devdigest server');
  return { command: server.command, args: server.args };
}

/** Result of one process session. */
interface Session {
  stdoutLines: string[];
  responses: Map<number, any>;
  exitCode: number | null;
  exitMs: number;
}

/**
 * Runs the real server process: handshake, the given requests, then closes stdin and waits for exit.
 * @param requests JSON-RPC requests to send after the handshake (ids start at 2).
 * @returns what was seen on stdout and how the process ended
 */
async function runSession(requests: Array<{ method: string; params: unknown }>): Promise<Session> {
  const { command, args } = launchSpec();
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, DEVDIGEST_API_URL: CLOSED_PORT_URL },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stdoutLines: string[] = [];
  const responses = new Map<number, any>();
  let buffer = '';
  const waiters = new Set<() => void>();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.length > 0) {
        stdoutLines.push(line);
        try {
          const msg = JSON.parse(line);
          if (typeof msg.id === 'number' && ('result' in msg || 'error' in msg)) responses.set(msg.id, msg);
        } catch {
          /* recorded in stdoutLines and asserted by the test */
        }
        for (const w of waiters) w();
      }
      idx = buffer.indexOf('\n');
    }
  });
  child.stderr.resume();

  const send = (msg: unknown): void => {
    child.stdin.write(`${JSON.stringify(msg)}\n`);
  };
  const waitFor = (id: number, timeoutMs: number): Promise<void> =>
    new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(`no response for id ${id}`)), timeoutMs);
      const check = (): void => {
        if (responses.has(id)) {
          clearTimeout(timer);
          waiters.delete(check);
          res();
        }
      };
      waiters.add(check);
      check();
    });

  const exited = new Promise<number | null>((res) => child.on('close', (code) => res(code)));
  try {
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'stdio-test', version: '0.0.0' } },
    });
    await waitFor(1, 20_000);
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    let id = 2;
    for (const r of requests) {
      send({ jsonrpc: '2.0', id, method: r.method, params: r.params });
      await waitFor(id, 20_000);
      id += 1;
    }
  } catch (error) {
    child.kill();
    throw error;
  }
  const closedAt = Date.now();
  child.stdin.end();
  const timeout = new Promise<'timeout'>((res) => setTimeout(() => res('timeout'), 5_000));
  const outcome = await Promise.race([exited, timeout]);
  const exitMs = Date.now() - closedAt;
  if (outcome === 'timeout') {
    child.kill();
    return { stdoutLines, responses, exitCode: null, exitMs };
  }
  return { stdoutLines, responses, exitCode: outcome, exitMs };
}

describe('real stdio process (command from .mcp.json)', () => {
  it('speaks only JSON-RPC on stdout, reports an unreachable API, and exits 0 within 5 s of stdin close', async () => {
    const session = await runSession([
      { method: 'tools/call', params: { name: 'list_agents', arguments: {} } },
      { method: 'tools/call', params: { name: 'get_conventions', arguments: { repo: 123 } } },
    ]);

    expect(session.stdoutLines.length).toBeGreaterThan(0);
    for (const line of session.stdoutLines) {
      const msg = JSON.parse(line);
      expect(msg.jsonrpc).toBe('2.0');
      expect('id' in msg || typeof msg.method === 'string').toBe(true);
    }

    const list = session.responses.get(2);
    expect(list.result.isError).toBe(true);
    expect(list.result.content[0].text).toContain(`not reachable at ${CLOSED_PORT_URL}`);

    const violation = session.responses.get(3);
    expect(violation.error).toBeUndefined();
    expect(violation.result.isError).toBe(true);
    expect(violation.result.content[0].text).toContain('Input validation error');

    expect(session.exitCode).toBe(0);
    expect(session.exitMs).toBeLessThanOrEqual(5_000);
  }, 60_000);
});
