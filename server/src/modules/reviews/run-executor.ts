import type { Container } from '../../platform/container.js';
import type { Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest, countBlockers } from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import * as schema from '../../db/schema.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow } from './repository.js';
import { REVIEW_STRATEGY } from './constants.js';
import { taskLine } from './helpers.js';
import { loadDiff } from './diff-loader.js';
import { MAX_PARALLEL_AGENTS } from './domain/run-request.js';
import { ReviewRunQueue, runWithLimit } from './application/run-queue.js';
import type { SkillBlock } from '../skills/types.js';
import type { RunProjectContext } from '../project-context/types.js';

/** The intent as the review run consumes it (derived from the container port; no cross-module import). */
type IntentForReview = NonNullable<Awaited<ReturnType<Container['intentForReview']>>>;

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService; behaviour unchanged). Loads the diff + intent once, then
 * map-reduces each agent, streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  private readonly queue: ReviewRunQueue;

  /**
   * @param container Composition root; only its ports are used.
   * @param repo The review repository.
   * @param agents The agents repository.
   * @param queue The process-wide run queue; defaults to `container.reviewRunQueue`, then to a
   *   private one (a hermetic test container may not have the getter).
   */
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
    queue?: ReviewRunQueue,
  ) {
    this.queue = queue ?? container.reviewRunQueue ?? new ReviewRunQueue();
  }

  /**
   * Whether a run was cancelled: the bus flag, or the queue's own flag that survives
   * `RunBus.complete` (SPEC-06 D5).
   * @param runId The run to check.
   * @returns True when the run must stop or must not start.
   */
  private isCancelled(runId: string): boolean {
    return this.container.runBus.isCancelled(runId) || this.queue.isCancelled(runId);
  }

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then runs the agents through a pool of at most
   * `MAX_PARALLEL_AGENTS` in request order (SPEC-06 AC-18, AC-19), streaming events over the
   * runBus and persisting each review. Per-agent failures are isolated.
   * @param opts.multiAgentRunId The parent multi-agent run; its `completed_at` is stamped once
   *   the last run of it is terminal (AC-27).
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: { agent: AgentRow; runId: string }[],
    logger?: Logger,
    opts: { multiAgentRunId?: string | null } = {},
  ): Promise<void> {
    const multiAgentRunId = opts.multiAgentRunId ?? null;
    this.queue.enqueue(jobs.map((j) => j.runId));
    try {
      await this.executeQueued(workspaceId, pull, repo, jobs, multiAgentRunId, logger);
    } finally {
      for (const { runId } of jobs) this.queue.settle(runId);
    }
  }

  /**
   * Stamps the multi-agent run's `completed_at` when none of its runs is still running (AC-27).
   * Never throws.
   * @param workspaceId Tenant scope.
   * @param multiAgentRunId The parent run, or null for a single-agent request.
   */
  private async completeParent(workspaceId: string, multiAgentRunId: string | null): Promise<void> {
    if (!multiAgentRunId) return;
    await this.repo.completeMultiAgentRunIfDone(workspaceId, multiAgentRunId).catch(() => undefined);
  }

  /**
   * Persists the end of a run that was cancelled while it still waited for a slot: the model is
   * never called (AC-23). The trace keeps the run's log, the status stays `cancelled`.
   * @param pull The pull request under review.
   * @param agent The agent of the run.
   * @param runId The cancelled run.
   * @param parentLog The fanned-out batch logger.
   */
  private async finishCancelledBeforeStart(
    pull: PullRow,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
  ): Promise<void> {
    parentLog.forRun(runId, { agent: agent.name }).info('Cancelled before start');
    await this.repo
      .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
      .catch(() => undefined);
    await this.repo
      .completeAgentRun(runId, {
        status: 'cancelled',
        durationMs: 0,
        tokensIn: 0,
        tokensOut: 0,
        findingsCount: 0,
        grounding: '0/0 passed',
        error: 'Cancelled by user',
      })
      .catch(() => undefined);
    this.container.runBus.complete(runId);
  }

  /** The body of {@link executeRuns}: the runs are already registered with the queue. */
  private async executeQueued(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: { agent: AgentRow; runId: string }[],
    multiAgentRunId: string | null,
    logger?: Logger,
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    /**
     * The trace is saved BEFORE the status turns terminal: a reader that waits for a terminal
     * status (UI poll, tests) must find the trace already there.
     */
    const failAll = async (msg: string) => {
      for (const { runId, agent } of jobs) {
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
      await this.completeParent(workspaceId, multiAgentRunId);
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
        kind: 'tool',
      });
    } catch (err) {
      runLog.error(`Failed to load PR diff: ${(err as Error).message}`);
      await failAll(`Failed to load PR diff: ${(err as Error).message}`);
      return;
    }
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    /**
     * Identifies this review batch in the prompt-composition log lines (the classifier's and
     * every agent's), so they can be joined: the first run id of the batch.
     */
    const correlationId = jobs[0]?.runId ?? pull.id;

    /**
     * PR intent, resolved ONCE for the whole batch (best-effort: null on any failure). It never
     * fails or changes the status of a run; the Live Log gets metadata only, never the text.
     */
    const intent = await this.resolveIntent(workspaceId, pull, correlationId, runLog, logger);

    await runWithLimit(jobs, MAX_PARALLEL_AGENTS, async ({ agent, runId }) => {
      const agentStart = Date.now();
      try {
        if (this.isCancelled(runId)) {
          await this.finishCancelledBeforeStart(pull, agent, runId, runLog);
          return;
        }
        this.queue.start(runId);
        logger?.info(
          { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
          `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
        );
        try {
          const outcome = await this.runOneAgent(
            workspaceId,
            pull,
            repo,
            diff,
            agent,
            runId,
            runLog,
            intent?.intent,
            correlationId,
          );
          logger?.info(
            {
              runId,
              agent: agent.name,
              findings: outcome.findings.length,
              grounding: outcome.grounding,
              durationMs: Date.now() - agentStart,
            },
            `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
          );
        } catch (err) {
          /**
           * runOneAgent already persisted the failure/cancel (status + error + trace) and
           * completed the bus; here we only log at the run level.
           */
          const cancelled = err instanceof RunCancelledError;
          logger?.[cancelled ? 'info' : 'error'](
            { runId, agent: agent.name, err: (err as Error).message, durationMs: Date.now() - agentStart },
            `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
          );
        }
      } finally {
        this.queue.settle(runId);
        await this.completeParent(workspaceId, multiAgentRunId);
      }
    });
  }

  /**
   * Resolve the PR intent for the batch through the container port. Never throws.
   * @param workspaceId Tenant scope.
   * @param pull The pull request under review.
   * @param correlationId Id that joins the batch's prompt-composition log lines.
   * @param runLog The fanned-out batch logger.
   * @param logger Optional stdout logger handed to the intent service.
   * @returns The intent, or null when it is unavailable.
   */
  private async resolveIntent(
    workspaceId: string,
    pull: PullRow,
    correlationId: string,
    runLog: RunLogger,
    logger?: Logger,
  ): Promise<IntentForReview | null> {
    const noop = () => undefined;
    const log = logger ?? { info: noop, warn: noop, error: noop, debug: noop };
    let intent: IntentForReview | null = null;
    try {
      intent = await runLog.step(
        'Resolving PR intent',
        () => this.container.intentForReview(workspaceId, pull.id, { correlationId, log }),
        { kind: 'tool' },
      );
    } catch {
      intent = null;
    }
    if (!intent) {
      runLog.info('Intent unavailable — reviewing without it');
      return null;
    }
    const { record } = intent;
    runLog.info(
      `PR intent ready: model ${record.model ?? 'unknown'}, confidence ${record.confidence}, ` +
        `${record.sources.length} source(s)`,
    );
    return intent;
  }

  /**
   * Execute a single agent's review against a PR, streaming progress.
   * @param intent The batch's PR intent, passed to the prompt when present.
   * @param correlationId Id shared with the classifier's prompt-composition line.
   */
  private async runOneAgent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    intent: IntentForReview['intent'] | undefined,
    correlationId: string,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      /** Skills Lab: the agent's enabled linked skills, in link order, one prompt block each. */
      const skillBlocks = await this.loadSkills(workspaceId, agent.id, runLog);

      /** Project context: collected once at run start, injected whether or not repo intel is on. */
      const projectContext = await this.loadProjectContext(workspaceId, agent.id, pull.repoId, runLog);
      const docs = projectContext.documents;

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        /** PR intent resolved once per batch; the prompt omits the section when absent. */
        ...(intent ? { intent } : {}),
        /** Skill blocks go under `## Skills / rules` (user message); omitted when none. */
        ...(skillBlocks.length > 0 ? { skills: skillBlocks.map((b) => b.text) } : {}),
        /**
         * Project context documents, already grouped by folder (SPEC-03); the engine renders them
         * in this order. The section is omitted when none.
         */
        ...(docs.length > 0
          ? { specs: docs.map((d) => ({ path: d.path, text: d.text, group: { type: d.type, heading: d.heading } })) }
          : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      /**
       * A cancel that arrives while the model call is in flight is only seen here: nothing of
       * this run is saved, the spent tokens are lost (SPEC-06 D5).
       */
      if (this.isCancelled(runId)) throw new RunCancelledError();
      const { tokensIn, tokensOut, costUsd, grounding } = outcome;

      /** Prompt composition: metadata only (names, sizes, estimates); never prompt text. */
      const sections = outcome.assembly.sections ?? [];
      this.container.promptLog.log({
        correlationId,
        call: 'review',
        model: agent.model,
        provider: agent.provider,
        sections,
      });
      const tokensEst = sections.reduce((n, s) => n + s.tokens_est, 0);
      runLog.info(
        `prompt: ${sections.length} sections, ~${tokensEst} tokens (PR intent ${intent ? 'included' : 'absent'})`,
      );

      const keptFindings = outcome.review.findings;

      // ---- Persist review + findings ----------------------------------------
      const review = await this.repo.insertReview({
        workspaceId,
        prId: pull.id,
        agentId: agent.id,
        runId,
        kind: 'review',
        verdict: outcome.review.verdict,
        summary: outcome.review.summary,
        score: outcome.review.score,
        model: agent.model,
      });
      const findingRows = await this.repo.insertFindings(review.id, keptFindings);
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart.
      await this.repo.markReviewed(pull.id, pull.headSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      /**
       * The trace is saved BEFORE the run turns `done`: whoever waits for a terminal status
       * (the UI's run poll, `waitForPrRuns` in tests) reads the trace next and must find it.
       */
      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          cost_usd: costUsd,
          findings: findingRows.length,
          grounding,
        },
        prompt_assembly: { ...outcome.assembly, skill_blocks: skillBlocks },
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: outcome.raw,
        memory_pulled: [],
        specs_read: docs.map((d) => d.path),
        specs_skipped: projectContext.skipped,
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        costUsd,
        findingsCount: findingRows.length,
        grounding,
        score: outcome.review.score,
        blockers,
        error: null,
      });
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: outcome.review };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : (err as Error).message;
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      const durationMs = Date.now() - start;
      /** Trace first, then the terminal status (see the success path). */
      await this.repo
        .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', durationMs))
        .catch(() => undefined);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * Collect the run's project context documents through the container port. Never throws: a
   * failure logs one line and the run reviews without documents. Logs paths and counts only,
   * never document text.
   * @param workspaceId Tenant scope.
   * @param agentId The reviewing agent.
   * @param repoId Repo of the PR.
   * @param runLog This run's logger.
   * @returns The documents to inject and the skipped paths (both empty on failure).
   */
  private async loadProjectContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    runLog: RunLogger,
  ): Promise<RunProjectContext> {
    let result: RunProjectContext;
    try {
      result = await runLog.step(
        'Loading project context',
        () => this.container.projectContextForRun.collect(workspaceId, agentId, repoId),
        { kind: 'tool' },
      );
    } catch {
      runLog.info('Project context unavailable — reviewing without it');
      return { documents: [], skipped: [] };
    }
    for (const s of result.skipped) {
      runLog.info(`Project context skipped: ${s.path} (${s.reason})`);
    }
    if (result.documents.length > 0) {
      const tokens = result.documents.reduce((sum, d) => sum + d.tokens, 0);
      runLog.info(`Project context: ${result.documents.length} document(s), +${tokens} tokens`);
    }
    return result;
  }

  /**
   * Resolve the skills of this agent's prompt and log each one as its own line, so the
   * Live Log and the persisted trace show exactly which skills (and how many tokens) a run
   * received. Disabled or unlinked skills never appear.
   * @param workspaceId Tenant scope.
   * @param agentId The reviewing agent.
   * @param runLog This run's logger.
   * @returns The skill blocks, in link order ([] when none are linked and enabled).
   */
  private async loadSkills(workspaceId: string, agentId: string, runLog: RunLogger): Promise<SkillBlock[]> {
    const blocks = await runLog.step('Loading skills', () =>
      this.container.skillsForAgent.forAgent(workspaceId, agentId),
    );
    for (const block of blocks) {
      runLog.info(`Skill loaded: ${block.name} v${block.version} (+${block.tokens} tokens)`);
    }
    const tokens = blocks.reduce((sum, b) => sum + b.tokens, 0);
    runLog.info(
      blocks.length > 0
        ? `Skills: ${blocks.length} attached, +${tokens} prompt tokens`
        : 'Skills: none enabled for this agent',
    );
    return blocks;
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, cost_usd: null, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
