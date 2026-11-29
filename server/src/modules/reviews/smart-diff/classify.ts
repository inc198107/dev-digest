import type { SmartDiffRole } from '@devdigest/shared';
import { SMART_DIFF_RULES, type SmartDiffRule } from './constants.js';

/**
 * Check whether a rule matches a path.
 * @param rule - the rule to test
 * @param dirs - lowercase directory segments of the path
 * @param name - lowercase file name
 * @param haystack - `/` + the lowercase path
 * @returns true when any condition of the rule holds
 */
function matches(rule: SmartDiffRule, dirs: readonly string[], name: string, haystack: string): boolean {
  if (rule.dirs?.some((d) => dirs.includes(d))) return true;
  if (rule.pathContains?.some((p) => haystack.includes(p))) return true;
  if (rule.names?.includes(name)) return true;
  if (rule.namePrefixes?.some((p) => name.startsWith(p))) return true;
  if (rule.nameSuffixes?.some((s) => name.endsWith(s))) return true;
  if (rule.nameContains?.some((c) => name.includes(c))) return true;
  return false;
}

/**
 * Classify one changed file by its path into a smart diff role. Pure: no I/O. Rules are checked in
 * order boilerplate, tests, wiring, docs; anything else is `core`.
 * @param path - repo-relative file path (POSIX separators; backslashes are tolerated)
 * @returns the single role of the file
 */
export function classifyFile(path: string): SmartDiffRole {
  const lower = path.toLowerCase().split(String.fromCharCode(92)).join('/');
  const parts = lower.split('/');
  const name = parts.at(-1) ?? '';
  const dirs = parts.slice(0, -1);
  const haystack = `/${lower}`;
  for (const rule of SMART_DIFF_RULES) {
    if (matches(rule, dirs, name, haystack)) return rule.role;
  }
  return 'core';
}
