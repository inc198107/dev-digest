import { z } from 'zod';
import { attempt } from '../application/api-errors.js';
import type { ConventionView } from '../application/ports.js';
import { resolveRepo } from '../application/resolvers.js';
import { defineTool } from '../application/tool.js';
import { MAX_DATA_CHARS } from '../domain/findings-payload.js';
import { ok } from '../domain/outcome.js';
import { oneLine, truncate } from '../domain/trim.js';

/** Longest rule text returned (A18; the server already caps rules at 300). */
export const MAX_RULE_CHARS = 300;
export const DEFAULT_CONVENTION_LIMIT = 30;
export const MAX_CONVENTION_LIMIT = 100;

/**
 * Rounds a confidence to two decimals (A18).
 * @param value Raw confidence.
 * @returns the rounded value
 */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * `get_conventions`: extracted coding conventions of a connected repo. Accepted ones only,
 * unless `include_pending`. Never triggers extraction (D7). The rule text is untrusted and is
 * marked as such by `presentation/result.ts`.
 */
export const getConventionsTool = defineTool({
  name: 'get_conventions',
  description:
    "Read coding conventions DevDigest extracted for a repo (accepted only by default). repo='owner/name'; include_pending, limit. Use before writing or reviewing code in that repo.",
  inputShape: {
    repo: z.string().min(1).max(200),
    include_pending: z.boolean().default(false),
    limit: z.number().int().min(1).max(MAX_CONVENTION_LIMIT).default(DEFAULT_CONVENTION_LIMIT),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const deps = { api: ctx.api, apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl };
    const resolved = await resolveRepo(deps, args.repo, { signal: ctx.signal });
    if (!resolved.ok) return resolved.outcome;
    const repo = resolved.value;

    const listed = await attempt(() => ctx.api.conventions(repo.id, { signal: ctx.signal }), {
      apiUrl: ctx.config.apiUrl,
      webUrl: ctx.config.webUrl,
      repo: repo.full_name,
    });
    if (!listed.ok) return listed.outcome;

    const all = listed.value.candidates;
    const totalAccepted = all.filter((c) => c.accepted).length;
    const totalPending = all.length - totalAccepted;
    const selected: ConventionView[] = all
      .filter((c) => args.include_pending || c.accepted)
      .sort((a, b) => b.confidence - a.confidence);

    const base = {
      repo: repo.full_name,
      last_scan_at: listed.value.last_scan_at,
      total_accepted: totalAccepted,
      total_pending: totalPending,
    };

    const items = selected.slice(0, args.limit).map((c) => ({
      rule: truncate(oneLine(c.rule), MAX_RULE_CHARS),
      source: c.evidence_path,
      confidence: round2(c.confidence),
      ...(args.include_pending ? { accepted: c.accepted } : {}),
    }));

    const conventions: typeof items = [];
    let size = JSON.stringify({ ...base, conventions: [], has_more: false, truncated_by_budget: true }).length;
    let cutByBudget = false;
    for (const item of items) {
      const itemSize = JSON.stringify(item).length + 1;
      if (size + itemSize > MAX_DATA_CHARS) {
        cutByBudget = true;
        break;
      }
      size += itemSize;
      conventions.push(item);
    }
    const hasMore = cutByBudget || selected.length > conventions.length;
    const data = {
      ...base,
      conventions,
      has_more: hasMore,
      ...(cutByBudget ? { truncated_by_budget: true } : {}),
    };

    if (selected.length === 0) {
      if (totalAccepted === 0 && totalPending > 0 && !args.include_pending) {
        return ok(
          `No accepted conventions for ${repo.full_name}; ${totalPending} pending.`,
          data,
          `${totalPending} pending; pass include_pending=true or accept them on the Conventions page of ${ctx.config.webUrl}`,
        );
      }
      return ok(
        `No conventions for ${repo.full_name} yet.`,
        data,
        `extract them on the Conventions page of ${ctx.config.webUrl}, then accept them`,
      );
    }

    const kind = args.include_pending ? 'convention(s)' : 'accepted convention(s)';
    const more = hasMore ? ` (${selected.length - conventions.length} more not shown; raise limit or narrow down)` : '';
    return ok(`${conventions.length} ${kind} for ${repo.full_name}${more}.`, data);
  },
});
