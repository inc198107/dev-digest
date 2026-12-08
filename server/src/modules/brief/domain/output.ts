import { z } from 'zod';
import type { BlastRadius, Intent, PrBriefRecord, Risk, ReviewFocusItem } from '@devdigest/shared';
import { MAX_REVIEW_FOCUS, MAX_RISKS, RISK_KINDS } from '../constants.js';

/**
 * Brief output (domain ring): the model output schema, file reference parsing, validation against
 * the allowed paths, caps and record assembly. Pure: no I/O, no clock.
 */

/** Model output (AC-41, AC-42). Strict and flat: every property required, usable as a JSON Schema. */
export const BriefModelOutput = z
  .object({
    summary: z.string(),
    risks: z.array(
      z
        .object({
          kind: z.enum(RISK_KINDS),
          title: z.string(),
          explanation: z.string(),
          severity: z.enum(['high', 'medium', 'low']),
          file_refs: z.array(z.string()),
        })
        .strict(),
    ),
    review_focus: z.array(
      z
        .object({
          file: z.string(),
          line: z.number().int().min(1),
          reason: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type BriefModelOutput = z.infer<typeof BriefModelOutput>;

/** A parsed risk file reference; `range` is null for a plain path. */
export interface FileRef {
  path: string;
  range: { start: number; end: number } | null;
}

const RANGE_SUFFIX = /^(\d+)(?:-(\d+))?$/;

/**
 * Parse a risk file reference (AC-43): `path`, `path:start-end` (1 <= start <= end) or `path:n`
 * (n >= 1). The suffix is split off at the last `:` only when it looks like a number or range;
 * otherwise the whole string is the path.
 * @param ref Raw reference from the model.
 * @returns The parsed reference, or null when it is malformed.
 */
export function parseFileRef(ref: string): FileRef | null {
  const idx = ref.lastIndexOf(':');
  const suffix = idx >= 0 ? ref.slice(idx + 1) : '';
  const m = idx >= 0 ? RANGE_SUFFIX.exec(suffix) : null;
  if (!m) return ref.length > 0 ? { path: ref, range: null } : null;
  const path = ref.slice(0, idx);
  if (path.length === 0) return null;
  const start = Number(m[1]);
  const end = m[2] === undefined ? start : Number(m[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (start < 1 || start > end) return null;
  return { path, range: { start, end } };
}

/**
 * Stored form of a reference: `path` or `path:start-end` (`path:n` becomes `path:n-n`).
 * @param ref A parsed reference.
 * @returns The normalized string.
 */
export function formatFileRef(ref: FileRef): string {
  return ref.range ? `${ref.path}:${ref.range.start}-${ref.range.end}` : ref.path;
}

/** Output after validation and caps. */
export interface ValidatedOutput {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  dropped: { risks: number; review_focus: number };
}

/**
 * Apply AC-44 to AC-49: drop malformed refs and refs outside the allowed paths (exact match), drop
 * risks left without a ref and focus items outside the allowed paths (both counted), then keep the
 * first 6 risks and 8 focus items. Focus lines outside changed ranges are kept (AC-47).
 * @param output Schema-valid model output.
 * @param allowed Allowed paths: PR files plus blast files.
 * @returns The validated output and the dropped counts.
 */
export function validateOutput(output: BriefModelOutput, allowed: ReadonlySet<string>): ValidatedOutput {
  const risks: Risk[] = [];
  let droppedRisks = 0;
  for (const r of output.risks) {
    const refs: string[] = [];
    for (const raw of r.file_refs) {
      const parsed = parseFileRef(raw);
      if (parsed && allowed.has(parsed.path)) refs.push(formatFileRef(parsed));
    }
    if (refs.length === 0) {
      droppedRisks += 1;
      continue;
    }
    risks.push({
      kind: r.kind,
      title: r.title,
      explanation: r.explanation,
      severity: r.severity,
      file_refs: refs,
    });
  }
  const focus: ReviewFocusItem[] = [];
  let droppedFocus = 0;
  for (const f of output.review_focus) {
    if (!allowed.has(f.file)) {
      droppedFocus += 1;
      continue;
    }
    focus.push({ file: f.file, line: f.line, reason: f.reason });
  }
  return {
    summary: output.summary,
    risks: risks.slice(0, MAX_RISKS),
    review_focus: focus.slice(0, MAX_REVIEW_FOCUS),
    dropped: { risks: droppedRisks, review_focus: droppedFocus },
  };
}

/** Inputs of `buildBriefRecord`. */
export interface BriefRecordParts {
  prId: string;
  headSha: string;
  /** ISO 8601 moment of generation, passed in by the use case. */
  generatedAt: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  missing: string[];
  validated: ValidatedOutput;
  intent: Intent | null;
  blast: BlastRadius | null;
}

/**
 * Assemble the stored record (no `stale`, which is computed on read); history is always empty (AC-50).
 * @param p The generation's results.
 * @returns The record as stored in `pr_brief.json`.
 */
export function buildBriefRecord(p: BriefRecordParts): Omit<PrBriefRecord, 'stale'> {
  return {
    pr_id: p.prId,
    head_sha: p.headSha,
    generated_at: p.generatedAt,
    model: p.model,
    tokens_in: p.tokensIn,
    tokens_out: p.tokensOut,
    cost_usd: p.costUsd,
    missing: p.missing,
    dropped: p.validated.dropped,
    brief: {
      summary: p.validated.summary,
      intent: p.intent,
      blast: p.blast,
      risks: { risks: p.validated.risks },
      review_focus: p.validated.review_focus,
      history: { history: [] },
    },
  };
}

/**
 * A stored brief is stale exactly when its head SHA differs from the current one (AC-55).
 * @param storedHead Head SHA the brief was generated for.
 * @param currentHead The PR's current head SHA.
 * @returns True when they differ.
 */
export function isStale(storedHead: string, currentHead: string): boolean {
  return storedHead !== currentHead;
}
