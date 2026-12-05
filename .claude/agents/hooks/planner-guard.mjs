/**
 * PreToolUse hook for the implementation-planner subagent.
 * - Write: allowed only for `docs/plans/<name>.md` inside the project, so the
 *   planner can never create or change specs, code or configs.
 * - Agent / Task: allowed only for the read-only `researcher` and `Explore`
 *   agents, so spec or code writing cannot be delegated either.
 * Reads the hook JSON from stdin. Exit 0 = allow (no output), exit 2 = block
 * (one-line reason on stderr, which Claude Code feeds back to the agent).
 */

import path from 'node:path';

const READ_ONLY_AGENTS = new Set(['researcher', 'Explore']);

/**
 * Blocks the call: prints the reason and exits with code 2.
 * @param {string} reason One-line explanation shown to the agent.
 * @returns {never}
 */
function block(reason) {
  process.stderr.write(`planner-guard: blocked - ${reason}\n`);
  process.exit(2);
}

/**
 * Checks that a Write target is a Markdown file directly inside docs/plans/.
 * @param {unknown} filePath The raw `tool_input.file_path`.
 * @param {string} projectDir Absolute project root.
 * @returns {string | null} Rejection reason, or null when allowed.
 */
function checkWrite(filePath, projectDir) {
  if (typeof filePath !== 'string' || filePath.length === 0) return 'missing file_path';
  const plansDir = path.resolve(projectDir, 'docs', 'plans');
  const rel = path.relative(plansDir, path.resolve(projectDir, filePath));
  const inside = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  if (!inside || rel.includes(path.sep) || rel.includes('/')) {
    return `writes are limited to docs/plans/<feature>.md, got ${filePath}`;
  }
  return path.extname(rel).toLowerCase() === '.md' ? null : 'plan file must be a .md file';
}

/**
 * Checks that a delegated subagent is one of the read-only agents.
 * @param {unknown} subagentType The raw `tool_input.subagent_type`.
 * @returns {string | null} Rejection reason, or null when allowed.
 */
function checkAgent(subagentType) {
  const type = typeof subagentType === 'string' && subagentType ? subagentType : 'general-purpose';
  return READ_ONLY_AGENTS.has(type)
    ? null
    : `only read-only agents (${[...READ_ONLY_AGENTS].join(', ')}) may be delegated to, got ${type}`;
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    block('unparseable hook input');
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input?.cwd || process.cwd();
  const tool = input?.tool_name;
  let reason = null;
  if (tool === 'Write') reason = checkWrite(input?.tool_input?.file_path, projectDir);
  else if (tool === 'Agent' || tool === 'Task') reason = checkAgent(input?.tool_input?.subagent_type);
  if (reason) block(reason);
  process.exit(0);
});
