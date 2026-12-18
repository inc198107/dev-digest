import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  FeatureModelId,
  LLMProvider,
  Finding,
} from '@devdigest/shared';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError } from './errors.js';
import { AgentsRepository, DrizzleAgentsUnitOfWork } from '../modules/agents/repository.js';
import type { AgentsUnitOfWork } from '../modules/agents/ports.js';
import { DrizzleSkillsUnitOfWork, SkillsRepository } from '../modules/skills/repository.js';
import type {
  ArchiveReader,
  CommunitySkillSearch,
  SkillRunUsageReader,
  SkillsUnitOfWork,
  TextFetcher,
} from '../modules/skills/ports.js';
import { SkillPromptBlocks } from '../modules/skills/service.js';
import type { SkillsForAgent } from '../modules/skills/types.js';
import { ConventionsRepository, DrizzleConventionsUnitOfWork } from '../modules/conventions/repository.js';
import type { ConventionsUnitOfWork, RepoSources } from '../modules/conventions/ports.js';
import { RepoRepository } from '../modules/repos/repository.js';
import { resolveFeatureModel } from '../modules/settings/feature-models.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import { PullsRepository } from '../modules/pulls/repository.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { EXCLUDED_DIRS } from '../modules/repo-intel/constants.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer, CachingTokenizer } from '../adapters/tokenizer/index.js';
import { type ContextDocsReader, FsContextDocsReader } from '../adapters/context-docs/index.js';
import { ProjectContextRepository, DrizzleContextUnitOfWork } from '../modules/project-context/repository.js';
import { ProjectContextService } from '../modules/project-context/service.js';
import type { ContextDirectory, ContextUnitOfWork } from '../modules/project-context/ports.js';
import type { ProjectContextForRepo, ProjectContextForRun } from '../modules/project-context/types.js';
import { FflateZipReader } from '../adapters/archive/zip.js';
import { HttpsTextFetcher } from '../adapters/web/text-fetcher.js';
import { GitHubSkillSearch } from '../adapters/github/skill-search.js';
import { IntentRepository } from '../modules/intent/repository.js';
import { IntentService } from '../modules/intent/service.js';
import type {
  IntentDocuments,
  IntentForReviewPort,
  IntentPullSource,
  IntentStore,
} from '../modules/intent/ports.js';
import type { BlastPullSource } from '../modules/blast/ports.js';
import { BlastService } from '../modules/blast/service.js';
import { BriefRepository } from '../modules/brief/repository.js';
import { BRIEF_LLM_TIMEOUT_MS } from '../modules/brief/constants.js';
import type {
  BriefBlastSource,
  BriefIntentSource,
  BriefPullSource,
  BriefRoleOf,
  BriefStore,
} from '../modules/brief/ports.js';
import { classifyFile } from '../modules/reviews/smart-diff/classify.js';
import { DrizzleEvalCaseStore } from '../modules/eval/infrastructure/cases-repository.js';
import { DrizzleEvalRunStore } from '../modules/eval/infrastructure/runs-repository.js';
import { DrizzleEvalUnitOfWork } from '../modules/eval/infrastructure/unit-of-work.js';
import { EvalRunsService } from '../modules/eval/application/runs-service.js';
import {
  EvalRunExecutor,
  InMemoryEvalCancelRegistry,
} from '../modules/eval/application/run-executor.js';
import type {
  Background as EvalBackground,
  EvalAgentDirectory,
  EvalCaseStore,
  EvalDiffParser,
  EvalFindingSource,
  EvalRunStore,
  EvalSkillSource,
  EvalUnitOfWork,
} from '../modules/eval/application/ports.js';
import type { EvalCaseLinkReader, ReviewStartUnitOfWork } from '../modules/reviews/ports.js';
import { DrizzleReviewStartUnitOfWork } from '../modules/reviews/repository/unit-of-work.js';
import { MultiAgentRunsRepository } from '../modules/reviews/repository/multi-agent-read.repo.js';
import { ReviewRunQueue } from '../modules/reviews/application/run-queue.js';
import { ReviewRunControl } from '../modules/reviews/application/run-control.js';
import { parseUnifiedDiff } from '../adapters/git/diff-parser.js';
import { SingleAttemptLlm, createSingleAttemptLlm } from '../adapters/llm/single-attempt.js';
import { createPromptLog, type PromptLog } from './prompt-log.js';
import { createCiGitHub } from '../adapters/github/ci-actions.js';
import type { CiPorts } from '../modules/ci/application/ports.js';
import { DrizzleCiStore } from '../modules/ci/infrastructure/repository.js';
import { DrizzleCiUnitOfWork } from '../modules/ci/infrastructure/unit-of-work.js';
import { FsRunnerBundleReader } from '../modules/ci/infrastructure/runner-bundle.js';
import { FflateZipWriter } from '../modules/ci/infrastructure/zip-writer.js';

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */
export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  git?: GitClient;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
  /** Downloader of the skill URL import — tests inject a fake (no network). */
  skillFetcher?: TextFetcher;
  /** Community skill search on GitHub — tests inject a fake (no network). */
  communitySkills?: CommunitySkillSearch;
  /** Runs an eval run's loop detached from the request; tests inject a collector they await. */
  evalBackground?: EvalBackground;
}

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private _github?: GitHubClient;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _agentsUow?: AgentsUnitOfWork;
  private _reviewRepo?: ReviewRepository;
  private _pullsRepo?: PullsRepository;
  private _repoIntel?: RepoIntel;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _priceBook?: PriceBook;
  private _skillsRepo?: SkillsRepository;
  private _skillsUow?: SkillsUnitOfWork;
  private _skillArchive?: ArchiveReader;
  private _skillFetcher?: TextFetcher;
  private _skillsForAgent?: SkillsForAgent;
  private _communitySkills?: CommunitySkillSearch;
  private _reposRepo?: RepoRepository;
  private _conventionsRepo?: ConventionsRepository;
  private _conventionsUow?: ConventionsUnitOfWork;
  private _conventionSources?: RepoSources;
  private _intentStore?: IntentStore;
  private _intentPullSource?: IntentPullSource;
  private _blastPullSource?: BlastPullSource;
  private _intentDocuments?: IntentDocuments;
  private _intentService?: IntentService;
  private _promptLog?: PromptLog;
  private _contextDocsReader?: ContextDocsReader;
  private _contextTokenizer?: Tokenizer;
  private _projectContextRepo?: ProjectContextRepository;
  private _projectContextUow?: ContextUnitOfWork;
  private _projectContextDirectory?: ContextDirectory;
  private _projectContextService?: ProjectContextService;
  private _projectContextForRun?: ProjectContextForRun;
  private _projectContextForRepo?: ProjectContextForRepo;
  private briefLlmCache = new Map<string, LLMProvider>();
  private _briefPullSource?: BriefPullSource;
  private _briefIntentSource?: BriefIntentSource;
  private _briefBlastSource?: BriefBlastSource;
  private _briefStore?: BriefStore;
  private _evalCasesStore?: EvalCaseStore;
  private _evalFindingSource?: EvalFindingSource;
  private _evalAgentDirectory?: EvalAgentDirectory;
  private _evalCaseLinks?: EvalCaseLinkReader;
  private _evalRunsStore?: EvalRunStore;
  private _evalUow?: EvalUnitOfWork;
  private _evalSkillSource?: EvalSkillSource;
  private _evalRunsService?: EvalRunsService;
  private _ciPorts?: CiPorts;

  constructor(config: AppConfig, db: Db, private overrides: ContainerOverrides = {}) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir);
    return this._git;
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  /** Transactions for the agents use cases (insert/update + version snapshot). */
  get agentsUow(): AgentsUnitOfWork {
    return (this._agentsUow ??= new DrizzleAgentsUnitOfWork(this.db));
  }

  /** Pulls persistence (list cost/findings rows, PR lookup by repo name + number). */
  get pullsRepo(): PullsRepository {
    return (this._pullsRepo ??= new PullsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  /**
   * The review runs' side of the Skills Lab stats: the reviews module owns runs, traces and
   * findings, so the skills module reads them through this port over the review repository.
   * @returns The skill run usage reader.
   */
  get skillRunUsage(): SkillRunUsageReader {
    const reviews = this.reviewRepo;
    return {
      runUsage: (workspaceId, skillIds, windowDays) => reviews.skillRunUsage(workspaceId, skillIds, windowDays),
      findingsByCategory: (workspaceId, skillId, windowDays) =>
        reviews.skillFindingsByCategory(workspaceId, skillId, windowDays),
    };
  }

  /** Skills persistence (Skills Lab CRUD, "used by", an agent's enabled skills). */
  get skillsRepo(): SkillsRepository {
    return (this._skillsRepo ??= new SkillsRepository(this.db));
  }

  /** Transactions for the skills use cases (insert/update + body snapshot). */
  get skillsUow(): SkillsUnitOfWork {
    return (this._skillsUow ??= new DrizzleSkillsUnitOfWork(this.db));
  }

  /** In-memory zip reader of the skill import (never writes or runs an entry). */
  get skillArchive(): ArchiveReader {
    return (this._skillArchive ??= new FflateZipReader());
  }

  /** SSRF-guarded https downloader of the skill URL import. */
  get skillFetcher(): TextFetcher {
    if (this.overrides.skillFetcher) return this.overrides.skillFetcher;
    return (this._skillFetcher ??= new HttpsTextFetcher());
  }

  /**
   * Community skill search (GitHub code search for `SKILL.md`). The token is read from
   * SecretsProvider on every search; without one the search answers `configured: false`.
   * @returns The injected fake in tests, else the cached GitHub adapter.
   */
  get communitySkills(): CommunitySkillSearch {
    if (this.overrides.communitySkills) return this.overrides.communitySkills;
    return (this._communitySkills ??= new GitHubSkillSearch({ token: () => this.secrets.get('GITHUB_TOKEN') }));
  }

  /**
   * Skills facade for the reviews module: the enabled linked skills of an agent as prompt
   * blocks with token counts.
   */
  get skillsForAgent(): SkillsForAgent {
    return (this._skillsForAgent ??= new SkillPromptBlocks({ skills: this.skillsRepo, tokens: this.tokenizer }));
  }

  /** Repos persistence, read by other modules' ports (e.g. the conventions repo reader). */
  get reposRepo(): RepoRepository {
    return (this._reposRepo ??= new RepoRepository(this.db));
  }

  /** Conventions persistence (Conventions Extractor list, accept, reword, reject). */
  get conventionsRepo(): ConventionsRepository {
    return (this._conventionsRepo ??= new ConventionsRepository(this.db));
  }

  /** Transactions for the conventions scan (replace the pending conventions of a repo). */
  get conventionsUow(): ConventionsUnitOfWork {
    return (this._conventionsUow ??= new DrizzleConventionsUnitOfWork(this.db));
  }

  /**
   * What a conventions scan reads: the repo (workspace-scoped), its repo-intel sample and its
   * files through the git client. A file that cannot be read resolves to null.
   */
  get conventionSources(): RepoSources {
    return (this._conventionSources ??= {
      findRepo: async (workspaceId, repoId) => {
        const row = await this.reposRepo.getById(workspaceId, repoId);
        if (!row) return undefined;
        return { ref: { owner: row.owner, name: row.name }, name: row.name, cloned: !!row.clonePath };
      },
      samplePaths: (repoId, n) => this.repoIntel.getConventionSamples(repoId, n),
      readFile: (repo, path) => this.git.readFile(repo, path).catch(() => null),
    });
  }

  /**
   * What the blast radius reads of a PR: the pull (workspace-scoped) and the paths of its stored
   * files, as plain objects over the review repository.
   * @returns The lazily built, cached pull source for the blast use case.
   */
  get blastPullSource(): BlastPullSource {
    return (this._blastPullSource ??= {
      getPull: async (workspaceId, prId) => {
        const pull = await this.reviewRepo.getPull(workspaceId, prId);
        if (!pull) return undefined;
        return { id: pull.id, repoId: pull.repoId };
      },
      getChangedFiles: async (prId) => {
        const rows = await this.reviewRepo.getPrFiles(prId);
        return rows.map((r) => r.path);
      },
    });
  }

  /** Intent persistence (the per-PR intent in `pr_intent`). */
  get intentStore(): IntentStore {
    return (this._intentStore ??= new IntentRepository(this.db));
  }

  /**
   * What the intent reads of a PR: the pull (workspace-scoped), its repo and its stored files,
   * over the review repository.
   */
  get intentPullSource(): IntentPullSource {
    return (this._intentPullSource ??= {
      getPull: async (workspaceId, prId) => {
        const pull = await this.reviewRepo.getPull(workspaceId, prId);
        if (!pull) return undefined;
        const repo = await this.reviewRepo.getRepo(pull.repoId);
        if (!repo) return undefined;
        return {
          pull: { id: pull.id, number: pull.number, title: pull.title, body: pull.body, headSha: pull.headSha },
          repo: { owner: repo.owner, name: repo.name },
        };
      },
      getFiles: async (prId) => {
        const rows = await this.reviewRepo.getPrFiles(prId);
        return rows.map((r) => ({ path: r.path, additions: r.additions, deletions: r.deletions, patch: r.patch }));
      },
    });
  }

  /**
   * The documents a PR description links to: repo files from GitHub at the head sha (falling back
   * to the clone), and issues / PRs from GitHub. A read that fails rejects.
   */
  get intentDocuments(): IntentDocuments {
    return (this._intentDocuments ??= {
      repoFile: async (repo, path, ref, signal) => {
        try {
          const file = await (await this.github()).getFileContent(repo, path, ref, { signal });
          return { content: file.content, truncated: file.truncated };
        } catch (err) {
          const content = await this.git.readFile(repo, path).catch(() => undefined);
          if (content === undefined) throw err;
          return { content, truncated: false };
        }
      },
      issue: async (repo, number) => {
        const issue = await (await this.github()).getIssue(repo, number);
        return { content: `${issue.title}\n\n${issue.body ?? ''}`, truncated: false };
      },
      pullRequest: async (repo, number) => {
        const pr = await (await this.github()).getPullRequest(repo, number);
        return { content: `${pr.title}\n\n${pr.body ?? ''}`, truncated: false };
      },
    });
  }

  /**
   * Prompt-composition logger. Without a per-call sink it writes JSON lines to stdout; verbose
   * mode is effective only outside production (see `AppConfig.promptLogVerbose`).
   */
  get promptLog(): PromptLog {
    return (this._promptLog ??= createPromptLog({
      base: {
        info: (obj, msg) => {
          process.stdout.write(`${JSON.stringify({ level: 'info', msg, ...(obj as object) })}\n`);
        },
      },
      verbose: this.config.promptLogVerbose,
    }));
  }

  /**
   * The single intent use case, shared by the intent routes and the review run so that concurrent
   * computations for one PR share one in-flight call.
   */
  get intentService(): IntentService {
    return (this._intentService ??= new IntentService({
      store: this.intentStore,
      pulls: this.intentPullSource,
      documents: this.intentDocuments,
      fetcher: this.skillFetcher,
      classifier: (workspaceId) => this.featureLlm(workspaceId, 'review_intent'),
      promptLog: this.promptLog,
      now: () => new Date(),
      externalFetch: this.config.intentExternalFetch,
    }));
  }

  /**
   * The port the review run calls: a fresh stored intent or a newly computed one; null on any
   * failure (best-effort).
   */
  get intentForReview(): IntentForReviewPort {
    const service = this.intentService;
    return (workspaceId, prId, ctx) => service.forReview(workspaceId, prId, ctx);
  }

  /** Eval cases persistence (workspace-scoped Drizzle store). */
  get evalCasesStore(): EvalCaseStore {
    return (this._evalCasesStore ??= new DrizzleEvalCaseStore(this.db));
  }

  /**
   * What the eval module reads of a finding: the finding, its review's agent and decision, the PR
   * meta and the patches of the PR's files, over the review repository. A finding whose pull
   * request belongs to another workspace resolves to undefined (SPEC-05 AC-139).
   * @returns The lazily built, cached finding source.
   */
  get evalFindingSource(): EvalFindingSource {
    return (this._evalFindingSource ??= {
      get: async (workspaceId, findingId) => {
        const ctx = await this.reviewRepo.findingContext(findingId);
        if (!ctx || ctx.pull.workspaceId !== workspaceId) return undefined;
        const repo = await this.reviewRepo.getRepo(ctx.pull.repoId);
        if (!repo) return undefined;
        const files = await this.reviewRepo.getPrFiles(ctx.pull.id);
        const f = ctx.finding;
        return {
          id: f.id,
          agent_id: ctx.review.agentId,
          decision: f.acceptedAt ? 'accepted' : f.dismissedAt ? 'dismissed' : null,
          finding: {
            file: f.file,
            start_line: f.startLine,
            end_line: f.endLine,
            category: f.category as Finding['category'],
            severity: f.severity as Finding['severity'],
            title: f.title,
            rationale: f.rationale,
            suggestion: f.suggestion,
          },
          pr: {
            number: ctx.pull.number,
            repo_full_name: repo.fullName,
            title: ctx.pull.title,
            body: ctx.pull.body ?? '',
            head_sha: ctx.pull.headSha,
          },
          files: files.map((p) => ({ path: p.path, patch: p.patch })),
        };
      },
    });
  }

  /**
   * What the eval module reads of agents, over the agents repository.
   * @returns The lazily built, cached agent directory.
   */
  get evalAgentDirectory(): EvalAgentDirectory {
    return (this._evalAgentDirectory ??= {
      get: async (workspaceId, id) => {
        const a = await this.agentsRepo.getById(workspaceId, id);
        if (!a) return undefined;
        return {
          id: a.id,
          name: a.name,
          version: a.version,
          provider: a.provider,
          model: a.model,
          strategy: a.strategy,
          system_prompt: a.systemPrompt,
        };
      },
      list: async (workspaceId) => {
        const rows = await this.agentsRepo.list(workspaceId);
        return rows.map((a) => ({ id: a.id, name: a.name, provider: a.provider, model: a.model }));
      },
    });
  }

  /** Diff parser for the eval module (wraps the git adapter's unified diff parser). */
  get evalDiffParser(): EvalDiffParser {
    return parseUnifiedDiff;
  }

  /**
   * The reviews module's read port over eval case links (finding id to case id).
   * @returns The lazily built, cached link reader.
   */
  get evalCaseLinks(): EvalCaseLinkReader {
    return (this._evalCaseLinks ??= {
      byFindingIds: (workspaceId, findingIds) => this.evalCasesStore.linksByFindingIds(workspaceId, findingIds),
    });
  }

  /** Eval runs persistence (workspace-scoped Drizzle store). */
  get evalRunsStore(): EvalRunStore {
    return (this._evalRunsStore ??= new DrizzleEvalRunStore(this.db));
  }

  /** Transactions of the eval run executor and the verdict use case. */
  get evalUow(): EvalUnitOfWork {
    return (this._evalUow ??= new DrizzleEvalUnitOfWork(this.db));
  }

  /**
   * What the eval module reads of an agent's skills: name, version and prompt block text, in
   * link order, over the skills facade.
   * @returns The lazily built, cached skill source.
   */
  get evalSkillSource(): EvalSkillSource {
    return (this._evalSkillSource ??= {
      forAgent: async (workspaceId, agentId) => {
        const blocks = await this.skillsForAgent.forAgent(workspaceId, agentId);
        return blocks.map((b) => ({ name: b.name, version: b.version, text: b.text }));
      },
    });
  }

  /**
   * The single eval runs use case: it owns the in-memory cancel flags that the executor reads
   * and the boot reaper shares. Runs execute through the detached `background` task, never
   * through JobRunner (plan D3).
   * @returns The lazily built, cached runs service.
   */
  get evalRunsService(): EvalRunsService {
    if (this._evalRunsService) return this._evalRunsService;
    const cancels = new InMemoryEvalCancelRegistry();
    const now = () => new Date();
    const llm = (provider: 'openai' | 'anthropic' | 'openrouter') => this.llm(provider);
    const logFailure = (runId: string) => {
      process.stderr.write(`${JSON.stringify({ level: 'warn', msg: 'eval run failed unexpectedly', runId })}\n`);
    };
    const background: EvalBackground =
      this.overrides.evalBackground ??
      ((task) => {
        void task().catch(() => undefined);
      });
    this._evalRunsService = new EvalRunsService({
      cases: this.evalCasesStore,
      runs: this.evalRunsStore,
      uow: this.evalUow,
      agents: this.evalAgentDirectory,
      skills: this.evalSkillSource,
      llm,
      executor: new EvalRunExecutor({
        runs: this.evalRunsStore,
        uow: this.evalUow,
        llm,
        parseDiff: this.evalDiffParser,
        cancels,
        now,
      }),
      cancels,
      now,
      background,
      logFailure,
    });
    return this._evalRunsService;
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    this._repoIntel ??= new RepoIntelService(this);
    return this._repoIntel;
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph({ excludedDirs: EXCLUDED_DIRS });
    return this._depgraph;
  }

  /** Token counter (js-tiktoken): repo-map budget search and skill block token counts. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /** Guarded reader of the markdown documents in a repo clone (project context). */
  get contextDocsReader(): ContextDocsReader {
    return (this._contextDocsReader ??= new FsContextDocsReader());
  }

  /**
   * Token counter of project context documents: the container tokenizer behind a content-keyed
   * LRU cache, so repeated list requests do not re-encode unchanged files.
   */
  get contextTokenizer(): Tokenizer {
    return (this._contextTokenizer ??= new CachingTokenizer(this.tokenizer));
  }

  /** Project context attachments persistence. */
  get projectContextRepo(): ProjectContextRepository {
    return (this._projectContextRepo ??= new ProjectContextRepository(this.db));
  }

  /** Transactions for replacing the attachments of an agent or skill. */
  get projectContextUow(): ContextUnitOfWork {
    return (this._projectContextUow ??= new DrizzleContextUnitOfWork(this.db));
  }

  /**
   * What project context reads of the repos, agents and skills modules (workspace-scoped), as
   * plain objects over their repositories.
   * @returns The lazily built, cached directory.
   */
  get projectContextDirectory(): ContextDirectory {
    return (this._projectContextDirectory ??= {
      findRepo: async (workspaceId, repoId) => {
        const row = await this.reposRepo.getById(workspaceId, repoId);
        return row ? { id: row.id, clonePath: row.clonePath ?? null } : undefined;
      },
      findAgent: async (workspaceId, agentId) => {
        const agent = await this.agentsRepo.get(workspaceId, agentId);
        return agent ? { id: agent.id } : undefined;
      },
      findSkill: async (workspaceId, skillId) => {
        const skill = await this.skillsRepo.get(workspaceId, skillId);
        return skill ? { id: skill.id } : undefined;
      },
      enabledSkillsOf: async (workspaceId, agentId) => {
        const skills = await this.skillsRepo.enabledForAgent(workspaceId, agentId);
        return skills.map((s) => ({ id: s.id, name: s.name }));
      },
      agentIds: async (workspaceId) => (await this.agentsRepo.list(workspaceId)).map((a) => a.id),
      enabledAgentIds: async (ws) => (await this.agentsRepo.listEnabled(ws)).map((a) => a.id),
    });
  }

  /** The project context use cases, shared by the routes and the review run. */
  get projectContextService(): ProjectContextService {
    return (this._projectContextService ??= new ProjectContextService({
      reader: this.contextDocsReader,
      tokens: this.contextTokenizer,
      store: this.projectContextRepo,
      uow: this.projectContextUow,
      directory: this.projectContextDirectory,
      folders: this.config.contextFolders,
      now: () => new Date(),
    }));
  }

  /**
   * The port the review run calls at its start to collect the documents it injects.
   * @returns The lazily built, cached port over `projectContextService`.
   */
  get projectContextForRun(): ProjectContextForRun {
    const service = this.projectContextService;
    return (this._projectContextForRun ??= {
      collect: (workspaceId, agentId, repoId) => service.collectForRun(workspaceId, agentId, repoId),
    });
  }

  /**
   * The port that collects the spec documents of a repo across all enabled agents.
   * @returns The lazily built, cached port over `projectContextService`.
   */
  get projectContextForRepo(): ProjectContextForRepo {
    const service = this.projectContextService;
    return (this._projectContextForRepo ??= {
      collect: (workspaceId, repoId) => service.collectForRepo(workspaceId, repoId),
    });
  }

  /**
   * What the brief reads of a PR: the pull (workspace-scoped) and its stored files, over the
   * review repository. There is no GitHub reader on purpose.
   * @returns The lazily built, cached pull source.
   */
  get briefPullSource(): BriefPullSource {
    return (this._briefPullSource ??= {
      getPull: async (workspaceId, prId) => {
        const pull = await this.reviewRepo.getPull(workspaceId, prId);
        if (!pull) return undefined;
        return {
          id: pull.id,
          repoId: pull.repoId,
          number: pull.number,
          title: pull.title,
          body: pull.body,
          headSha: pull.headSha,
        };
      },
      getFiles: async (prId) => {
        const rows = await this.reviewRepo.getPrFiles(prId);
        return rows.map((r) => ({ path: r.path, additions: r.additions, deletions: r.deletions, patch: r.patch }));
      },
      currentHeadSha: async (workspaceId, prId) => (await this.reviewRepo.getPull(workspaceId, prId))?.headSha,
    });
  }

  /**
   * The stored intent of a PR (never computes one), over the intent store.
   * @returns The lazily built, cached intent source.
   */
  get briefIntentSource(): BriefIntentSource {
    return (this._briefIntentSource ??= {
      get: async (workspaceId, prId) => {
        const row = await this.intentStore.get(workspaceId, prId);
        if (!row) return undefined;
        return {
          intent: row.intent,
          in_scope: row.in_scope,
          out_of_scope: row.out_of_scope,
          sources: row.sources,
          head_sha: row.head_sha,
        };
      },
    });
  }

  /**
   * The blast use case, built once for the brief.
   * @returns The cached blast source.
   */
  get briefBlastSource(): BriefBlastSource {
    return (this._briefBlastSource ??= new BlastService({
      pulls: this.blastPullSource,
      intel: this.repoIntel,
      now: () => Date.now(),
    }));
  }

  /** Role of a changed file by path (Smart Diff classification). */
  get briefRoleOf(): BriefRoleOf {
    return (path) => classifyFile(path);
  }

  /** Brief persistence (`pr_brief`). */
  get briefStore(): BriefStore {
    return (this._briefStore ??= new BriefRepository(this.db));
  }

  /**
   * The provider client and model of the `risk_brief` feature, as a single-attempt provider: one
   * request per generation, a real SDK timeout. This is the only way a provider is built for the brief.
   * @param workspaceId Tenant scope.
   * @returns The single-attempt client and the model id.
   * @throws ConfigError when the provider's key is not configured.
   */
  async briefLlm(workspaceId: string): Promise<{ llm: LLMProvider; model: string }> {
    const choice = await resolveFeatureModel(this, workspaceId, 'risk_brief');
    const id = choice.provider;
    const injected = this.overrides.llm?.[id];
    if (injected) return { llm: new SingleAttemptLlm(injected, BRIEF_LLM_TIMEOUT_MS), model: choice.model };
    const cached = this.briefLlmCache.get(id);
    if (cached) return { llm: cached, model: choice.model };
    const secretName =
      id === 'openai' ? 'OPENAI_API_KEY' : id === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENROUTER_API_KEY';
    const key = await this.secrets.get(secretName);
    if (!key) throw new ConfigError(`${secretName} is not configured`);
    const llm = createSingleAttemptLlm(id, key, {
      timeoutMs: BRIEF_LLM_TIMEOUT_MS,
      estimateCost: (model, tokensIn, tokensOut) => this.priceBook.estimate(model, tokensIn, tokensOut),
    });
    this.briefLlmCache.set(id, llm);
    return { llm, model: choice.model };
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  /**
   * Ports of the export-to-CI module: the Drizzle store and unit of work, narrow views over the
   * agents and skills facades, the runner bundle reader, the GitHub adapter factory (it reads the
   * token from SecretsProvider on every build), the zip reader and writer, and the clock.
   * @returns The lazily built, cached CI ports.
   */
  get ciPorts(): CiPorts {
    return (this._ciPorts ??= {
      store: new DrizzleCiStore(this.db),
      uow: new DrizzleCiUnitOfWork(this.db),
      agents: {
        get: async (workspaceId, agentId) => {
          const a = await this.agentsRepo.get(workspaceId, agentId);
          if (!a) return undefined;
          return {
            id: a.id,
            name: a.name,
            enabled: a.enabled,
            provider: a.provider,
            model: a.model,
            systemPrompt: a.system_prompt,
            strategy: a.strategy,
            ciFailOn: a.ci_fail_on,
            version: a.version,
          };
        },
        namesOf: async (workspaceId, agentIds) => {
          const wanted = new Set(agentIds);
          const rows = await this.agentsRepo.list(workspaceId);
          return new Map(rows.filter((a) => wanted.has(a.id)).map((a) => [a.id, a.name]));
        },
      },
      skills: {
        forAgent: async (workspaceId, agentId) => {
          const blocks = await this.skillsForAgent.forAgent(workspaceId, agentId);
          return blocks.map((b) => ({ name: b.name, version: b.version, text: b.text }));
        },
      },
      runner: new FsRunnerBundleReader(this.config.ciRunnerDistDir),
      github: () => createCiGitHub({ token: () => this.secrets.get('GITHUB_TOKEN') }),
      artifacts: new FflateZipReader(),
      zip: new FflateZipWriter(),
      now: () => new Date(),
    });
  }

  async github(): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    if (this._github) return this._github;
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    this._github = new OctokitGitHubClient(token);
    return this._github;
  }

  /** Resolve an LLM provider by id; constructs from the secret key, cached. */
  async llm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  private async buildLlm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = await this.secrets.get('OPENAI_API_KEY');
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = await this.secrets.get('OPENROUTER_API_KEY');
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = await this.secrets.get('ANTHROPIC_API_KEY');
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  /**
   * The provider client and model the workspace chose for a system feature (Settings → Feature
   * models), falling back to the registry default.
   * @param workspaceId Tenant scope.
   * @param id Feature id.
   * @returns The provider client and the model id.
   * @throws ConfigError when the provider's key is not configured.
   */
  async featureLlm(workspaceId: string, id: FeatureModelId): Promise<{ llm: LLMProvider; model: string }> {
    const choice = await resolveFeatureModel(this, workspaceId, id);
    return { llm: await this.llm(choice.provider), model: choice.model };
  }

  async embedder(): Promise<Embedder> {
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai');
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this.briefLlmCache.clear();
    this._github = undefined;
    this._embedder = undefined;
  }

  private _reviewRunQueue?: ReviewRunQueue;
  private _reviewStartUow?: ReviewStartUnitOfWork;
  private _reviewRunControl?: ReviewRunControl;
  private _multiAgentRunsRepo?: MultiAgentRunsRepository;

  /**
   * Drizzle reads behind the multi-agent runs and the run estimates (SPEC-06).
   * @returns The lazily built, cached repository.
   */
  get multiAgentRunsRepo(): MultiAgentRunsRepository {
    return (this._multiAgentRunsRepo ??= new MultiAgentRunsRepository(this.db));
  }

  /**
   * The in-memory queue of review runs, one per process: the executor, cancel and the boot
   * reaper must see the same cancelled set (SPEC-06 D5).
   * @returns The process-wide {@link ReviewRunQueue}.
   */
  get reviewRunQueue(): ReviewRunQueue {
    return (this._reviewRunQueue ??= new ReviewRunQueue());
  }

  /**
   * Transaction around starting a review request (multi-agent parent row + every agent run).
   * @returns The review start unit of work.
   */
  get reviewStartUow(): ReviewStartUnitOfWork {
    return (this._reviewStartUow ??= new DrizzleReviewStartUnitOfWork(this.db));
  }

  /**
   * Cancels one review run (SPEC-06 AC-22, AC-23, AC-50).
   * @returns The review run control over the bus, the shared queue and the review repository.
   */
  get reviewRunControl(): ReviewRunControl {
    return (this._reviewRunControl ??= new ReviewRunControl({
      bus: this.runBus,
      queue: this.reviewRunQueue,
      store: this.reviewRepo,
    }));
  }
}
