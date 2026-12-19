import type {
  FindingGroup,
  FindingRecord,
  GroupTake,
  MultiAgentColumnStatus,
  Severity,
} from '@devdigest/shared';

/**
 * Finding groups of a multi-agent run (domain ring, SPEC-06 AC-116 to AC-125, AC-131).
 * Pure and deterministic: no model call, no clock; `accepted_at`/`dismissed_at` are never read, so
 * a user decision cannot move a finding between groups. Strings are compared with `<`/`>`.
 */

/** Largest line gap at which two findings of one file still match (AC-116). */
const MAX_LINE_GAP = 3;

/** Shortest word that counts in a title comparison (AC-116). */
const MIN_WORD_LENGTH = 3;

/** Sort weight of a severity, higher is worse. */
const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

/** One column of the multi-agent run as the grouping sees it. */
export interface GroupingColumn {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  status: MultiAgentColumnStatus;
  findings: FindingRecord[];
}

/** A finding with where it came from, used while the groups are built. */
interface Candidate {
  finding: FindingRecord;
  columnIndex: number;
  findingIndex: number;
}

/** A group while it is built. */
interface DraftGroup {
  first: FindingRecord;
  members: Candidate[];
  order: number;
}

/**
 * Distinct lower-cased runs of letters and digits that are 3 or more characters long (AC-116).
 *
 * @param title A finding title.
 * @returns The set of words.
 */
export function titleWords(title: string): Set<string> {
  const words = new Set<string>();
  for (const match of title.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
    if (match[0].length >= MIN_WORD_LENGTH) words.add(match[0]);
  }
  return words;
}

/**
 * Whether two findings of different agent runs match (AC-116, D14 c): same file; line ranges
 * overlap or are at most 3 lines apart; same category, or the titles share at least half of the
 * distinct words of the title with fewer words (no words at all counts as satisfied).
 *
 * @param a First finding.
 * @param b Second finding.
 * @returns True when they match.
 */
export function findingsMatch(a: FindingRecord, b: FindingRecord): boolean {
  if (a.file !== b.file) return false;
  const gap = Math.max(a.start_line, b.start_line) - Math.min(a.end_line, b.end_line);
  if (gap > MAX_LINE_GAP) return false;
  if (a.category === b.category) return true;
  const wordsA = titleWords(a.title);
  const wordsB = titleWords(b.title);
  let shared = 0;
  for (const w of wordsA) if (wordsB.has(w)) shared += 1;
  return shared >= Math.min(wordsA.size, wordsB.size) / 2;
}

/**
 * Compares two strings without locale rules.
 *
 * @param a First string.
 * @param b Second string.
 * @returns Negative, zero or positive like a sort comparator.
 */
function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/**
 * Builds the groups of a multi-agent run (AC-117, AC-118, AC-120 to AC-125).
 * Findings are visited by severity (CRITICAL first), file, start line, column order, then their
 * index in the column. Each joins the first group whose first finding matches it and that has no
 * finding of the same column yet; otherwise it starts a group. The result is sorted by highest
 * severity, then more flagging agents, then file, start line, then build order.
 *
 * @param columns The run's columns in column order.
 * @returns The groups; every input finding is in exactly one, unchanged.
 */
export function buildFindingGroups(columns: readonly GroupingColumn[]): FindingGroup[] {
  const candidates: Candidate[] = [];
  columns.forEach((col, columnIndex) => {
    col.findings.forEach((finding, findingIndex) => {
      candidates.push({ finding, columnIndex, findingIndex });
    });
  });
  candidates.sort(
    (a, b) =>
      SEVERITY_RANK[b.finding.severity] - SEVERITY_RANK[a.finding.severity] ||
      compareText(a.finding.file, b.finding.file) ||
      a.finding.start_line - b.finding.start_line ||
      a.columnIndex - b.columnIndex ||
      a.findingIndex - b.findingIndex,
  );

  const drafts: DraftGroup[] = [];
  for (const cand of candidates) {
    const target = drafts.find(
      (g) =>
        findingsMatch(g.first, cand.finding) &&
        !g.members.some((m) => m.columnIndex === cand.columnIndex),
    );
    if (target) target.members.push(cand);
    else drafts.push({ first: cand.finding, members: [cand], order: drafts.length });
  }

  const groups = drafts.map((draft) => ({ draft, group: toGroup(draft, columns) }));
  groups.sort(
    (a, b) =>
      SEVERITY_RANK[b.group.max_severity] - SEVERITY_RANK[a.group.max_severity] ||
      b.group.flagged_count - a.group.flagged_count ||
      compareText(a.group.file, b.group.file) ||
      a.group.start_line - b.group.start_line ||
      a.draft.order - b.draft.order,
  );
  return groups.map((g) => g.group);
}

/**
 * Turns a draft into the contract shape (AC-120 to AC-124).
 *
 * @param draft The built group.
 * @param columns The run's columns in column order.
 * @returns The group with one take per column.
 */
function toGroup(draft: DraftGroup, columns: readonly GroupingColumn[]): FindingGroup {
  const findings = draft.members.map((m) => m.finding);
  let maxSeverity: Severity = draft.first.severity;
  const severities = new Set<Severity>();
  let startLine = draft.first.start_line;
  let endLine = draft.first.end_line;
  for (const f of findings) {
    severities.add(f.severity);
    if (SEVERITY_RANK[f.severity] > SEVERITY_RANK[maxSeverity]) maxSeverity = f.severity;
    if (f.start_line < startLine) startLine = f.start_line;
    if (f.end_line > endLine) endLine = f.end_line;
  }

  const takes: GroupTake[] = columns.map((col, columnIndex) => {
    const member = draft.members.find((m) => m.columnIndex === columnIndex);
    const base = { run_id: col.run_id, agent_id: col.agent_id, agent_name: col.agent_name };
    if (member) {
      return {
        ...base,
        stance: 'flagged',
        finding_id: member.finding.id,
        severity: member.finding.severity,
        run_status: col.status,
      };
    }
    return {
      ...base,
      stance: col.status === 'done' ? 'did_not_flag' : 'no_result',
      finding_id: null,
      severity: null,
      run_status: col.status,
    };
  });

  return {
    id: draft.first.id,
    file: draft.first.file,
    start_line: startLine,
    end_line: endLine,
    title: draft.first.title,
    max_severity: maxSeverity,
    flagged_count: findings.length,
    is_conflict: takes.some((t) => t.stance === 'did_not_flag') || severities.size > 1,
    findings,
    takes,
  };
}
