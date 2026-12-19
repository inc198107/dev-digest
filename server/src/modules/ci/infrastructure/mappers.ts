import { z } from 'zod';
import {
  CiExportedVersion,
  CiInstallationStatus,
  CiPostAs,
  CiRunStatus,
  CiSecretStatus,
  CiTriggerEvent,
  CiVerdict,
  CiVerification,
} from '@devdigest/shared';
import type { CiInstallation } from '@devdigest/shared';
import type * as t from '../../../db/schema.js';
import type { CiRunRecord, InstallationRecord } from '../domain/types.js';

/**
 * Row to domain mapping of the CI module (infrastructure ring). Drizzle rows stay in this file
 * and the repository; jsonb and text columns are parsed with Zod so a drifted row fails loudly
 * with a plain Error (HTTP 500: the server data is wrong, not the client input).
 */

type InstallationRow = typeof t.ciInstallations.$inferSelect;
type CiRunRow = typeof t.ciRuns.$inferSelect;

const TriggerList = z.array(CiTriggerEvent);
const ExportedVersionList = z.array(CiExportedVersion);
const SkillVersions = z.record(z.string(), z.number().int());
const TargetType = z.enum(['gha', 'circle', 'jenkins', 'cli']);

/**
 * Parse a stored value or throw a descriptive plain Error.
 *
 * @param schema Schema of the column.
 * @param value Raw stored value.
 * @param what Human-readable column name for the error message.
 * @returns The parsed value.
 * @throws Error when the stored value does not match the schema.
 */
function parseColumn<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`ci: invalid stored ${what}`);
  return parsed.data;
}

/**
 * Parse a nullable stored value.
 *
 * @param schema Schema of the non-null value.
 * @param value Raw stored value, null or undefined for absent.
 * @param what Column name for the error message.
 * @returns The parsed value or null.
 * @throws Error when a present value does not match the schema.
 */
function parseNullable<T>(schema: z.ZodType<T>, value: unknown, what: string): T | null {
  if (value === null || value === undefined) return null;
  return parseColumn(schema, value, what);
}

/**
 * Map a `ci_installations` row to the domain record.
 *
 * @param row Drizzle row.
 * @returns The record with ISO timestamps and parsed jsonb columns.
 * @throws Error when a stored column does not match its contract.
 */
export function toInstallationRecord(row: InstallationRow): InstallationRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    repo: row.repo,
    githubRepoId: row.githubRepoId,
    targetType: parseColumn(TargetType, row.targetType, 'target_type'),
    baseBranch: row.baseBranch,
    branch: row.branch,
    prNumber: row.prNumber,
    prUrl: row.prUrl,
    status: parseColumn(CiInstallationStatus, row.status, 'installation status'),
    postAs: parseColumn(CiPostAs, row.postAs, 'post_as'),
    triggers: parseColumn(TriggerList, row.triggers, 'triggers'),
    agentVersion: row.agentVersion,
    workflowVersion: row.workflowVersion,
    openrouterSecret: parseNullable(
      CiSecretStatus,
      row.openrouterSecret,
      'openrouter_secret',
    ) as CiInstallation['openrouter_secret'],
    installedAt: row.installedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastRefreshedAt: row.lastRefreshedAt ? row.lastRefreshedAt.toISOString() : null,
    exportedVersions: parseColumn(ExportedVersionList, row.exportedVersions, 'exported_versions'),
  };
}

/**
 * Map a `ci_runs` row to the domain record.
 *
 * @param row Drizzle row.
 * @returns The record with ISO timestamps and parsed enum and jsonb columns.
 * @throws Error when a stored column does not match its contract.
 */
export function toCiRunRecord(row: CiRunRow): CiRunRecord {
  return {
    id: row.id,
    ciInstallationId: row.ciInstallationId,
    agentId: row.agentId,
    agentRunId: row.agentRunId,
    agentName: row.agentName,
    repo: row.repo,
    githubRepoId: row.githubRepoId,
    githubRunId: row.githubRunId,
    runAttempt: row.runAttempt,
    prNumber: row.prNumber,
    prTitle: row.prTitle,
    headSha: row.headSha,
    ranAt: row.ranAt ? row.ranAt.toISOString() : null,
    status: parseColumn(CiRunStatus, row.status, 'run status'),
    verdict: parseNullable(CiVerdict, row.verdict, 'verdict'),
    verification: parseNullable(CiVerification, row.verification, 'verification'),
    reason: row.reason,
    findingsCount: row.findingsCount,
    blockers: row.blockers,
    critical: row.critical,
    warning: row.warning,
    suggestion: row.suggestion,
    costUsd: row.costUsd,
    durationMs: row.durationMs,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    provider: row.provider,
    model: row.model,
    agentVersion: row.agentVersion,
    runnerVersion: row.runnerVersion,
    runnerDigest: row.runnerDigest,
    skillVersions: parseNullable(SkillVersions, row.skillVersions, 'skill_versions'),
    githubUrl: row.githubUrl,
    source: 'gha',
    ingestedAt: row.ingestedAt.toISOString(),
  };
}
