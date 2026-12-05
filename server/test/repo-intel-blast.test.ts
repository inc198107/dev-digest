import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { FullSymbolRow, ResolvedCallerRow } from '../src/modules/repo-intel/repository.js';
import type { IndexState, IndexStatus } from '../src/modules/repo-intel/types.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

/**
 * Hermetic tests for the M4 `getBlastRadius` facade: per-symbol cap (QUIRK A),
 * partial/failed/flag-off tagging (QUIRK B), declaring-file exclusion (QUIRK C),
 * the BFS_DEPTH import walk, scan-path facts and the empty-files short cut.
 * The private `repo` is replaced like in repo-intel-facade-degraded.test.ts.
 */

interface FakeRepo {
  getRepoBasics: ReturnType<typeof vi.fn>;
  tryGetIndexState: ReturnType<typeof vi.fn>;
  getSymbolRows: ReturnType<typeof vi.fn>;
  getResolvedCallers: ReturnType<typeof vi.fn>;
  getImporters: ReturnType<typeof vi.fn>;
  getFileFacts: ReturnType<typeof vi.fn>;
}

/**
 * Build an index state row.
 * @param status Index status.
 * @param extra Field overrides.
 * @returns A full `IndexState`.
 */
function state(status: IndexStatus, extra: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'r1',
    status,
    filesIndexed: 1,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'sha123',
    indexerVersion: 1,
    updatedAt: new Date(0),
    ...extra,
  };
}

/**
 * Build a symbol row.
 * @param path Declaring file.
 * @param name Symbol name.
 * @param line Start line.
 * @returns A `FullSymbolRow`.
 */
function sym(path: string, name: string, line = 1): FullSymbolRow {
  return { path, name, kind: 'function', line, endLine: line + 5, exported: true, signature: null };
}

/**
 * Build a resolved-caller row.
 * @param fromPath Caller file.
 * @param toSymbol Called symbol.
 * @param declFile Declaring file.
 * @param line Reference line.
 * @param rank Caller file rank.
 * @returns A `ResolvedCallerRow`.
 */
function caller(
  fromPath: string,
  toSymbol: string,
  declFile: string,
  line: number,
  rank: number,
): ResolvedCallerRow {
  return { fromPath, toSymbol, declFile, line, rank };
}

/**
 * Build a service with a fake repo and a stub container.
 * @param flag Value of `repoIntelEnabled`.
 * @param repo Overrides for the fake repository.
 * @param codeIndex Optional fake `codeIndex`.
 * @returns The service and its fake repo.
 */
function build(
  flag: boolean,
  repo: Partial<FakeRepo>,
  codeIndex: unknown = { symbols: async () => [], references: async () => [] },
): { svc: RepoIntelService; fake: FakeRepo } {
  const svc = new RepoIntelService({
    config: { repoIntelEnabled: flag },
    db: {} as never,
    codeIndex,
  } as never);
  const fake: FakeRepo = {
    getRepoBasics: vi.fn(async () => null),
    tryGetIndexState: vi.fn(async () => null),
    getSymbolRows: vi.fn(async () => []),
    getResolvedCallers: vi.fn(async () => []),
    getImporters: vi.fn(async () => []),
    getFileFacts: vi.fn(async () => []),
    ...repo,
  };
  (svc as unknown as { repo: FakeRepo }).repo = fake;
  return { svc, fake };
}

describe('getBlastRadius — persistent path', () => {
  it('(a) caps callers per symbol, not across the flat list', async () => {
    const a = Array.from({ length: 25 }, (_, i) => caller(`hi/${i}.ts`, 'A', 'src/a.ts', 10, 0.9));
    const b = Array.from({ length: 3 }, (_, i) => caller(`lo/${i}.ts`, 'B', 'src/a.ts', 10, 0.1));
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full')),
      getSymbolRows: vi.fn(async (_r: string, paths: string[]) =>
        paths.includes('src/a.ts') ? [sym('src/a.ts', 'A'), sym('src/a.ts', 'B', 20)] : [],
      ),
      getResolvedCallers: vi.fn(async () => [...a, ...b]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    const viaA = res.callers.filter((c) => c.viaSymbol === 'A');
    const viaB = res.callers.filter((c) => c.viaSymbol === 'B');
    expect(viaA).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(viaB).toHaveLength(3);
    const symA = res.changedSymbols.find((s) => s.name === 'A');
    const symB = res.changedSymbols.find((s) => s.name === 'B');
    expect(symA?.totalCallers).toBe(25);
    expect(symB?.totalCallers).toBe(3);
  });

  it('(b) skips a reference from a file that declares a same-named changed symbol', async () => {
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full')),
      getSymbolRows: vi.fn(async (_r: string, paths: string[]) =>
        paths.length === 2 ? [sym('src/a.ts', 'run'), sym('src/b.ts', 'run')] : [],
      ),
      getResolvedCallers: vi.fn(async () => [
        caller('src/b.ts', 'run', 'src/a.ts', 5, 0.5),
        caller('src/a.ts', 'run', 'src/a.ts', 7, 0.5),
        caller('src/c.ts', 'run', 'src/a.ts', 9, 0.4),
      ]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts', 'src/b.ts']);
    expect(res.callers.map((c) => c.file)).toEqual(['src/c.ts']);
    expect(res.callers[0]?.viaFile).toBe('src/a.ts');
  });

  it('(c) partial index → data + degraded:true + index_partial, source index', async () => {
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('partial')),
      getSymbolRows: vi.fn(async (_r: string, paths: string[]) =>
        paths.includes('src/a.ts') ? [sym('src/a.ts', 'A')] : [],
      ),
      getResolvedCallers: vi.fn(async () => [caller('src/x.ts', 'A', 'src/a.ts', 3, 0.2)]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('index_partial');
    expect(res.source).toBe('index');
    expect(res.callers).toHaveLength(1);
  });

  it('(d) full index → not degraded, indexedSha from state, limits {20, 2}', async () => {
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full', { lastIndexedSha: 'abc999' })),
      getSymbolRows: vi.fn(async () => [sym('src/a.ts', 'A')]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.degraded).toBeFalsy();
    expect(res.reason).toBeUndefined();
    expect(res.source).toBe('index');
    expect(res.indexedSha).toBe('abc999');
    expect(res.limits).toEqual({ maxCallersPerSymbol: 20, bfsDepth: 2 });
  });

  it('(f) walks reverse imports BFS_DEPTH - 1 times and returns step-2 files and facts', async () => {
    const { svc, fake } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full')),
      getSymbolRows: vi.fn(async (_r: string, paths: string[]) =>
        paths.includes('src/a.ts') ? [sym('src/a.ts', 'A')] : [],
      ),
      getResolvedCallers: vi.fn(async () => [caller('src/svc.ts', 'A', 'src/a.ts', 4, 0.5)]),
      getImporters: vi.fn(async () => [{ fromFile: 'src/routes.ts', toFile: 'src/svc.ts' }]),
      getFileFacts: vi.fn(async () => [
        { filePath: 'src/routes.ts', endpoints: ['GET /x'], crons: ['0 * * * *'] },
      ]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(fake.getImporters).toHaveBeenCalledTimes(BFS_DEPTH - 1);
    expect(res.importersByFile).toEqual({ 'src/svc.ts': ['src/routes.ts'] });
    expect(res.factsByFile?.['src/routes.ts']).toEqual({ endpoints: ['GET /x'], crons: ['0 * * * *'] });
    expect(res.impactedEndpoints).toEqual(['GET /x']);
    expect(fake.getFileFacts.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining(['src/svc.ts', 'src/routes.ts']),
    );
  });

  it('(h) two references of one function collapse to the minimal line', async () => {
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full')),
      getSymbolRows: vi.fn(async (_r: string, paths: string[]) =>
        paths.includes('src/a.ts')
          ? [sym('src/a.ts', 'A')]
          : [sym('src/x.ts', 'handler', 30)],
      ),
      getResolvedCallers: vi.fn(async () => [
        caller('src/x.ts', 'A', 'src/a.ts', 65, 0.3),
        caller('src/x.ts', 'A', 'src/a.ts', 34, 0.3),
      ]),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers).toHaveLength(1);
    expect(res.callers[0]?.line).toBe(34);
    expect(res.callers[0]?.symbol).toBe('handler');
  });

  it('(i) empty file list reads the index state only', async () => {
    const { svc, fake } = build(true, {
      tryGetIndexState: vi.fn(async () => state('partial')),
    });
    const res = await svc.getBlastRadius('r1', []);
    expect(fake.tryGetIndexState).toHaveBeenCalledTimes(1);
    expect(fake.getSymbolRows).not.toHaveBeenCalled();
    expect(fake.getResolvedCallers).not.toHaveBeenCalled();
    expect(res.changedSymbols).toEqual([]);
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('index_partial');
    expect(res.indexedSha).toBe('sha123');
  });

  it('degrades (never throws) when a persistent read fails', async () => {
    const { svc } = build(true, {
      tryGetIndexState: vi.fn(async () => state('full')),
      getSymbolRows: vi.fn(async () => {
        throw new Error('db down');
      }),
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.degraded).toBe(true);
    expect(res.source).toBe('scan');
  });
});

describe('getBlastRadius — scan fallback', () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'blast-scan-'));
    const files: Record<string, string> = {
      'src/api.ts':
        "app.get('/health', async () => 1);\nschedule('0 3 * * *', () => run());\nrun();\n",
    };
    for (const [rel, body] of Object.entries(files)) {
      await mkdir(dirname(join(dir, rel)), { recursive: true });
      await writeFile(join(dir, rel), body);
    }
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const codeIndex = {
    symbols: async () => [
      { path: 'src/lib.ts', name: 'run', kind: 'function', line: 1 },
      { path: 'src/api.ts', name: 'handler', kind: 'function', line: 1 },
    ],
    references: async (_ref: unknown, name: string) =>
      name === 'run'
        ? [
            { fromPath: 'src/api.ts', line: 3 },
            { fromPath: 'src/lib.ts', line: 9 },
          ]
        : [],
  };

  it('(e) failed index → scan with index_failed', async () => {
    const { svc } = build(
      true,
      {
        tryGetIndexState: vi.fn(async () => state('failed')),
        getRepoBasics: vi.fn(async () => ({
          id: 'r1',
          owner: 'o',
          name: 'n',
          defaultBranch: 'main',
          clonePath: dir,
        })),
      },
      codeIndex,
    );
    const res = await svc.getBlastRadius('r1', ['src/lib.ts']);
    expect(res.source).toBe('scan');
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('index_failed');
  });

  it('(e) flag off → scan with flag_off, without reading the index state', async () => {
    const { svc, fake } = build(false, {}, codeIndex);
    const res = await svc.getBlastRadius('r1', ['src/lib.ts']);
    expect(res.reason).toBe('flag_off');
    expect(res.source).toBe('scan');
    expect(fake.tryGetIndexState).not.toHaveBeenCalled();
  });

  it('(g) scan returns factsByFile with endpoint and cron, bfsDepth 1, per-symbol total', async () => {
    const { svc } = build(
      true,
      {
        tryGetIndexState: vi.fn(async () => null),
        getRepoBasics: vi.fn(async () => ({
          id: 'r1',
          owner: 'o',
          name: 'n',
          defaultBranch: 'main',
          clonePath: dir,
        })),
      },
      codeIndex,
    );
    const res = await svc.getBlastRadius('r1', ['src/lib.ts']);
    expect(res.reason).toBe('no_data');
    expect(res.limits).toEqual({ maxCallersPerSymbol: 20, bfsDepth: 1 });
    expect(res.importersByFile).toBeUndefined();
    expect(res.callers.map((c) => [c.file, c.viaFile, c.viaSymbol])).toEqual([
      ['src/api.ts', 'src/lib.ts', 'run'],
    ]);
    expect(res.changedSymbols.find((s) => s.name === 'run')?.totalCallers).toBe(1);
    const facts = res.factsByFile?.['src/api.ts'];
    expect(facts?.endpoints).toEqual(['GET /health']);
    expect(facts?.crons.length).toBeGreaterThan(0);
  });
});
