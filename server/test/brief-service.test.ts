import { describe, expect, it } from 'vitest';
import type { BlastRadius, LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { BriefService, type BriefServiceDeps } from '../src/modules/brief/service.js';
import type { BriefStoredIntent, StoredBrief } from '../src/modules/brief/ports.js';
import { ConfigError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';

const WS = 'ws-1';
const PR = '11111111-1111-4111-8111-111111111111';
const HEAD = 'abc123';
const SECRET_BODY = 'PR-BODY-SECRET-TEXT';
const SECRET_TITLE = 'PR-TITLE-SECRET-TEXT';
const SECRET_SPEC = 'SPEC-SECRET-TEXT';
const SECRET_MODEL_OUT = 'MODEL-SUMMARY-SECRET';

interface LogLine {
  level: 'info' | 'warn';
  obj: Record<string, unknown>;
  msg?: string;
}

/**
 * @returns A context whose logger records every line.
 */
function makeCtx(): { ctx: { log: { info: (o: unknown, m?: string) => void; warn: (o: unknown, m?: string) => void } }; lines: LogLine[] } {
  const lines: LogLine[] = [];
  return {
    lines,
    ctx: {
      log: {
        info: (obj, msg) => void lines.push({ level: 'info', obj: obj as Record<string, unknown>, msg }),
        warn: (obj, msg) => void lines.push({ level: 'warn', obj: obj as Record<string, unknown>, msg }),
      },
    },
  };
}

const goodOutput = {
  summary: SECRET_MODEL_OUT,
  risks: [
    { kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: ['src/a.ts:3-5', 'not/in/pr.ts'] },
    { kind: 'perf', title: 't2', explanation: 'e2', severity: 'low', file_refs: ['not/in/pr.ts'] },
  ],
  review_focus: [
    { file: 'src/a.ts', line: 4, reason: 'r' },
    { file: 'outside.ts', line: 1, reason: 'r' },
  ],
};

/**
 * @param opts Behaviour of the fake model.
 * @returns A fake provider that counts calls.
 */
function makeLlm(opts: { fail?: Error; delay?: Promise<void> } = {}): LLMProvider & {
  calls: StructuredRequest<unknown>[];
} {
  const calls: StructuredRequest<unknown>[] = [];
  return {
    id: 'openrouter',
    calls,
    listModels: async () => [],
    complete: async () => {
      throw new Error('unused');
    },
    embed: async () => [],
    completeStructured: async <T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
      calls.push(req as StructuredRequest<unknown>);
      if (opts.delay) await opts.delay;
      if (opts.fail) throw opts.fail;
      return {
        data: goodOutput as unknown as T,
        model: 'resolved/model',
        tokensIn: 100,
        tokensOut: 20,
        costUsd: 0.001,
        raw: '',
        attempts: 1,
      };
    },
  };
}

const emptyBlast: BlastRadius = {
  changed_symbols: [],
  downstream: [],
  summary: 'none',
  totals: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: null,
  limits: { max_callers_per_symbol: 10, bfs_depth: 2 },
};

/**
 * @param over Per-test overrides of the dependencies.
 * @returns The service, its fakes and counters.
 */
function setup(over: Partial<BriefServiceDeps> & { llm?: ReturnType<typeof makeLlm>; head?: () => string } = {}) {
  const llm = over.llm ?? makeLlm();
  let stored: { kind: 'ok'; record: StoredBrief } | { kind: 'corrupt' } | undefined;
  const counters = { replace: 0, modelResolves: 0, intentGets: 0, headReads: 0 };
  let currentHead = HEAD;
  const deps: BriefServiceDeps = {
    pulls: {
      getPull: async (ws, id) =>
        ws === WS && id === PR
          ? { id: PR, repoId: 'repo-1', number: 7, title: SECRET_TITLE, body: SECRET_BODY, headSha: currentHead }
          : undefined,
      getFiles: async () => [
        { path: 'src/a.ts', additions: 3, deletions: 1, patch: '@@ -1,2 +1,3 @@\n+x' },
        { path: 'src/b.ts', additions: 1, deletions: 0, patch: null },
      ],
      currentHeadSha: async () => {
        counters.headReads += 1;
        return currentHead;
      },
    },
    intent: {
      get: async () => {
        counters.intentGets += 1;
        return undefined;
      },
    },
    blast: { get: async () => emptyBlast },
    roleOf: () => 'core',
    specs: { collect: async () => ({ documents: [{ path: 'specs/s.md', text: SECRET_SPEC }], skipped: [] }) },
    store: {
      get: async () => stored,
      replace: async (_ws, _id, rec) => {
        counters.replace += 1;
        stored = { kind: 'ok', record: rec };
      },
    },
    model: async () => {
      counters.modelResolves += 1;
      return { llm, model: 'cfg/model' };
    },
    tokens: { count: (text) => Math.ceil(text.length / 4) },
    now: () => new Date('2026-12-05T10:00:00.000Z'),
    ...over,
  };
  return {
    service: new BriefService(deps),
    llm,
    counters,
    setStored: (s: typeof stored) => {
      stored = s;
    },
    setHead: (h: string) => {
      currentHead = h;
    },
  };
}

describe('BriefService.generate', () => {
  it('makes exactly one model request with maxRetries 0 and the resolver model (AC-15, AC-16)', async () => {
    const t = setup();
    const { ctx } = makeCtx();
    const rec = await t.service.generate(WS, PR, ctx);
    expect(t.llm.calls).toHaveLength(1);
    expect(t.llm.calls[0]?.model).toBe('cfg/model');
    expect(t.llm.calls[0]?.maxRetries).toBe(0);
    expect(t.llm.calls[0]?.maxTokens).toBeUndefined();
    expect(rec.stale).toBe(false);
    expect(rec.brief.risks.risks).toHaveLength(1);
    expect(rec.dropped).toEqual({ risks: 1, review_focus: 1 });
  });

  it('shares one generation between parallel calls (AC-18)', async () => {
    let release!: () => void;
    const delay = new Promise<void>((r) => {
      release = r;
    });
    const t = setup({ llm: makeLlm({ delay }) });
    const { ctx } = makeCtx();
    const a = t.service.generate(WS, PR, ctx);
    const b = t.service.generate(WS, PR, ctx);
    expect(a).toBe(b);
    await new Promise((r) => setTimeout(r, 0));
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toEqual(rb);
    expect(t.llm.calls).toHaveLength(1);
    expect(t.counters.replace).toBe(1);
  });

  it('reports generating while a generation runs (AC-54, AC-13)', async () => {
    let release!: () => void;
    const delay = new Promise<void>((r) => {
      release = r;
    });
    const t = setup({ llm: makeLlm({ delay }) });
    const { ctx } = makeCtx();
    const p = t.service.generate(WS, PR, ctx);
    await new Promise((r) => setTimeout(r, 0));
    expect((await t.service.get(WS, PR, ctx)).generating).toBe(true);
    release();
    await p;
    expect((await t.service.get(WS, PR, ctx)).generating).toBe(false);
  });

  it('answers 502 and keeps the stored brief when the model fails or times out (AC-20..22)', async () => {
    const t = setup({ llm: makeLlm({ fail: new Error('socket hang up with secret') }) });
    const { ctx, lines } = makeCtx();
    const err = await t.service.generate(WS, PR, ctx).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as ExternalServiceError).statusCode).toBe(502);
    expect((err as Error).message).not.toContain('secret');
    expect(t.counters.replace).toBe(0);
    expect(lines.find((l) => l.level === 'info')?.obj.outcome).toBe('model_error');
  });

  it('answers 502 when the output does not match the schema (AC-21)', async () => {
    const llm = makeLlm();
    const bad: LLMProvider = {
      ...llm,
      completeStructured: async <T>(): Promise<StructuredResult<T>> => ({
        data: { nope: true } as unknown as T,
        model: 'm',
        tokensIn: 1,
        tokensOut: 1,
        costUsd: null,
        raw: '',
        attempts: 1,
      }),
    };
    const t = setup({ model: async () => ({ llm: bad, model: 'm' }) });
    const { ctx } = makeCtx();
    await expect(t.service.generate(WS, PR, ctx)).rejects.toBeInstanceOf(ExternalServiceError);
    expect(t.counters.replace).toBe(0);
  });

  it('makes no model request when the resolver throws ConfigError (AC-23)', async () => {
    const llm = makeLlm();
    const t = setup({
      llm,
      model: async () => {
        throw new ConfigError('OPENROUTER_API_KEY is not configured');
      },
    });
    const { ctx, lines } = makeCtx();
    await expect(t.service.generate(WS, PR, ctx)).rejects.toBeInstanceOf(ConfigError);
    expect(llm.calls).toHaveLength(0);
    const line = lines.find((l) => l.level === 'info');
    expect(line?.obj.outcome).toBe('config_error');
    expect(line?.obj.requests).toBe(0);
  });

  it('reads the intent only from the store port and never computes it (AC-17)', async () => {
    const t = setup();
    const { ctx } = makeCtx();
    const rec = await t.service.generate(WS, PR, ctx);
    expect(t.counters.intentGets).toBe(1);
    expect(rec.missing).toContain('Intent: not computed for this PR');
    expect(rec.brief.intent).toBeNull();
  });

  it('records an older-commit note for an intent of another head (AC-39)', async () => {
    const stored: BriefStoredIntent = {
      intent: 'do x',
      in_scope: [],
      out_of_scope: [],
      sources: [],
      head_sha: 'old',
    };
    const t = setup({ intent: { get: async () => stored } });
    const { ctx } = makeCtx();
    const rec = await t.service.generate(WS, PR, ctx);
    expect(rec.missing).toContain('Intent: computed for an older commit');
    expect(rec.brief.intent).toEqual({ intent: 'do x', in_scope: [], out_of_scope: [] });
  });

  it('notes an unavailable blast map and only allows PR files (AC-39, AC-44)', async () => {
    const t = setup({
      blast: {
        get: async () => {
          throw new Error('index down');
        },
      },
    });
    const { ctx } = makeCtx();
    const rec = await t.service.generate(WS, PR, ctx);
    expect(rec.missing).toContain('Blast radius: unavailable');
    expect(rec.brief.blast).toBeNull();
    expect(rec.brief.risks.risks[0]?.file_refs).toEqual(['src/a.ts:3-5']);
  });

  it('allows files that only the blast map mentions (AC-44)', async () => {
    const blast: BlastRadius = {
      ...emptyBlast,
      downstream: [
        {
          symbol: 's',
          file: 'src/a.ts',
          callers: [{ name: 'c', file: 'not/in/pr.ts', line: 2 }],
          total_callers: 1,
          endpoints_affected: [],
          crons_affected: [],
        },
      ],
    };
    const t = setup({ blast: { get: async () => blast } });
    const { ctx } = makeCtx();
    const rec = await t.service.generate(WS, PR, ctx);
    expect(rec.brief.risks.risks).toHaveLength(2);
    expect(rec.dropped.risks).toBe(0);
  });

  it('has no GitHub port: the pull source offers only DB reads (AC-27)', () => {
    const t = setup();
    expect(Object.keys((t.service as unknown as { deps: BriefServiceDeps }).deps.pulls).sort()).toEqual([
      'currentHeadSha',
      'getFiles',
      'getPull',
    ]);
  });

  it('writes one log line with no PR, spec or model text (AC-100)', async () => {
    const t = setup();
    const { ctx, lines } = makeCtx();
    await t.service.generate(WS, PR, ctx);
    const infos = lines.filter((l) => l.level === 'info' && l.obj.call === 'risk-brief');
    expect(infos).toHaveLength(1);
    const obj = infos[0]!.obj;
    expect(obj).toMatchObject({
      call: 'risk-brief',
      provider: 'openrouter',
      model: 'cfg/model',
      tokens_in: 100,
      tokens_out: 20,
      requests: 1,
      dropped: { risks: 1, review_focus: 1 },
      outcome: 'ok',
      duration_ms: 0,
    });
    expect(typeof obj.prompt_tokens).toBe('number');
    expect(Array.isArray(obj.parts)).toBe(true);
    const text = JSON.stringify(obj);
    for (const s of [SECRET_BODY, SECRET_TITLE, SECRET_SPEC, SECRET_MODEL_OUT]) expect(text).not.toContain(s);
  });

  it('stores the head SHA read at the start and computes stale from the re-read head (AC-51, D22)', async () => {
    const { ctx } = makeCtx();
    const t2 = setup();
    const llm2 = makeLlm({ delay: Promise.resolve() });
    const deps2 = (t2.service as unknown as { deps: BriefServiceDeps }).deps;
    const origCount = deps2.tokens.count;
    deps2.tokens = {
      count: (text) => {
        t2.setHead('newer');
        return origCount(text);
      },
    };
    deps2.model = async () => ({ llm: llm2, model: 'm' });
    const rec2 = await t2.service.generate(WS, PR, ctx);
    expect(rec2.head_sha).toBe(HEAD);
    expect(rec2.stale).toBe(true);
  });

  it('answers 404 for an unknown PR (AC-24)', async () => {
    const t = setup();
    const { ctx, lines } = makeCtx();
    await expect(t.service.generate(WS, 'other', ctx)).rejects.toBeInstanceOf(NotFoundError);
    expect(lines.find((l) => l.level === 'info')?.obj.outcome).toBe('not_found');
    await expect(t.service.get(WS, 'other', ctx)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('BriefService.get', () => {
  it('returns null and warns for a corrupt stored row (AC-57)', async () => {
    const t = setup();
    t.setStored({ kind: 'corrupt' });
    const { ctx, lines } = makeCtx();
    const state = await t.service.get(WS, PR, ctx);
    expect(state).toEqual({ brief: null, generating: false });
    expect(lines.some((l) => l.level === 'warn')).toBe(true);
  });

  it('sets stale exactly when the stored head differs from the current one, with no model request (AC-55, AC-52)', async () => {
    const t = setup();
    const { ctx } = makeCtx();
    await t.service.generate(WS, PR, ctx);
    const calls = t.llm.calls.length;
    expect((await t.service.get(WS, PR, ctx)).brief?.stale).toBe(false);
    t.setHead('changed');
    expect((await t.service.get(WS, PR, ctx)).brief?.stale).toBe(true);
    expect(t.llm.calls).toHaveLength(calls);
    expect(t.counters.modelResolves).toBe(1);
  });

  it('returns no brief when nothing is stored', async () => {
    const t = setup();
    const { ctx } = makeCtx();
    expect(await t.service.get(WS, PR, ctx)).toEqual({ brief: null, generating: false });
  });
});
