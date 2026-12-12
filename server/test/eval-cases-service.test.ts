import { describe, it, expect } from 'vitest';
import type { EvalCase, EvalExpectation } from '@devdigest/shared';
import { EvalCasesService } from '../src/modules/eval/application/cases-service.js';
import type {
  EvalCaseStore,
  EvalFindingSource,
  FindingForCase,
  NewEvalCase,
} from '../src/modules/eval/application/ports.js';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { AppError } from '../src/platform/errors.js';

const NOW = new Date('2026-01-15T10:00:00Z');
const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';

/**
 * @param over Fields of the finding context to override.
 * @returns A decided (accepted) finding at a.ts line 2 with a non-empty patch.
 */
function findingCtx(over: Partial<FindingForCase> = {}): FindingForCase {
  return {
    id: 'f1',
    agent_id: 'ag1',
    decision: 'accepted',
    finding: {
      file: 'a.ts',
      start_line: 2,
      end_line: 2,
      category: 'bug',
      severity: 'WARNING',
      title: 'Null `deref` here',
      rationale: 'x',
    },
    pr: { number: 7, repo_full_name: 'o/r', title: 'PR', body: '', head_sha: 'abc' },
    files: [{ path: 'a.ts', patch: PATCH }],
    ...over,
  };
}

/**
 * @param source Finding returned by the fake source (undefined = unknown).
 * @param opts Agent existence and a pre-existing case id.
 * @returns The service, the calls the fake store saw and the stored cases.
 */
function build(
  source: FindingForCase | undefined,
  opts: { agent?: boolean; existing?: string } = {},
) {
  const inserted: NewEvalCase[] = [];
  const stored = new Map<string, EvalCase>();
  const cases = {
    findIdBySourceFinding: async () => opts.existing,
    insert: async (row: NewEvalCase) => {
      inserted.push(row);
      const c = {
        id: 'c1',
        name: row.name,
        status: row.status,
        input_diff: row.inputDiff,
        expected_output: row.expectedOutput,
      } as unknown as EvalCase;
      stored.set('c1', c);
      return { case: c };
    },
    get: async (_ws: string, id: string) => stored.get(id),
    update: async (_ws: string, id: string, p: { name: string }) => {
      const c = { ...stored.get(id)!, name: p.name } as EvalCase;
      stored.set(id, c);
      return c;
    },
    delete: async (_ws: string, id: string) => stored.delete(id),
  } as unknown as EvalCaseStore;
  const findings: EvalFindingSource = { get: async () => source };
  const service = new EvalCasesService({
    cases,
    findings,
    agents: {
      get: async (_ws, id) =>
        opts.agent === false
          ? undefined
          : {
              id,
              name: 'A',
              version: 1,
              provider: 'openai',
              model: 'm',
              system_prompt: 's',
            },
      list: async () => [],
    },
    parseDiff: parseUnifiedDiff,
    now: () => NOW,
  });
  return { service, inserted, stored };
}

/**
 * @param p The promise expected to reject with an AppError.
 * @returns The AppError.
 */
async function appError(p: Promise<unknown>): Promise<AppError> {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error('expected rejection');
}

describe('EvalCasesService.createFromFinding', () => {
  it('SPEC-05 AC-4 AC-6 AC-11 an accepted finding becomes an active must_find case named by the title', async () => {
    const { service, inserted } = build(findingCtx());
    await service.createFromFinding('ws', 'f1');
    /** accepted finding gives an active must_find case owned by the agent, named like the finding */
    expect(inserted[0]).toMatchObject({
      type: 'must_find',
      status: 'active',
      name: 'Null `deref` here',
      agentId: 'ag1',
      sourceFindingId: 'f1',
      inputFiles: ['a.ts'],
    });
  });

  it('SPEC-05 AC-6 a dismissed finding becomes a draft must_not_flag case', async () => {
    const { service, inserted } = build(findingCtx({ decision: 'dismissed' }));
    await service.createFromFinding('ws', 'f1');
    /** dismissed finding gives a draft must_not_flag case */
    expect(inserted[0]).toMatchObject({ type: 'must_not_flag', status: 'draft' });
  });

  it('SPEC-05 AC-148 an undecided finding is refused with 422 and nothing is stored', async () => {
    const { service, inserted } = build(findingCtx({ decision: null }));
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** undecided finding answers 422 */
    expect(err.statusCode).toBe(422);
    /** no case is stored for an undecided finding */
    expect(inserted).toHaveLength(0);
  });

  it('SPEC-05 AC-149 a missing agent yields 404', async () => {
    const { service } = build(findingCtx(), { agent: false });
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** a review whose agent was deleted answers 404 */
    expect(err.statusCode).toBe(404);
  });

  it('SPEC-05 AC-149 a review without an agent yields 404', async () => {
    const { service } = build(findingCtx({ agent_id: null }));
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** a review with no agent answers 404 */
    expect(err.statusCode).toBe(404);
  });

  it('SPEC-05 AC-138 an unknown or foreign finding yields 404', async () => {
    const { service } = build(undefined);
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** the source returns nothing for foreign findings, so the route answers 404 */
    expect(err.statusCode).toBe(404);
  });

  it('SPEC-05 AC-14 an existing case yields 409 with details.case_id', async () => {
    const { service } = build(findingCtx(), { existing: 'c9' });
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** a duplicate create answers 409 and names the existing case */
    expect(err).toMatchObject({ statusCode: 409, details: { case_id: 'c9' } });
  });

  it('SPEC-05 AC-12 an empty stored diff yields 422', async () => {
    const { service, inserted } = build(findingCtx({ files: [{ path: 'a.ts', patch: '' }] }));
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** a PR without patches cannot be frozen */
    expect(err.statusCode).toBe(422);
    /** nothing is stored */
    expect(inserted).toHaveLength(0);
  });

  it('SPEC-05 AC-13 a location outside the hunks yields 422', async () => {
    const ctx = findingCtx();
    ctx.finding = { ...ctx.finding, start_line: 90, end_line: 91 };
    const { service } = build(ctx);
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** a finding outside the diff cannot seed a case */
    expect(err.statusCode).toBe(422);
  });

  it('SPEC-05 AC-148 D28 undecided is checked before the agent and the conflict', async () => {
    const { service } = build(findingCtx({ decision: null }), { agent: false, existing: 'c9' });
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** the undecided check (422) runs before the agent (404) and conflict (409) checks */
    expect(err.statusCode).toBe(422);
  });

  it('SPEC-05 AC-14 D28 a missing agent is reported before a conflict', async () => {
    const { service } = build(findingCtx(), { agent: false, existing: 'c9' });
    const err = await appError(service.createFromFinding('ws', 'f1'));
    /** agent 404 wins over conflict 409 */
    expect(err.statusCode).toBe(404);
  });
});

describe('EvalCasesService.update', () => {
  const expectation: EvalExpectation = {
    file: 'a.ts',
    start_line: 2,
    end_line: 2,
    category: 'bug',
    must_mention: ['x'],
  };

  it('SPEC-05 AC-46 a blank name is refused', async () => {
    const { service } = build(findingCtx());
    await service.createFromFinding('ws', 'f1');
    const err = await appError(
      service.update('ws', 'c1', { name: '  ', notes: null, expected_output: [expectation] }),
    );
    /** blank name answers 422 with the documented message */
    expect(err).toMatchObject({ statusCode: 422, message: 'Case name must not be empty' });
  });

  it('SPEC-05 AC-45 an expectation outside the diff is refused naming its position', async () => {
    const { service } = build(findingCtx());
    await service.createFromFinding('ws', 'f1');
    const err = await appError(
      service.update('ws', 'c1', {
        name: 'n',
        notes: null,
        expected_output: [expectation, { ...expectation, start_line: 50, end_line: 50 }],
      }),
    );
    /** the message names Expectation 2 */
    expect(err.message).toContain('Expectation 2');
  });
});
