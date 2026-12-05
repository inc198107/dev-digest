import { describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastService } from '../src/modules/blast/service.js';
import {
  BLAST_LOG_EVENT,
  BLAST_LOG_MESSAGE_INDEX,
  BLAST_LOG_MESSAGE_SCAN,
} from '../src/modules/blast/constants.js';
import type { BlastIndexRead, BlastPull, BlastPullSource } from '../src/modules/blast/ports.js';

const PULL: BlastPull = { id: 'pr-1', repoId: 'repo-1' };

/**
 * @param over Fields to override on a one-symbol, one-caller index read.
 * @returns A facade result for `src/helpers.ts#fmt`.
 */
function read(over: Partial<BlastIndexRead> = {}): BlastIndexRead {
  return {
    changedSymbols: [{ file: 'src/helpers.ts', name: 'fmt', kind: 'function', totalCallers: 1 }],
    callers: [{ file: 'src/routes.ts', symbol: 'handler', viaSymbol: 'fmt', viaFile: 'src/helpers.ts', line: 12, rank: 0.5 }],
    impactedEndpoints: ['GET /x'],
    factsByFile: { 'src/routes.ts': { endpoints: ['GET /x'], crons: [] } },
    source: 'index',
    indexedSha: 'abc1234',
    limits: { maxCallersPerSymbol: 20, bfsDepth: 2 },
    ...over,
  };
}

/**
 * @param opts Pull (undefined for a foreign PR), stored files, facade result and clock ticks.
 * @returns The service plus the recorded calls and log lines.
 */
function setup(opts: { pull?: BlastPull | undefined; files?: string[]; result?: BlastIndexRead; ticks?: number[] } = {}) {
  const intelCalls: { repoId: string; files: string[] }[] = [];
  const logs: { obj: Record<string, unknown>; msg?: string | undefined }[] = [];
  const ticks = [...(opts.ticks ?? [1000, 1042])];
  const pulls: BlastPullSource = {
    getPull: async () => ('pull' in opts ? opts.pull : PULL),
    getChangedFiles: async () => opts.files ?? ['src/helpers.ts'],
  };
  const service = new BlastService({
    pulls,
    intel: {
      getBlastRadius: async (repoId, files) => {
        intelCalls.push({ repoId, files });
        return opts.result ?? read();
      },
    },
    now: () => ticks.shift() ?? 0,
  });
  const ctx = { log: { info: (obj: unknown, msg?: string) => logs.push({ obj: obj as Record<string, unknown>, msg }) } };
  return { service, intelCalls, logs, ctx };
}

describe('BlastService.get', () => {
  it('throws NotFoundError and skips the facade for a PR outside the workspace', async () => {
    const { service, intelCalls, logs, ctx } = setup({ pull: undefined });
    await expect(service.get('ws', 'pr-x', ctx)).rejects.toBeInstanceOf(NotFoundError);
    expect(intelCalls).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });

  it('calls the facade once with the PR paths, duplicates collapsed', async () => {
    const { service, intelCalls, ctx } = setup({ files: ['a.ts', 'b.ts', 'a.ts'] });
    await service.get('ws', 'pr-1', ctx);
    expect(intelCalls).toEqual([{ repoId: 'repo-1', files: ['a.ts', 'b.ts'] }]);
  });

  it('still calls the facade exactly once for an empty file list', async () => {
    const { service, intelCalls, ctx } = setup({
      files: [],
      result: read({ changedSymbols: [], callers: [], impactedEndpoints: [], factsByFile: {} }),
    });
    const out = await service.get('ws', 'pr-1', ctx);
    expect(intelCalls).toEqual([{ repoId: 'repo-1', files: [] }]);
    expect(BlastRadius.safeParse(out).success).toBe(true);
  });

  it('returns a result that satisfies the BlastRadius contract', async () => {
    const { service, ctx } = setup();
    const out = await service.get('ws', 'pr-1', ctx);
    expect(BlastRadius.safeParse(out).success).toBe(true);
    expect(out.totals).toMatchObject({ symbols: 1, callers: 1, endpoints: 1, crons: 0 });
  });

  it('writes one info line with counts and duration, without paths or symbol names', async () => {
    const { service, logs, ctx } = setup();
    await service.get('ws', 'pr-1', ctx);
    expect(logs).toHaveLength(1);
    const [line] = logs;
    expect(line?.msg).toBe(BLAST_LOG_MESSAGE_INDEX);
    expect(line?.obj).toEqual({
      event: BLAST_LOG_EVENT,
      pr_id: 'pr-1',
      repo_id: 'repo-1',
      files: 1,
      source: 'index',
      degraded: false,
      reason: null,
      indexed_sha: 'abc1234',
      symbols: 1,
      callers: 1,
      endpoints: 1,
      crons: 0,
      duration_ms: 42,
    });
    const text = JSON.stringify(line);
    expect(text).not.toContain('src/helpers.ts');
    expect(text).not.toContain('src/routes.ts');
    expect(text).not.toContain('fmt');
    expect(text).not.toContain('handler');
  });

  it('uses the scan message and degraded fields when the facade scanned the clone', async () => {
    const { service, logs, ctx } = setup({
      result: read({ source: 'scan', indexedSha: undefined, degraded: true, reason: 'index_failed' }),
    });
    await service.get('ws', 'pr-1', ctx);
    expect(logs[0]?.msg).toBe(BLAST_LOG_MESSAGE_SCAN);
    expect(logs[0]?.obj).toMatchObject({ source: 'scan', degraded: true, reason: 'index_failed', indexed_sha: null });
  });
});
