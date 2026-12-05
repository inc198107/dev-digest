/**
 * Completeness check of one lane reviewer's report (SKILL.md §3). The reviewer must say how many
 * files it opened and list every file of its lane in `coverage`, so a lane that answered without
 * reading its files is caught and re-run instead of being recorded as clean.
 */
import { validateFindings } from './verdict.mjs';

/**
 * @typedef {{ ok: true, findings: unknown[] } | { ok: false, errors: string[] }} LaneCheck
 */

/** Missing paths quoted in an error before the list is cut short. */
const MAX_LISTED = 10;

/**
 * Validate a lane report against the lane's file list.
 * @param {unknown} report Parsed JSON the reviewer returned: `{ filesReviewed, coverage, findings }`.
 * @param {string[]} laneFiles Repo-relative paths of the lane, from `plan.json`.
 * @returns {LaneCheck} The lane's findings (as returned) when the report is complete, otherwise the reasons it is not.
 */
export function checkLaneReport(report, laneFiles) {
  if (Array.isArray(report)) {
    return { ok: false, errors: ['the report is a bare array: return {"filesReviewed", "coverage", "findings"}'] };
  }
  if (!report || typeof report !== 'object') return { ok: false, errors: ['the report is not a JSON object'] };
  const r = /** @type {Record<string, unknown>} */ (report);
  /** @type {string[]} */
  const errors = [];

  const reviewed = r.filesReviewed;
  if (typeof reviewed !== 'number' || !Number.isInteger(reviewed) || reviewed < laneFiles.length) {
    errors.push(`"filesReviewed" is ${JSON.stringify(reviewed)} but the lane has ${laneFiles.length} file(s)`);
  }

  if (!Array.isArray(r.coverage)) {
    errors.push('"coverage" must be an array of {"path", "note"}, one entry per file of the lane');
  } else {
    const covered = new Set(
      r.coverage
        .filter((c) => c && typeof c.path === 'string' && typeof c.note === 'string' && c.note.trim() !== '')
        .map((c) => c.path),
    );
    const missing = laneFiles.filter((p) => !covered.has(p));
    if (missing.length > 0) {
      const listed = missing.slice(0, MAX_LISTED).join(', ');
      errors.push(`"coverage" has no note for ${missing.length} file(s): ${listed}${missing.length > MAX_LISTED ? ', …' : ''}`);
    }
  }

  if (!Array.isArray(r.findings)) {
    errors.push('"findings" must be an array ([] when nothing was found)');
  } else {
    try {
      validateFindings(r.findings);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, findings: /** @type {unknown[]} */ (r.findings) };
}
