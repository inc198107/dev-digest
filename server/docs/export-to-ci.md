# Export to CI: module architecture and flows
<!-- generated from: server/src/modules/ci/**, server/src/adapters/github/ci-actions.ts, server/src/platform/container.ts, server/src/vendor/shared/contracts/eval-ci.ts -->

How `modules/ci/` exports a DevDigest agent into a GitHub repository as an Actions check and reads
the results back. Route and error reference: [`../README.md`](../README.md#export-to-ci-non-obvious).
The program that runs inside the target repository: [`../../agent-runner/README.md`](../../agent-runner/README.md).

## Rings

The module follows the onion layout (`routes.ts` is the plugin that wires it):

| Ring | Files | Role |
|------|-------|------|
| http | `http/export-routes.ts`, `http/runs-routes.ts`, `http/schemas.ts` | parse, one use-case call, typed response; `schemas.ts` re-exports the shared contracts |
| application | `application/export-service.ts`, `refresh-service.ts`, `query-service.ts`, `ports.ts` | the use cases and the ports they need (`CiStore`, `CiUnitOfWork`, `CiGitHubFactory`, `CiRunnerBundleReader`, `CiArtifactReader`, `CiZipWriter`, agent and skill readers) |
| domain | `domain/*.ts`, `constants.ts` | pure rules: file bundle, workflow generator and safety check, manifest, slugs, hashing, freshness, ingest decisions, installation status, run rows |
| infrastructure | `infrastructure/repository.ts`, `unit-of-work.ts`, `runner-bundle.ts`, `zip-writer.ts`, `mappers.ts` | Drizzle store, transaction, reader of the runner build, zip writer |

The GitHub gateway is an adapter outside the module: `src/adapters/github/ci-actions.ts`
(`createCiGitHub`). `Container.ciPorts` (`platform/container.ts`) builds every port; the plugin
creates the three services once, because the export service keeps the in-flight install set and the
refresh service the per-workspace chain in memory.

## Install flow

`POST /agents/:id/export-ci` takes an in-memory lock per workspace and repository, builds the files
with the pure domain code, writes one commit to `devdigest/ci`, opens (or reuses) the pull request and
only then writes the database, so a GitHub failure leaves no installation row. A second install of the
same repository while one runs is rejected with `install_in_progress`.

```mermaid
sequenceDiagram
  participant UI as client
  participant R as export routes
  participant S as CiExportService
  participant D as domain (bundle, workflow-check)
  participant G as GitHub gateway
  participant DB as CiStore / unit of work

  UI->>R: POST /agents/:id/export-ci {repo, post_as, triggers, workflow?}
  R->>S: install(workspace, agent, input)
  S->>S: agent enabled, openrouter, target gha
  S->>S: lock workspace:repo (else 409 install_in_progress)
  S->>G: getRepo(repo)
  S->>DB: installationByRepoId (other agent gives 409)
  S->>D: buildExportFiles, checkWorkflow
  D-->>S: files, violations (any gives 422)
  S->>G: branchHead(devdigest/ci) or default branch
  S->>G: commitToBranch(files, delete old manifest on rename)
  S->>G: findOpenPull or openPull
  S->>DB: saveInstall in one transaction
  S-->>R: installation, files, pr_url
  R-->>UI: 201
```

The diagram shows the order of calls in `CiExportService.install`. After the commit the service compares
the blob SHAs GitHub reports with the ones it computed and fails with `unavailable` on a mismatch.

The exported files, in order: the agent manifest `.devdigest/agents/<slug>.yaml`, one
`.devdigest/skills/<slug>.md` per linked skill, an empty `.devdigest/memory.jsonl`, every file of the runner
build under `.devdigest/runner/` and the workflow `.github/workflows/devdigest-review.yml`. Only the workflow
is editable. The generated workflow pins every action to a full commit SHA (`CI_ACTION_PINS`), runs only for
pull requests from the same repository, checks out the base commit and uploads `devdigest-result.json` as the
artifact `devdigest-result` (30 days). `checkWorkflow` rejects an edited workflow that uses
`pull_request_target`, widens permissions, uses an unpinned action, references a secret other than
`OPENROUTER_API_KEY` or `GITHUB_TOKEN`, interpolates `github.event` / `github.head_ref` or drops the fork guard.
Any edit to the template raises `CI_WORKFLOW_TEMPLATE_VERSION` (currently 1).

## Refresh and ingest flow

`POST /ci/refresh` (and the client on opening the CI Runs page or an agent's CI tab) reads GitHub and
stores one row per workflow run. Nothing else polls GitHub.

```mermaid
flowchart TD
  start["refresh(workspace, agent_id?)"] --> chain["wait for the previous refresh of the workspace"]
  chain --> inst["for each installation"]
  inst --> status["update status: workflow on default branch, PR open"]
  status --> list["list the latest 30 runs of devdigest-review.yml since install"]
  list --> final{"latest attempt already stored as final?"}
  final -->|"yes"| skip["skip"]
  final -->|"no"| phase{"run phase"}
  phase -->|"not completed"| running["store Running"]
  phase -->|"skipped"| remove["remove the row"]
  phase -->|"completed"| art{"result file"}
  art -->|"none or expired"| noart["success: remove; cancelled, expired or other: Failed with reason"]
  art -->|"unreadable or invalid"| unv1["Unverified: Invalid result file"]
  art -->|"parsed"| meta{"metadata and exported files match?"}
  meta -->|"no"| unv2["Unverified with the first failing reason"]
  meta -->|"yes"| ok["Verified: agent run, trace and ci run in one transaction"]
```

The diagram follows `CiRefreshService` and the pure `domain/ingest.ts`. Installation status
(`domain/installation-status.ts`): `active` when the workflow file exists on the default branch, else
`pending` while the pull request is open, else `removed` if it was `active`, else `closed`.

A result file is untrusted. It counts as verified only when all of these hold: the repository id, pull
request number, head SHA, run id and run attempt equal GitHub's own metadata; the workflow path is
`.github/workflows/devdigest-review.yml`; the event is `pull_request`; the head repository is the base
repository; and the blob SHAs at the head commit equal those of an exported version of that installation
(the memory file is never compared). The first failing check becomes the run's `reason`. Reasons for a missing
result file are the texts in `CI_RUN_REASONS` (`constants.ts`).

Display status on the CI Runs page (`domain/runs-query.ts`, `CI_RUNS_STATUS_SEMANTICS`): Unverified is any run
with `verification = unverified`; otherwise Running and Failed follow `status`; Completed is a verified run with
status `succeeded` or `no_findings`.

## Freshness

`GET /agents/:id/ci` marks an installation `up_to_date` by rebuilding the export now (same `post_as` and
`triggers` as its latest exported version) and comparing the manifest path, the generated-workflow blob SHA and
the blob SHAs of the manifest, skills and runner files. It is `null` when the runner is not built. The memory
file and the workflow text a user edited do not count.

## Verification status

Unit tests of the domain, services, routes, adapter and zip writer run without Docker (`server/test/ci-*.test.ts`).
The database-backed behaviour (install and refresh transactions, run detail) is covered by
`ci-api.it.test.ts`, `ci-store.it.test.ts` and `ci-run-detail.it.test.ts`, which need Docker. The behaviour
against the real GitHub API (token scopes, rate-limit headers, artifact download) is not covered by any
automated test in this repository.
