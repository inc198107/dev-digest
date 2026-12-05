#!/usr/bin/env node
/**
 * Step 3 helper of pr-self-review: check that one lane reviewer read every file of its lane
 * (SKILL.md §3) and, when its report is complete, store the lane's findings as
 * `<runDir>/lanes/<laneId>.json` for the merge.
 *
 * Usage: node .claude/skills/pr-self-review/scripts/check-lane.mjs <runDir|runId> <laneId> <reportFile>
 *
 * `reportFile` holds the reviewer's final JSON object `{ filesReviewed, coverage, findings }`
 * (write it with the Write tool: a shell heredoc can drop backslash escapes).
 * Exit codes: 0 = complete (findings stored), 1 = incomplete or invalid (re-run the lane once with
 * the printed reasons), 2 = usage or input error.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './lib/git.mjs';
import { checkLaneReport } from './lib/lanes.mjs';
import { readRunFile, resolveRunDir } from './lib/runs.mjs';

try {
  const [runArg, laneId, reportFile] = process.argv.slice(2);
  if (!runArg || !laneId || !reportFile) {
    throw new Error('usage: check-lane.mjs <runDir|runId> <laneId> <reportFile>');
  }
  const runDir = resolveRunDir(repoRoot(process.cwd()), runArg);
  const plan = readRunFile(runDir, 'plan.json');
  const lane = plan.lanes.find((/** @type {any} */ l) => l.id === laneId);
  if (!lane) throw new Error(`no lane "${laneId}" in ${join(runDir, 'plan.json')}`);

  /** @type {unknown} */
  let report;
  try {
    report = JSON.parse(readFileSync(reportFile, 'utf8'));
  } catch (err) {
    process.stdout.write(`INCOMPLETE ${laneId}: the report is not valid JSON (${err instanceof Error ? err.message : String(err)})\n`);
    process.exit(1);
  }

  const result = checkLaneReport(report, lane.files.map((/** @type {any} */ f) => f.path));
  if (!result.ok) {
    process.stdout.write(`INCOMPLETE ${laneId}:\n${result.errors.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
  }
  const dir = join(runDir, 'lanes');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${laneId}.json`);
  writeFileSync(out, `${JSON.stringify(result.findings, null, 2)}\n`);
  process.stdout.write(`OK ${laneId}: ${lane.files.length} file(s) covered, ${result.findings.length} finding(s) → ${out}\n`);
} catch (err) {
  process.stderr.write(`pr-self-review check-lane: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(2);
}
