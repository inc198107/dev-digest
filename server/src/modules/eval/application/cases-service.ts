import type { EvalCase, EvalCaseInput, EvalCaseSummary } from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../../platform/errors.js';
import { assembleCaseDiff, firstExpectationOutsideDiff } from '../domain/diff.js';
import { caseKindFor, expectationFromFinding, parseExpectations } from '../domain/expectations.js';
import type {
  Clock,
  EvalAgentDirectory,
  EvalCaseStore,
  EvalDiffParser,
  EvalFindingSource,
} from './ports.js';

/** Narrow dependencies of {@link EvalCasesService}. */
export interface EvalCasesServiceDeps {
  cases: EvalCaseStore;
  findings: EvalFindingSource;
  agents: EvalAgentDirectory;
  parseDiff: EvalDiffParser;
  now: Clock;
}

/**
 * Use cases of eval cases: create from a decided finding, list, read, edit, confirm and delete
 * (SPEC-05 S-cases). Every method is scoped by workspace.
 */
export class EvalCasesService {
  /**
   * @param deps Ports the service reads and writes through.
   */
  constructor(private readonly deps: EvalCasesServiceDeps) {}

  /**
   * Create a case from a decided finding, checks in the order of plan D28.
   *
   * @param ws Workspace id.
   * @param findingId Source finding id.
   * @returns The stored case.
   * @throws NotFoundError when the finding or its review's agent is missing (AC-138, AC-149).
   * @throws ValidationError when the finding is undecided, the diff is empty or the finding's
   *   location is outside it (AC-148, AC-12, AC-13).
   * @throws ConflictError with `details.case_id` when the finding already has a case (AC-14).
   */
  async createFromFinding(ws: string, findingId: string): Promise<EvalCase> {
    const src = await this.deps.findings.get(ws, findingId);
    if (!src) throw new NotFoundError('Finding not found');
    if (!src.decision) {
      throw new ValidationError('Accept or dismiss the finding before creating an eval case');
    }
    const agent = src.agent_id ? await this.deps.agents.get(ws, src.agent_id) : undefined;
    if (!agent) throw new NotFoundError('Agent not found');
    const existing = await this.deps.cases.findIdBySourceFinding(ws, findingId);
    if (existing) throw new ConflictError('Eval case already exists', { case_id: existing });
    const inputDiff = assembleCaseDiff(src.files);
    if (inputDiff === '') {
      throw new ValidationError('The pull request has no stored diff to freeze into a case');
    }
    const expectation = expectationFromFinding(src.finding);
    if (firstExpectationOutsideDiff(this.deps.parseDiff(inputDiff), [expectation]) !== null) {
      throw new ValidationError('The finding location is outside the stored diff');
    }
    const kind = caseKindFor(src.decision);
    const result = await this.deps.cases.insert({
      workspaceId: ws,
      agentId: agent.id,
      type: kind.type,
      status: kind.status,
      name: src.finding.title,
      notes: null,
      inputDiff,
      inputFiles: src.files.filter((f) => f.patch).map((f) => f.path),
      inputMeta: { ...src.pr, body: src.pr.body ?? '' },
      expectedOutput: [expectation],
      sourceFindingId: findingId,
      now: this.deps.now(),
    });
    if ('conflict' in result) {
      throw new ConflictError('Eval case already exists', { case_id: result.conflict });
    }
    return result.case;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns The agent's case summaries.
   * @throws NotFoundError when the agent is unknown or belongs to another workspace.
   */
  async list(ws: string, agentId: string): Promise<EvalCaseSummary[]> {
    const agent = await this.deps.agents.get(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return this.deps.cases.listByAgent(ws, agentId);
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @returns The case.
   * @throws NotFoundError when it does not exist in the workspace.
   */
  async get(ws: string, id: string): Promise<EvalCase> {
    const found = await this.deps.cases.get(ws, id);
    if (!found) throw new NotFoundError('Eval case not found');
    return found;
  }

  /**
   * Edit name, notes and expectations. The type and the frozen input never change.
   *
   * @param ws Workspace id.
   * @param id Case id.
   * @param body The edit payload; expectations are validated here (plan D15).
   * @returns The updated case.
   * @throws NotFoundError when the case is missing.
   * @throws ValidationError for an empty name, a malformed expectation or one outside the diff
   *   (AC-46, AC-44, AC-45).
   */
  async update(ws: string, id: string, body: EvalCaseInput): Promise<EvalCase> {
    const current = await this.get(ws, id);
    const name = body.name.trim();
    if (name === '') throw new ValidationError('Case name must not be empty');
    const parsed = parseExpectations(body.expected_output);
    if (!parsed.ok) throw new ValidationError(parsed.message);
    this.assertInsideDiff(current.input_diff, parsed.value);
    const updated = await this.deps.cases.update(ws, id, {
      name,
      notes: body.notes,
      expected_output: parsed.value,
      updatedAt: this.deps.now(),
    });
    if (!updated) throw new NotFoundError('Eval case not found');
    return updated;
  }

  /**
   * Turn a draft into an active case after the same content check as an edit (AC-49). An
   * already active case is returned unchanged (plan D16).
   *
   * @param ws Workspace id.
   * @param id Case id.
   * @returns The active case.
   * @throws NotFoundError when the case is missing.
   * @throws ValidationError when the stored content no longer passes the check.
   */
  async confirm(ws: string, id: string): Promise<EvalCase> {
    const current = await this.get(ws, id);
    if (current.status === 'active') return current;
    if (current.name.trim() === '') throw new ValidationError('Case name must not be empty');
    const parsed = parseExpectations(current.expected_output);
    if (!parsed.ok) throw new ValidationError(parsed.message);
    this.assertInsideDiff(current.input_diff, parsed.value);
    const confirmed = await this.deps.cases.confirm(ws, id, this.deps.now());
    if (!confirmed) throw new NotFoundError('Eval case not found');
    return confirmed;
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @returns Resolves once the case is deleted.
   * @throws NotFoundError when it does not exist in the workspace (AC-18, AC-29).
   */
  async delete(ws: string, id: string): Promise<void> {
    const removed = await this.deps.cases.delete(ws, id);
    if (!removed) throw new NotFoundError('Eval case not found');
  }

  /**
   * @param diffText The frozen diff text.
   * @param expectations Expectations to check.
   * @throws ValidationError naming the first expectation outside the diff (AC-45).
   */
  private assertInsideDiff(
    diffText: string,
    expectations: Parameters<typeof firstExpectationOutsideDiff>[1],
  ): void {
    const at = firstExpectationOutsideDiff(this.deps.parseDiff(diffText), expectations);
    if (at !== null) {
      throw new ValidationError(`Expectation ${at}: location is outside the frozen diff`);
    }
  }
}
