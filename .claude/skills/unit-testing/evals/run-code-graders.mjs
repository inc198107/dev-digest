#!/usr/bin/env node
/**
 * Local runner for this skill's eval graders.
 *
 * Reads `evals/<case>/graders/*.md` (the `claude plugin eval` format) and grades every run under an
 * iteration directory of the skill-creator workspace (`<iteration>/<case>/<config>[/run-N]/outputs/`).
 *
 * - `regex` graders are evaluated here with JavaScript RegExp, the same engine the CLI uses. Free.
 *   A file target whose `path` holds `*` or `?` is treated as a glob over `outputs/` (all matching files
 *   are searched together); the CLI documents globs only for `file_exists`, so prefer exact paths.
 * - `file_exists` graders are evaluated against the files in `outputs/`.
 * - `llm` graders are not evaluated here: their verdicts come from a judge and are read from
 *   `<run>/llm_grades.json` (`{ "<grader-name>": { "passed": boolean, "evidence": string } }`).
 *   A run whose llm verdicts are missing gets `pending_llm.json` instead of `grading.json`.
 * - `tool_used`, `tool_order`, `baseline` and non-file regex targets need the run transcript,
 *   which this workspace does not keep, so they are reported as pending too.
 *
 * Usage: node run-code-graders.mjs <iteration-dir>
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const EVALS_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Parses one scalar or flow value of the small YAML subset grader frontmatter uses.
 * @param {string} raw - The text after `key:`.
 * @returns {unknown} The parsed value.
 */
function parseYamlValue(raw) {
  const v = raw.trim();
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replaceAll("''", "'");
  if (v.startsWith('"') && v.endsWith('"')) return JSON.parse(v);
  if (v.startsWith('{') && v.endsWith('}')) {
    return Object.fromEntries(
      v
        .slice(1, -1)
        .split(',')
        .map((pair) => pair.split(/:(.*)/s))
        .map(([k, val]) => [k.trim(), parseYamlValue(val ?? '')]),
    );
  }
  if (v.startsWith('[') && v.endsWith(']')) {
    return v.slice(1, -1).split(',').map((item) => parseYamlValue(item)).filter((item) => item !== '');
  }
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

/**
 * Reads a grader file. Two regex layouts are accepted: the pattern in the body with a `# description`
 * comment in the frontmatter (the layout the course CI runs), or the pattern in a `pattern:` field with
 * the description in the body.
 * @param {string} file - Absolute path to `graders/<name>.md`.
 * @returns {{ name: string, fields: Record<string, unknown>, statement: string, pattern?: string }} The grader.
 */
function readGrader(file) {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: no frontmatter block`);
  const fields = {};
  const comments = [];
  for (const line of m[1].split('\n')) {
    const comment = line.match(/^\s*#\s?(.*)$/);
    if (comment) {
      comments.push(comment[1].trim());
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):(.*)$/);
    if (kv) fields[kv[1]] = parseYamlValue(kv[2]);
  }
  const name = file.split(/[\\/]/).pop().replace(/\.md$/, '');
  const body = m[2].trim();
  const description = comments.join(' ').trim();
  if (fields.type !== 'regex') return { name, fields, statement: description || body };
  const patternInBody = fields.pattern === undefined;
  return {
    name,
    fields,
    pattern: patternInBody ? body : String(fields.pattern),
    statement: description || (patternInBody ? `matches /${body}/` : body),
  };
}

/**
 * Returns the 1-based line number of a character offset.
 * @param {string} text - The searched text.
 * @param {number} offset - Character offset into `text`.
 * @returns {number} Line number.
 */
function lineAt(text, offset) {
  return text.slice(0, offset).split('\n').length;
}

/**
 * Finds every match, including overlapping ones, and returns the line each match ends on.
 * @param {RegExp} source - The grader's pattern.
 * @param {string} text - The target text.
 * @returns {number[]} Sorted unique end lines.
 */
function matchEndLines(source, text) {
  const sticky = new RegExp(source.source, source.flags.replace(/[gy]/g, '') + 'y');
  const lines = new Set();
  for (let i = 0; i < text.length; i++) {
    sticky.lastIndex = i;
    const hit = sticky.exec(text);
    if (hit) lines.add(lineAt(text, i + hit[0].length));
  }
  return [...lines].sort((a, b) => a - b);
}

/**
 * Converts a simple glob (`*`, `**`, `?`) to a RegExp over forward-slash paths.
 * @param {string} glob - The glob.
 * @returns {RegExp} Anchored pattern.
 */
function globToRegExp(glob) {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/?/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replaceAll('\u0000', '(?:.*/)?');
  return new RegExp(`^${body}$`);
}

/**
 * Lists files under a directory as forward-slash relative paths.
 * @param {string} dir - Root directory.
 * @returns {string[]} Relative paths.
 */
function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map((p) => String(p))
    .filter((p) => statSync(join(dir, p)).isFile())
    .map((p) => p.replaceAll('\\', '/'));
}

/**
 * Grades one `regex` grader against a run's outputs.
 * @param {{ fields: Record<string, unknown>, pattern: string }} grader - The grader.
 * @param {string} outputs - The run's outputs directory.
 * @returns {{ passed: boolean, evidence: string } | { pending: string }} Verdict or pending reason.
 */
function gradeRegex(grader, outputs) {
  const { flags = '', match = 'contains', target = 'last_message' } = grader.fields;
  const { pattern } = grader;
  let text;
  let where;
  if (typeof target === 'object' && target.source === 'file' && /[*?]/.test(String(target.path))) {
    const re = globToRegExp(String(target.path));
    const files = listFiles(outputs).filter((p) => re.test(p));
    if (!files.length) return { passed: false, evidence: `no produced file matches ${target.path}` };
    text = files.map((p) => readFileSync(join(outputs, p), 'utf8').replace(/\r\n/g, '\n')).join('\n');
    where = files.join(' + ');
  } else if (typeof target === 'object' && target.source === 'file') {
    const file = join(outputs, String(target.path));
    if (!existsSync(file)) return { passed: false, evidence: `target file ${target.path} was not produced` };
    text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    where = String(target.path);
  } else if (target === 'files') {
    text = listFiles(outputs).join('\n');
    where = 'the list of produced files';
  } else {
    return { pending: `regex target "${JSON.stringify(target)}" needs the run transcript` };
  }
  const re = new RegExp(String(pattern), String(flags));
  if (match === 'not_contains') {
    const lines = matchEndLines(re, text);
    return lines.length === 0
      ? { passed: true, evidence: `no match in ${where}` }
      : { passed: false, evidence: `${lines.length} match(es) in ${where}, ending on line(s) ${lines.join(', ')}` };
  }
  const count = String(match).match(/^count:(\d+)$/);
  if (count) {
    const n = [...text.matchAll(new RegExp(re.source, re.flags.replace('g', '') + 'g'))].length;
    return { passed: n === Number(count[1]), evidence: `${n} match(es) in ${where}, expected ${count[1]}` };
  }
  const hit = re.exec(text);
  if (!hit) return { passed: false, evidence: `no match in ${where}` };
  if (hit[0] === '') return { passed: true, evidence: `${where}: every lookahead condition of the pattern holds` };
  const snippet = hit[0].replace(/\x1b\[[\d;]*m/g, '').replace(/\s+/g, ' ').slice(0, 80);
  return { passed: true, evidence: `${where} line ${lineAt(text, hit.index)}: "${snippet}"` };
}

/**
 * Grades one `file_exists` grader against a run's outputs.
 * @param {{ fields: Record<string, unknown> }} grader - The grader.
 * @param {string} outputs - The run's outputs directory.
 * @returns {{ passed: boolean, evidence: string }} Verdict.
 */
function gradeFileExists(grader, outputs) {
  const { path, exists = true } = grader.fields;
  const re = globToRegExp(String(path));
  const found = listFiles(outputs).filter((p) => re.test(p));
  const wanted = exists !== false && exists !== 'false';
  return {
    passed: wanted ? found.length > 0 : found.length === 0,
    evidence: found.length ? `found: ${found.join(', ')}` : `no file matches ${path}`,
  };
}

/**
 * Lists the run directories of one configuration (`<config>/` itself, or its `run-N/` children).
 * @param {string} configDir - e.g. `<iteration>/<case>/with_skill`.
 * @returns {string[]} Run directories.
 */
function runDirs(configDir) {
  if (existsSync(join(configDir, 'outputs'))) return [configDir];
  return readdirSync(configDir)
    .filter((d) => /^run-\d+$/.test(d))
    .map((d) => join(configDir, d));
}

/**
 * Reads a JSON file, or returns undefined when it is missing.
 * @param {string} file - Path.
 * @returns {any} Parsed JSON or undefined.
 */
function readJson(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

/**
 * Grades every run of one case and refreshes the case's eval_metadata.json assertions.
 * @param {string} caseName - Case folder name.
 * @param {string} iterationDir - Workspace iteration directory.
 * @returns {string[]} Pending items, as printable lines.
 */
function gradeCase(caseName, iterationDir) {
  const caseRun = join(iterationDir, caseName);
  const graderDir = join(EVALS_DIR, caseName, 'graders');
  const graders = readdirSync(graderDir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => readGrader(join(graderDir, f)));

  const metaFile = join(caseRun, 'eval_metadata.json');
  const meta = readJson(metaFile) ?? { eval_name: caseName, prompt: '' };
  meta.assertions = graders.map((g) => g.statement);
  writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n');

  const pendingLines = [];
  for (const config of readdirSync(caseRun).filter((d) => statSync(join(caseRun, d)).isDirectory())) {
    for (const run of runDirs(join(caseRun, config))) {
      const outputs = join(run, 'outputs');
      const llmGrades = readJson(join(run, 'llm_grades.json')) ?? {};
      const expectations = [];
      const pending = [];
      for (const g of graders) {
        let verdict;
        if (g.fields.type === 'regex') verdict = gradeRegex(g, outputs);
        else if (g.fields.type === 'file_exists') verdict = gradeFileExists(g, outputs);
        else if (g.fields.type === 'llm' && llmGrades[g.name]) {
          verdict = { passed: Boolean(llmGrades[g.name].passed), evidence: `[llm judge] ${llmGrades[g.name].evidence}` };
        } else verdict = { pending: `${g.fields.type} grader needs a judge verdict in llm_grades.json` };

        if ('pending' in verdict) pending.push({ grader: g.name, type: g.fields.type, statement: g.statement, reason: verdict.pending });
        else expectations.push({ text: g.statement, passed: verdict.passed, evidence: verdict.evidence, grader: g.name, grader_type: g.fields.type });
      }

      const rel = relative(iterationDir, run).replaceAll('\\', '/');
      if (pending.length) {
        writeFileSync(join(run, 'pending_llm.json'), JSON.stringify({ run: rel, outputs: listFiles(outputs), pending }, null, 2) + '\n');
        pendingLines.push(...pending.map((p) => `${rel}: ${p.grader} (${p.reason})`));
        continue;
      }
      if (existsSync(join(run, 'pending_llm.json'))) unlinkSync(join(run, 'pending_llm.json'));

      const previous = readJson(join(run, 'grading.json')) ?? {};
      const timing = readJson(join(run, 'timing.json'));
      const passed = expectations.filter((e) => e.passed).length;
      const grading = {
        expectations,
        summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: Number((passed / expectations.length).toFixed(2)) },
        execution_metrics: previous.execution_metrics ?? {},
        timing: timing ? { executor_duration_seconds: timing.total_duration_seconds, total_duration_seconds: timing.total_duration_seconds } : previous.timing ?? {},
        grader_cost: {
          code: expectations.filter((e) => e.grader_type !== 'llm').length,
          llm: expectations.filter((e) => e.grader_type === 'llm').length,
        },
      };
      writeFileSync(join(run, 'grading.json'), JSON.stringify(grading, null, 2) + '\n');
      console.log(`${rel}: ${passed}/${expectations.length} (code ${grading.grader_cost.code}, llm ${grading.grader_cost.llm})`);
    }
  }
  return pendingLines;
}

const iterationDir = process.argv[2];
if (!iterationDir) {
  console.error('Usage: node run-code-graders.mjs <iteration-dir>');
  process.exit(2);
}
const cases = readdirSync(EVALS_DIR).filter(
  (d) => existsSync(join(EVALS_DIR, d, 'graders')) && existsSync(join(iterationDir, d)),
);
const pending = cases.flatMap((c) => gradeCase(c, iterationDir));
if (pending.length) {
  console.log(`\n${pending.length} grader verdict(s) pending (write llm_grades.json in the run dir, then rerun):`);
  for (const line of pending) console.log(`  ${line}`);
  process.exit(3);
}
