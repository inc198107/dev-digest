import { describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { formatBlastSummary, isTestPath, reachableFiles, toBlastRadius } from '../src/modules/blast/domain.js';
import type { BlastIndexCaller, BlastIndexRead } from '../src/modules/blast/ports.js';

/**
 * @param over Fields to override on an empty index read.
 * @returns A full-index read with default limits {20, 2}.
 */
function read(over: Partial<BlastIndexRead> = {}): BlastIndexRead {
  return {
    changedSymbols: [],
    callers: [],
    impactedEndpoints: [],
    source: 'index',
    limits: { maxCallersPerSymbol: 20, bfsDepth: 2 },
    ...over,
  };
}

/**
 * @param file Calling file.
 * @param symbol Calling function.
 * @param via Changed symbol called.
 * @param line Line of the call.
 * @param over Fields to override.
 * @returns A caller row of `src/helpers.ts`.
 */
function caller(
  file: string,
  symbol: string,
  via: string,
  line: number,
  over: Partial<BlastIndexCaller> = {},
): BlastIndexCaller {
  return { file, symbol, viaSymbol: via, viaFile: 'src/helpers.ts', line, rank: 0, ...over };
}

const sym = (name: string, totalCallers = 0, file = 'src/helpers.ts') => ({
  file,
  name,
  kind: 'function',
  totalCallers,
});

describe('toBlastRadius grouping', () => {
  it('groups the flat caller list per changed symbol', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 2), sym('b', 1)],
        callers: [caller('src/x.ts', 'x', 'a', 1), caller('src/y.ts', 'y', 'b', 2), caller('src/z.ts', 'z', 'a', 3)],
      }),
    );
    expect(out.downstream.map((d) => [d.symbol, d.callers.length])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });

  it('keeps same-named symbols of two files as two groups', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('run', 1), sym('run', 1, 'src/other.ts')],
        callers: [
          caller('src/x.ts', 'x', 'run', 1),
          caller('src/y.ts', 'y', 'run', 2, { viaFile: 'src/other.ts' }),
        ],
      }),
    );
    expect(out.downstream).toHaveLength(2);
    expect(out.downstream.map((d) => d.file).sort()).toEqual(['src/helpers.ts', 'src/other.ts']);
  });

  it('drops a caller from the declaring file', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 2)],
        callers: [caller('src/helpers.ts', 'self', 'a', 9), caller('src/x.ts', 'x', 'a', 1)],
      }),
    );
    expect(out.downstream[0]?.callers).toEqual([{ name: 'x', file: 'src/x.ts', line: 1 }]);
  });

  it('collapses repeated calls of one function to the smallest line', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1)],
        callers: [caller('src/x.ts', 'x', 'a', 65), caller('src/x.ts', 'x', 'a', 34)],
      }),
    );
    expect(out.downstream[0]?.callers).toEqual([{ name: 'x', file: 'src/x.ts', line: 34 }]);
  });

  it('caps callers per symbol and reports the total before the cap', () => {
    const callers = Array.from({ length: 25 }, (_, i) => caller(`src/f${String(i).padStart(2, '0')}.ts`, 'fn', 'a', 1));
    const out = toBlastRadius(read({ changedSymbols: [sym('a', 25)], callers }));
    expect(out.downstream[0]?.callers).toHaveLength(20);
    expect(out.downstream[0]?.total_callers).toBe(25);
    expect(out.totals.callers).toBe(25);
  });
});

describe('toBlastRadius endpoints and cron', () => {
  const facts = {
    'src/routes.ts': { endpoints: ['GET /x', 'PUT /x'], crons: [] },
    'src/app.ts': { endpoints: ['GET /health'], crons: ['nightly'] },
    'src/other.ts': { endpoints: ['GET /other'], crons: [] },
  };

  it('attributes hop 1 and hop 2 endpoints only to the symbol they belong to', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1), sym('b', 1)],
        callers: [caller('src/routes.ts', 'h', 'a', 1), caller('src/other.ts', 'o', 'b', 1)],
        factsByFile: facts,
        importersByFile: { 'src/routes.ts': ['src/app.ts'] },
      }),
    );
    const a = out.downstream.find((d) => d.symbol === 'a');
    const b = out.downstream.find((d) => d.symbol === 'b');
    expect(a?.endpoints_affected).toEqual(['GET /health', 'GET /x', 'PUT /x']);
    expect(a?.crons_affected).toEqual(['nightly']);
    expect(b?.endpoints_affected).toEqual(['GET /other']);
    expect(b?.crons_affected).toEqual([]);
  });

  it('ignores hop 2 when bfsDepth is 1', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1)],
        callers: [caller('src/routes.ts', 'h', 'a', 1)],
        factsByFile: facts,
        importersByFile: { 'src/routes.ts': ['src/app.ts'] },
        limits: { maxCallersPerSymbol: 20, bfsDepth: 1 },
      }),
    );
    expect(out.downstream[0]?.endpoints_affected).toEqual(['GET /x', 'PUT /x']);
    expect(out.downstream[0]?.crons_affected).toEqual([]);
    expect(out.limits.bfs_depth).toBe(1);
  });
});

describe('toBlastRadius test files', () => {
  it('does not attribute endpoints of a hop 2 importer under a test directory', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1)],
        callers: [caller('src/routes.ts', 'h', 'a', 1)],
        factsByFile: {
          'src/routes.ts': { endpoints: ['GET /x'], crons: [] },
          'server/test/agents.it.test.ts': { endpoints: ['DELETE /agents/${agentId}'], crons: ['t'] },
        },
        importersByFile: { 'src/routes.ts': ['server/test/agents.it.test.ts'] },
      }),
    );
    expect(out.downstream[0]?.endpoints_affected).toEqual(['GET /x']);
    expect(out.downstream[0]?.crons_affected).toEqual([]);
    expect(out.totals).toMatchObject({ endpoints: 1, crons: 0 });
  });

  it('lists a test caller but does not attribute its endpoints', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 2)],
        callers: [caller('src/routes.test.ts', 't', 'a', 1), caller('src/real.ts', 'r', 'a', 2)],
        factsByFile: {
          'src/routes.test.ts': { endpoints: ['GET /fake'], crons: [] },
          'src/real.ts': { endpoints: ['GET /real'], crons: [] },
        },
      }),
    );
    expect(out.downstream[0]?.callers.map((c) => c.file)).toEqual(['src/real.ts', 'src/routes.test.ts']);
    expect(out.downstream[0]?.endpoints_affected).toEqual(['GET /real']);
    expect(out.totals.endpoints).toBe(1);
  });
});

describe('isTestPath', () => {
  it.each([
    ['server/test/x.it.test.ts', true],
    ['test/helpers/pg.ts', true],
    ['pkg/tests/a.ts', true],
    ['src/__tests__/a.ts', true],
    ['src/a.test.ts', true],
    ['src/a.spec.tsx', true],
    ['src/a.it.test.ts', true],
    ['src\\test\\a.ts', true],
    ['src/latest.ts', false],
    ['src/contest/x.ts', false],
    ['src/testing/a.ts', false],
    ['src/test.ts', false],
    ['src/routes.ts', false],
  ])('%s -> %s', (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });
});

describe('toBlastRadius ordering and totals', () => {
  it('orders groups by best caller rank, then total callers, and callers by rank, file, line', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('low', 1), sym('high', 1), sym('many', 3)],
        callers: [
          caller('src/a.ts', 'a', 'low', 1, { rank: 0.1 }),
          caller('src/b.ts', 'b', 'high', 1, { rank: 0.9 }),
          caller('src/c.ts', 'c', 'many', 5, { rank: 0.1 }),
          caller('src/c.ts', 'd', 'many', 2, { rank: 0.1 }),
          caller('src/a.ts', 'e', 'many', 7, { rank: 0.1 }),
        ],
      }),
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['high', 'many', 'low']);
    expect(out.downstream[1]?.callers.map((c) => `${c.file}:${c.line}`)).toEqual([
      'src/a.ts:7',
      'src/c.ts:2',
      'src/c.ts:5',
    ]);
  });

  it('keeps symbols without callers in changed_symbols only, sorted by file then name', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('z'), sym('a', 1), sym('m', 0, 'src/a.ts')],
        callers: [caller('src/x.ts', 'x', 'a', 1)],
      }),
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['a']);
    expect(out.changed_symbols.map((s) => `${s.file}:${s.name}`)).toEqual([
      'src/a.ts:m',
      'src/helpers.ts:a',
      'src/helpers.ts:z',
    ]);
  });

  it('computes totals and a summary from numbers, with distinct endpoints across groups', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1), sym('b', 2)],
        callers: [
          caller('src/routes.ts', 'h', 'a', 1),
          caller('src/routes.ts', 'h', 'b', 2),
          caller('src/x.ts', 'x', 'b', 3),
        ],
        factsByFile: { 'src/routes.ts': { endpoints: ['GET /x'], crons: ['job'] } },
      }),
    );
    expect(out.totals).toEqual({ symbols: 2, callers: 3, endpoints: 1, crons: 1 });
    expect(out.summary).toBe('2 changed symbols · 3 callers · 1 endpoint · 1 cron/jobs');
  });

  it('formats an all-zero summary and singular forms', () => {
    expect(formatBlastSummary({ symbols: 0, callers: 0, endpoints: 0, crons: 0 })).toBe(
      '0 changed symbols · 0 callers · 0 endpoints · 0 cron/jobs',
    );
    expect(formatBlastSummary({ symbols: 1, callers: 1, endpoints: 1, crons: 0 })).toBe(
      '1 changed symbol · 1 caller · 1 endpoint · 0 cron/jobs',
    );
  });
});

describe('toBlastRadius degraded state', () => {
  it('maps a full index to degraded false with the indexed sha', () => {
    const out = toBlastRadius(read({ indexedSha: 'abc1234', degraded: false }));
    expect(out).toMatchObject({ degraded: false, reason: null, indexed_sha: 'abc1234' });
    expect(out.limits).toEqual({ max_callers_per_symbol: 20, bfs_depth: 2 });
  });

  it('keeps the reason of a partial index and ignores a reason when not degraded', () => {
    expect(toBlastRadius(read({ degraded: true, reason: 'index_partial' }))).toMatchObject({
      degraded: true,
      reason: 'index_partial',
    });
    expect(toBlastRadius(read({ degraded: false, reason: 'index_partial' })).reason).toBeNull();
  });

  it('falls back to no_data when degraded without a reason, and to a null sha when empty', () => {
    const out = toBlastRadius(read({ degraded: true, indexedSha: '', source: 'scan' }));
    expect(out.reason).toBe('no_data');
    expect(out.indexed_sha).toBeNull();
  });

  it('returns a result that satisfies the BlastRadius contract', () => {
    const out = toBlastRadius(
      read({
        changedSymbols: [sym('a', 1)],
        callers: [caller('src/x.ts', 'x', 'a', 1)],
        factsByFile: { 'src/x.ts': { endpoints: ['GET /x'], crons: [] } },
        indexedSha: 'abc',
        degraded: true,
        reason: 'index_partial',
      }),
    );
    expect(BlastRadius.safeParse(out).success).toBe(true);
  });
});

describe('reachableFiles', () => {
  const importers = { 'a.ts': ['c.ts', 'b.ts'], 'b.ts': ['d.ts', 'a.ts'], 'c.ts': ['e.ts'] };

  it('returns only the start files at depth 1', () => {
    expect(reachableFiles(['a.ts', 'a.ts'], importers, 1)).toEqual(['a.ts']);
  });

  it('adds sorted importers per hop without repeats', () => {
    expect(reachableFiles(['a.ts'], importers, 2)).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(reachableFiles(['a.ts'], importers, 3)).toEqual(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']);
  });
});
