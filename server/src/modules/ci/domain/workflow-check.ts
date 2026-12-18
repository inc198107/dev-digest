import { LineCounter, isAlias, isMap, isPair, isScalar, isSeq, parseDocument } from 'yaml';
import type { Document, Node, Pair } from 'yaml';
import type { CiPostAs, CiWorkflowViolation } from '@devdigest/shared';

/**
 * Safety check of a workflow text (domain ring, pure; AC-26, D9, D14).
 * One implementation serves the preview route, install and zip.
 */

/** Secrets the workflow may reference. */
const ALLOWED_SECRETS: ReadonlySet<string> = new Set(['OPENROUTER_API_KEY', 'GITHUB_TOKEN']);

/** Header of an action reference that is pinned to a full commit SHA. */
const PINNED_USES = /@[0-9a-fA-F]{40}$/;

/**
 * Properties of the `github` context that no pull request author controls; any other use of `github`
 * (`github.event`, `github.head_ref`, `toJSON(github)`, a bare `github`) counts as untrusted.
 */
const SAFE_GITHUB_PROPS = 'repository|repository_owner|run_id|run_number|run_attempt|sha|server_url|workflow|event_name';

/** A reference to the `github` context that is not a property from the safe list. */
const UNTRUSTED_REF = new RegExp(
  `\\bgithub\\b(?!\\s*(?:\\.\\s*(?:${SAFE_GITHUB_PROPS})\\b(?!\\s*[.[])|\\[\\s*['"](?:${SAFE_GITHUB_PROPS})['"]\\s*\\]))`,
  'i',
);

/** Accepted operand pairs of the fork guard, lowercase and without spaces. */
const FORK_GUARDS: readonly (readonly [string, string])[] = [
  ['github.event.pull_request.head.repo.full_name', 'github.repository'],
  ['github.event.pull_request.head.repo.id', 'github.event.pull_request.base.repo.id'],
];

/**
 * Lists the `${{ … }}` expressions of a text.
 *
 * @param text The text to scan.
 * @returns The expression bodies, in order.
 */
function expressionsOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf('${{', from);
    if (start < 0) break;
    const end = text.indexOf('}}', start + 3);
    if (end < 0) break;
    out.push(text.slice(start + 3, end));
    from = end + 2;
  }
  return out;
}

/**
 * Finds the names of the secrets an expression references; a non-literal reference is reported as `*`.
 *
 * @param expression The expression body.
 * @returns The referenced secret names.
 */
function secretsIn(expression: string): string[] {
  const names: string[] = [];
  const dotted = /\bsecrets\s*\.\s*([A-Za-z_][A-Za-z0-9_-]*)/gi;
  const bracketed = /\bsecrets\s*\[\s*(?:'([^']*)'|"([^"]*)")\s*\]/gi;
  const anyBracket = /\bsecrets\s*\[/gi;
  const bare = /\bsecrets\b(?!\s*[.[])/i;
  let literalBrackets = 0;
  for (const m of expression.matchAll(dotted)) names.push(m[1] ?? '');
  for (const m of expression.matchAll(bracketed)) {
    names.push(m[1] ?? m[2] ?? '');
    literalBrackets += 1;
  }
  const allBrackets = [...expression.matchAll(anyBracket)].length;
  if (allBrackets > literalBrackets) names.push('*');
  if (bare.test(expression)) names.push('*');
  return names;
}

/**
 * Normalizes a condition operand: lowercase, no whitespace.
 *
 * @param operand The operand text.
 * @returns The normalized operand.
 */
function normalizeOperand(operand: string): string {
  return operand.replace(/\s+/g, '').toLowerCase();
}

/**
 * Tells whether a job condition holds the fork guard: a conjunct that compares the head repository
 * with the base repository. A condition with `||` never counts.
 *
 * @param condition The `if:` value, with or without the `${{ }}` wrapper.
 * @returns True when the guard is present.
 */
function hasForkGuard(condition: string): boolean {
  let body = condition.trim();
  const wrapped = /^\$\{\{([\s\S]*)\}\}$/.exec(body);
  if (wrapped) body = (wrapped[1] ?? '').trim();
  if (body.includes('||')) return false;
  return body.split('&&').some((part) => {
    const sides = part.split('==');
    if (sides.length !== 2) return false;
    const left = normalizeOperand(sides[0] ?? '');
    const right = normalizeOperand(sides[1] ?? '');
    return FORK_GUARDS.some(([a, b]) => (left === a && right === b) || (left === b && right === a));
  });
}

/**
 * Follows a YAML alias to the node it names; any other node is returned as it is.
 *
 * @param node The node, possibly an alias.
 * @param doc The document that owns the anchors.
 * @returns The target node, or undefined for an alias with no anchor.
 */
function deref(node: unknown, doc: Document): unknown {
  return isAlias(node) ? node.resolve(doc) : node;
}

/**
 * Lists the pairs of a map the way a YAML consumer sees them: an alias is followed and the pairs
 * merged in through a `<<` key follow the map's own pairs, so a lookup by key finds the own pair first.
 *
 * @param node The map node, possibly an alias.
 * @param doc The document that owns the anchors.
 * @param depth Recursion guard for nested merges.
 * @returns The own pairs, then the merged ones; empty when the node is not a map.
 */
function entriesOf(node: unknown, doc: Document, depth = 0): Pair[] {
  const target = deref(node, doc);
  if (!isMap(target) || depth > 8) return [];
  const own: Pair[] = [];
  const merged: Pair[] = [];
  for (const item of target.items) {
    if (isScalar(item.key) && item.key.value === '<<') {
      const source = deref(item.value, doc);
      const sources = isSeq(source) ? source.items : [source];
      for (const s of sources) merged.push(...entriesOf(s, doc, depth + 1));
    } else {
      own.push(item);
    }
  }
  return [...own, ...merged];
}

/**
 * Finds every pair with a key in the entries of a map (the own pair and the merged ones).
 *
 * @param node The map node, possibly an alias.
 * @param doc The document that owns the anchors.
 * @param key The key to look for.
 * @returns The matching pairs, own first.
 */
function pairsNamed(node: unknown, doc: Document, key: string): Pair[] {
  return entriesOf(node, doc).filter((p) => isScalar(p.key) && p.key.value === key);
}

/**
 * Tells whether a `permissions` value is exactly the expected pair (an alias is followed).
 *
 * @param value The `permissions` value node.
 * @param doc The document that owns the anchors.
 * @param expected The expected permission pair.
 * @returns True for a map with exactly the expected keys and values.
 */
function permissionsMatch(value: unknown, doc: Document, expected: Record<string, string>): boolean {
  const target = deref(value, doc);
  if (!isMap(target)) return false;
  const plain = target.toJSON() as Record<string, unknown>;
  const keys = Object.keys(plain);
  return keys.length === 2 && keys.every((k) => expected[k] === plain[k]);
}

/**
 * Walks every pair of a parsed document.
 *
 * @param node The node to start from.
 * @param visit Called for each pair.
 */
function walkPairs(node: unknown, visit: (pair: Pair) => void): void {
  if (isMap(node)) {
    for (const item of node.items) {
      visit(item);
      walkPairs(item.value, visit);
    }
  } else if (isSeq(node)) {
    for (const item of node.items) walkPairs(item, visit);
  }
}

/**
 * Walks every scalar string of a parsed document.
 *
 * @param node The node to start from.
 * @param visit Called for each string scalar.
 */
function walkStrings(node: unknown, visit: (node: Node, value: string) => void): void {
  if (isScalar(node)) {
    if (typeof node.value === 'string') visit(node, node.value);
  } else if (isMap(node)) {
    for (const item of node.items) {
      walkStrings(item.key, visit);
      walkStrings(item.value, visit);
    }
  } else if (isSeq(node)) {
    for (const item of node.items) walkStrings(item, visit);
  }
}

/**
 * Checks the unreadable-YAML case on the raw text: the rules that do not need a parse tree (D14).
 *
 * @param text The workflow text.
 * @param errorMessage The first parser error.
 * @returns The violations.
 */
function checkRaw(text: string, errorMessage: string): CiWorkflowViolation[] {
  const out: CiWorkflowViolation[] = [];
  const lines = text.split('\n');
  const reason = errorMessage.split('\n')[0] ?? '';
  out.push({ rule: 'permissions', line: null, message: `Workflow is not valid YAML: ${reason}` });
  out.push({ rule: 'fork_guard', line: null, message: `Workflow is not valid YAML: ${reason}` });
  let runIndent = -1;
  lines.forEach((raw, index) => {
    const line = index + 1;
    const indent = raw.length - raw.trimStart().length;
    if (/^\s*pull_request_target\b|[\s[,{-]pull_request_target\b/.test(raw)) {
      out.push({ rule: 'pull_request_target', line, message: 'The workflow must not use the pull_request_target trigger' });
    }
    for (const expr of expressionsOf(raw)) {
      for (const name of secretsIn(expr)) {
        if (!ALLOWED_SECRETS.has(name)) {
          out.push({ rule: 'foreign_secret', line, message: `The workflow reads a secret other than OPENROUTER_API_KEY and GITHUB_TOKEN` });
        }
      }
    }
    const inRunBlock = runIndent >= 0 && raw.trim() !== '' && indent > runIndent;
    if (runIndent >= 0 && raw.trim() !== '' && indent <= runIndent) runIndent = -1;
    const runKey = /^(\s*)(?:-\s+)?run\s*:([\s\S]*)$/.exec(raw);
    if (runKey) {
      const value = (runKey[2] ?? '').trim();
      if (/^[|>]/.test(value) || value === '') runIndent = indent;
      else if (expressionsOf(value).some((e) => UNTRUSTED_REF.test(e))) {
        out.push({ rule: 'untrusted_interpolation', line, message: 'A run value interpolates github.event or github.head_ref' });
      }
    } else if (inRunBlock && expressionsOf(raw).some((e) => UNTRUSTED_REF.test(e))) {
      out.push({ rule: 'untrusted_interpolation', line, message: 'A run value interpolates github.event or github.head_ref' });
    }
  });
  return out;
}

/**
 * Checks a workflow text against the safety rules of AC-26.
 *
 * @param text The workflow text, generated or edited.
 * @param postAs The posting mode that decides the expected `pull-requests` permission.
 * @returns One violation per breach, with a 1-based line or null; empty for a clean workflow.
 */
export function checkWorkflow(text: string, postAs: CiPostAs): CiWorkflowViolation[] {
  const lineCounter = new LineCounter();
  const doc: Document = parseDocument(text, { lineCounter });
  const firstError = doc.errors[0];
  if (firstError) return checkRaw(text, firstError.message);

  const lineOf = (node: unknown): number | null => {
    const range = (node as { range?: [number, number, number] | null } | null | undefined)?.range;
    return range ? lineCounter.linePos(range[0]).line : null;
  };
  const out: CiWorkflowViolation[] = [];
  const root = doc.contents;

  for (const pair of pairsNamed(root, doc, 'on')) {
    const on = deref(pair.value, doc);
    const flag = (node: unknown): void => {
      out.push({ rule: 'pull_request_target', line: lineOf(node) ?? lineOf(pair.key), message: 'The workflow must not use the pull_request_target trigger' });
    };
    if (isScalar(on) && on.value === 'pull_request_target') flag(on);
    else if (isSeq(on)) {
      for (const raw of on.items) {
        const item = deref(raw, doc);
        if (isScalar(item) && item.value === 'pull_request_target') flag(raw);
      }
    } else if (isMap(on)) {
      for (const item of entriesOf(on, doc)) if (isScalar(item.key) && item.key.value === 'pull_request_target') flag(item.key);
    }
  }

  const expected = { contents: 'read', 'pull-requests': postAs === 'none' ? 'read' : 'write' };
  const rootPermissions = pairsNamed(root, doc, 'permissions');
  const permissions = rootPermissions[0];
  const permissionsOk = rootPermissions.length > 0 && rootPermissions.every((p) => permissionsMatch(p.value, doc, expected));
  if (!permissionsOk) {
    out.push({
      rule: 'permissions',
      line: permissions ? lineOf(permissions.key) : null,
      message: `Top-level permissions must be exactly contents: read and pull-requests: ${expected['pull-requests']}`,
    });
  }

  walkPairs(root, (pair) => {
    if (isScalar(pair.key) && pair.key.value === 'uses') {
      const value = isScalar(pair.value) && typeof pair.value.value === 'string' ? pair.value.value.trim() : '';
      if (!PINNED_USES.test(value)) {
        out.push({ rule: 'unpinned_action', line: lineOf(pair.key), message: `Action ${value || '(unreadable)'} is not pinned to a 40-character commit SHA` });
      }
    }
  });

  walkStrings(root, (node, value) => {
    for (const expr of expressionsOf(value)) {
      for (const name of secretsIn(expr)) {
        if (!ALLOWED_SECRETS.has(name)) {
          out.push({ rule: 'foreign_secret', line: lineOf(node), message: 'The workflow reads a secret other than OPENROUTER_API_KEY and GITHUB_TOKEN' });
        }
      }
    }
  });

  walkPairs(root, (pair) => {
    if (!(isScalar(pair.key) && pair.key.value === 'run')) return;
    const runValue = deref(pair.value, doc);
    if (!isScalar(runValue) || typeof runValue.value !== 'string') return;
    if (expressionsOf(runValue.value).some((e) => UNTRUSTED_REF.test(e))) {
      out.push({ rule: 'untrusted_interpolation', line: lineOf(pair.value), message: 'A run value interpolates github.event or github.head_ref' });
    }
  });

  const jobsPair = pairsNamed(root, doc, 'jobs')[0];
  let jobCount = 0;
  for (const job of entriesOf(jobsPair?.value, doc)) {
    if (!isPair(job)) continue;
    jobCount += 1;
    const body = deref(job.value, doc);
    const jobPermissions = pairsNamed(body, doc, 'permissions');
    const badPermissions = jobPermissions.find((p) => !permissionsMatch(p.value, doc, expected));
    if (badPermissions) {
      out.push({
        rule: 'permissions',
        line: lineOf(badPermissions.key),
        message: `Job-level permissions must be exactly contents: read and pull-requests: ${expected['pull-requests']}`,
      });
    }
    const cond = pairsNamed(body, doc, 'if')[0];
    const condValue = deref(cond?.value, doc);
    const text2 = isScalar(condValue) ? String(condValue.value ?? '') : '';
    if (!hasForkGuard(text2)) {
      out.push({ rule: 'fork_guard', line: lineOf(job.key), message: 'Every job needs an if: that runs only when the head repository is the base repository' });
    }
  }
  if (jobCount === 0) {
    out.push({ rule: 'fork_guard', line: null, message: 'The workflow has no job with a fork guard' });
  }
  return out;
}
