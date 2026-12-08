/**
 * Project context rules (domain ring): which repo paths are context documents, in which order
 * they are listed and injected, and how tokens and "used by" counts add up. Pure functions, no I/O.
 */

import type { ContextOutlineGroup } from '@devdigest/shared';
import { GROUP_HEADINGS, GROUP_HEADING_PREFIX } from './constants.js';

/** Outcome of one guarded document read. Only `ok` carries text. */
export type ContextDocRead =
  | { kind: 'ok'; text: string; bytes: number }
  | { kind: 'missing' | 'too_large' | 'unreadable' | 'not_allowed' };

/** Why a document is not injected into a run (`SpecSkipReason` of the trace contract). */
export type SkipReason = 'missing' | 'too_large' | 'unreadable' | 'not_allowed' | 'no_clone';

/** A skill with its attached paths for one repo, in attach order. */
export interface SkillPaths {
  id: string;
  name: string;
  paths: string[];
}

/** An enabled-skill link set of one agent, as the "used by" count needs it. */
export interface AgentSkillLinks {
  agentId: string;
  skillIds: string[];
}

/** One path inherited by an agent from a skill. */
export interface InheritedPath {
  path: string;
  skill_id: string;
  skill_name: string;
}

/** A path with its token size; null when the document could not be counted. */
export interface TokenEntry {
  path: string;
  tokens: number | null;
}

/**
 * Decide whether a repo-relative path is a context document and of which type.
 * A document is a `.md` file (any case) with no empty, `.`/`..`, dot-prefixed or `node_modules`
 * segment, no backslash, NUL, drive letter or leading slash, that has a directory segment equal
 * (case-insensitively) to a configured folder; the type is the configured name of the outermost
 * such directory.
 * @param relPath Path relative to the clone root.
 * @param folders Configured folder names.
 * @returns The configured folder name, or null when the path is not a context document.
 */
export function contextTypeOf(relPath: string, folders: readonly string[]): string | null {
  if (relPath === '' || relPath.startsWith('/') || relPath.includes('\\') || relPath.includes('\0')) {
    return null;
  }
  if (relPath.length >= 2 && relPath[1] === ':') return null;
  const segments = relPath.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return null;
    if (seg.startsWith('.') || seg === 'node_modules') return null;
  }
  const file = segments[segments.length - 1] ?? '';
  if (!file.toLowerCase().endsWith('.md')) return null;
  const byLowerName = new Map<string, string>();
  for (const f of folders) {
    const key = f.toLowerCase();
    if (!byLowerName.has(key)) byLowerName.set(key, f);
  }
  for (const dir of segments.slice(0, -1)) {
    const hit = byLowerName.get(dir.toLowerCase());
    if (hit !== undefined) return hit;
  }
  return null;
}

/**
 * Order paths by UTF-16 code units, so the server and the client sort identically
 * (never `localeCompare`).
 * @param a First path.
 * @param b Second path.
 * @returns Negative, zero or positive, as an Array.sort comparator.
 */
export function comparePaths(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/**
 * The documents a run injects: the agent's own paths, then each skill's paths in link order,
 * the first occurrence of a path winning.
 * @param agentPaths The agent's attachments in attach order.
 * @param skills Enabled linked skills in link order, each with its attachments.
 * @returns Distinct paths in injection order.
 */
export function collectInjection(agentPaths: readonly string[], skills: readonly SkillPaths[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (p: string): void => {
    if (seen.has(p)) return;
    seen.add(p);
    out.push(p);
  };
  agentPaths.forEach(add);
  for (const skill of skills) skill.paths.forEach(add);
  return out;
}

/**
 * The documents an agent inherits from its skills, in injection order, without the paths the agent
 * attaches itself; a path two skills attach is listed once, under the first skill.
 * @param agentPaths The agent's own attachments.
 * @param skills Enabled linked skills in link order, each with its attachments.
 * @returns Inherited paths with the skill that brings each.
 */
export function inheritedFor(agentPaths: readonly string[], skills: readonly SkillPaths[]): InheritedPath[] {
  const seen = new Set<string>(agentPaths);
  const out: InheritedPath[] = [];
  for (const skill of skills) {
    for (const path of skill.paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      out.push({ path, skill_id: skill.id, skill_name: skill.name });
    }
  }
  return out;
}

/**
 * Sum of token sizes, each path counted once; entries without a size (missing) add nothing.
 * @param entries Paths with their token sizes.
 * @returns The total.
 */
export function totalTokens(entries: readonly TokenEntry[]): number {
  const seen = new Set<string>();
  let total = 0;
  for (const e of entries) {
    if (seen.has(e.path)) continue;
    seen.add(e.path);
    if (e.tokens !== null) total += e.tokens;
  }
  return total;
}

/**
 * How many distinct agents receive each path: through a direct attachment or through an enabled
 * linked skill that attaches it.
 * @param agentDocs Direct attachments of the repo.
 * @param skillDocs Skill attachments of the repo.
 * @param links Enabled skill ids per agent.
 * @returns Map from path to the number of agents; paths nobody receives are absent.
 */
export function usedByCounts(
  agentDocs: readonly { agentId: string; path: string }[],
  skillDocs: readonly { skillId: string; path: string }[],
  links: readonly AgentSkillLinks[],
): Map<string, number> {
  const agentsByPath = new Map<string, Set<string>>();
  const add = (path: string, agentId: string): void => {
    let set = agentsByPath.get(path);
    if (!set) {
      set = new Set();
      agentsByPath.set(path, set);
    }
    set.add(agentId);
  };
  for (const d of agentDocs) add(d.path, d.agentId);
  const agentsBySkill = new Map<string, string[]>();
  for (const link of links) {
    for (const skillId of link.skillIds) {
      const list = agentsBySkill.get(skillId) ?? [];
      list.push(link.agentId);
      agentsBySkill.set(skillId, list);
    }
  }
  for (const d of skillDocs) {
    for (const agentId of agentsBySkill.get(d.skillId) ?? []) add(d.path, agentId);
  }
  const counts = new Map<string, number>();
  for (const [path, set] of agentsByPath) counts.set(path, set.size);
  return counts;
}

/**
 * Paths of a save that are not already attached.
 * @param prev Stored paths.
 * @param next Paths of the incoming list.
 * @returns The paths of `next` missing from `prev`, in order.
 */
export function newlyAdded(prev: readonly string[], next: readonly string[]): string[] {
  const had = new Set(prev);
  return next.filter((p) => !had.has(p));
}

/** An attached path as the outline needs it: `type` is null for a missing file. */
export interface OutlineEntry {
  path: string;
  type: string | null;
  tokens: number | null;
  status: 'ok' | 'missing';
}

/** Documents of one type, with the trusted heading they are rendered under (SPEC-03). */
export interface ContextGroup<T> {
  type: string;
  heading: string;
  items: T[];
}

/**
 * The prompt heading of a document type: a fixed text for `specs`, `docs` and `insights`
 * (case-insensitive), otherwise "Project <type>" with the configured spelling. Built only from the
 * configured type and fixed texts, never from a path or document text.
 * @param type Configured folder name of the type.
 * @returns The heading text, without the `### ` marker.
 */
export function groupHeadingOf(type: string): string {
  const key = type.toLowerCase();
  const fixed = Object.hasOwn(GROUP_HEADINGS, key) ? GROUP_HEADINGS[key] : undefined;
  return fixed ?? `${GROUP_HEADING_PREFIX}${type}`;
}

/**
 * Group items by document type, groups in the order of the configured folders and items inside a
 * group in input order. A type that is not configured (defensive case) goes after the configured
 * ones, in order of first appearance. No empty groups.
 * @param items Items carrying their document `type`, in collection order.
 * @param folders Configured folder names, in configured order.
 * @returns The non-empty groups.
 */
export function groupByFolder<T extends { type: string }>(
  items: readonly T[],
  folders: readonly string[],
): ContextGroup<T>[] {
  const byType = new Map<string, ContextGroup<T>>();
  for (const item of items) {
    let group = byType.get(item.type);
    if (!group) {
      group = { type: item.type, heading: groupHeadingOf(item.type), items: [] };
      byType.set(item.type, group);
    }
    group.items.push(item);
  }
  const rank = (type: string): number => {
    const i = folders.indexOf(type);
    return i === -1 ? folders.length : i;
  };
  return [...byType.values()]
    .map((group, order) => ({ group, order }))
    .sort((a, b) => rank(a.group.type) - rank(b.group.type) || a.order - b.order)
    .map((x) => x.group);
}

/**
 * The "Serializes as" outline of what a run would inject: readable attachments only, each path
 * once (first occurrence), grouped like the run prompt, with a token subtotal per group.
 * @param entries Attachments in collection order.
 * @param folders Configured folder names.
 * @returns Groups in prompt order; empty when nothing is readable.
 */
export function outlineOf(entries: readonly OutlineEntry[], folders: readonly string[]): ContextOutlineGroup[] {
  const seen = new Set<string>();
  const readable: (OutlineEntry & { type: string })[] = [];
  for (const e of entries) {
    if (e.status !== 'ok' || e.type === null || seen.has(e.path)) continue;
    seen.add(e.path);
    readable.push({ ...e, type: e.type });
  }
  return groupByFolder(readable, folders).map((g) => ({
    type: g.type,
    heading: g.heading,
    tokens: g.items.reduce((sum, e) => sum + (e.tokens ?? 0), 0),
    paths: g.items.map((e) => e.path),
  }));
}

/**
 * Map a failed read to its trace skip reason.
 * @param kind A non-ok read kind, or `no_clone` when the repo has no clone.
 * @returns The skip reason (same vocabulary).
 */
export function skipReasonOf(kind: Exclude<ContextDocRead['kind'], 'ok'> | 'no_clone'): SkipReason {
  return kind;
}
