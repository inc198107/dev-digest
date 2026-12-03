import { OUTPUT_LANGUAGE_RULE, wrapUntrusted } from '@devdigest/reviewer-core';
import type {
  ChatMessage,
  IntentConfidence,
  IntentSource,
  IntentSourceKind,
  PrIntentRecord,
} from '@devdigest/shared';
import {
  CHARS_PER_TOKEN,
  DOC_DIRS,
  DOC_EXTENSIONS,
  INTENT_CLASSIFIER_SYSTEM_PROMPT,
  MAX_DESCRIPTION_CHARS,
  MAX_FILES,
  MAX_HUNK_HEADER_CHARS,
  MAX_HUNK_HEADERS_PER_FILE,
  MAX_ISSUE_REFERENCES,
  MAX_PARSE_CHARS,
  MAX_REFERENCES,
  MAX_REFERENCE_CHARS,
  MAX_REF_LABEL_CHARS,
  MAX_REF_LENGTH,
  MAX_TITLE_CHARS,
  MAX_TOTAL_REFERENCE_CHARS,
  MODULE_DOC_DIRS,
} from './constants.js';

/**
 * Intent domain (domain ring): pure rules, no I/O, no clock, no randomness.
 * Input shaping (hunk headers only), reference parsing, budgets, confidence ceiling and the
 * classifier message builder.
 */

/** Intent as persisted: the contract record without `stale`, which the service computes. */
export type StoredIntent = Omit<PrIntentRecord, 'stale'>;

/** The repository a PR belongs to; used to recognise same-repo links. */
export interface RepoIdentity {
  owner: string;
  name: string;
}

/** A changed file as stored: `patch` may be null (binary or too large). */
export interface ChangedFileInput {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** A changed file shaped for the classifier: counts and hunk headers, never change bodies. */
export interface ShapedFile {
  path: string;
  additions: number;
  deletions: number;
  hunks: string[];
}

/** A reference taken from the PR description, in order of appearance. */
export type ParsedReference =
  | { kind: 'repo_file'; ref: string }
  | { kind: 'issue' | 'pull_request'; ref: string; owner: string; repo: string; number: number }
  | { kind: 'url'; ref: string };

/** A reference that was found but will not be read, with the reason. */
export interface RejectedReference {
  ref: string;
  reason: string;
}

/** Result of {@link parseReferences}. */
export interface ParsedReferences {
  references: ParsedReference[];
  rejected: RejectedReference[];
}

/** Result of a path or URL guard. */
export type GuardResult = { ok: true; value: string } | { ok: false; reason: string };

/** The content of one reference as read by the service, before budgets. */
export interface LoadedDocument {
  kind: Exclude<IntentSourceKind, 'description' | 'file_list'>;
  ref: string;
  content: string;
  /** True when the reader already cut the content (for example a size cap). */
  truncated?: boolean;
}

/** A reference after budgets: what is actually sent to the classifier. */
export interface BudgetedDocument {
  kind: LoadedDocument['kind'];
  ref: string;
  content: string;
  status: 'used' | 'truncated' | 'skipped';
  chars: number;
}

/** Metadata of one prompt section for logging; carries no content. */
export interface PromptSectionInfo {
  name: string;
  source: string;
  chars: number;
  tokens_est: number;
}

/** Estimated input saving against sending the full diff. All token values are estimates. */
export interface SavingsEstimate {
  fullDiffTokens: number;
  inputTokens: number;
  savedTokens: number;
  savedPct: number;
  estimated: true;
}

const CONFIDENCE_ORDER: Record<IntentConfidence, number> = { low: 0, medium: 1, high: 2 };

/**
 * Estimate tokens from a character count (chars / 4, rounded up). An estimate, not a tokenizer.
 * @param chars Number of characters.
 * @returns Estimated token count.
 */
export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / CHARS_PER_TOKEN);
}

/**
 * Keep only the `@@` hunk header lines of a unified-diff patch. Added, removed and context
 * lines are never returned.
 * @param patch Unified diff of one file, or null.
 * @returns At most `MAX_HUNK_HEADERS_PER_FILE` header lines, each clipped in length.
 */
export function hunkHeaders(patch: string | null): string[] {
  if (!patch) return [];
  const headers: string[] = [];
  for (const line of patch.split(/\r?\n/)) {
    if (!line.startsWith('@@')) continue;
    headers.push(line.slice(0, MAX_HUNK_HEADER_CHARS));
    if (headers.length >= MAX_HUNK_HEADERS_PER_FILE) break;
  }
  return headers;
}

/**
 * Shape changed files for the classifier: path, counts and hunk headers only.
 * @param files Changed files as stored (patch may be null).
 * @returns At most `MAX_FILES` shaped files, in input order.
 */
export function shapeFiles(files: readonly ChangedFileInput[]): ShapedFile[] {
  return files.slice(0, MAX_FILES).map((f) => ({
    path: f.path,
    additions: f.additions,
    deletions: f.deletions,
    hunks: hunkHeaders(f.patch),
  }));
}

/**
 * Normalise and validate a repo-relative path (structure only; see {@link isAllowlistedDocPath}).
 * Backslashes become slashes; absolute paths, `..` segments, NUL and control characters, and empty
 * paths are rejected.
 * @param path Candidate path.
 * @returns The normalised path or the rejection reason.
 */
export function guardRepoPath(path: string): GuardResult {
  if (path.includes('\0')) return { ok: false, reason: 'path contains NUL' };
  if (/[\x01-\x1f\x7f]/.test(path)) return { ok: false, reason: 'path contains control characters' };
  const slashed = path.replaceAll('\\', '/').trim();
  if (slashed === '') return { ok: false, reason: 'empty path' };
  if (slashed.length > MAX_REF_LENGTH) return { ok: false, reason: 'path too long' };
  if (slashed.startsWith('/') || /^[a-zA-Z]:/.test(slashed)) {
    return { ok: false, reason: 'absolute path' };
  }
  const segments: string[] = [];
  for (const segment of slashed.split('/')) {
    if (segment === '..') return { ok: false, reason: 'path traversal' };
    if (segment === '' || segment === '.') continue;
    segments.push(segment);
  }
  if (segments.length === 0) return { ok: false, reason: 'empty path' };
  return { ok: true, value: segments.join('/') };
}

/**
 * Check a normalised path against the document allowlist: first segment in `DOC_DIRS` or
 * `<module>/docs|specs`, with a `.md`, `.mdx` or `.txt` extension.
 * @param path Normalised repo-relative path (output of {@link guardRepoPath}).
 * @returns True when the path may be read as a document.
 */
export function isAllowlistedDocPath(path: string): boolean {
  const lower = path.toLowerCase();
  if (!DOC_EXTENSIONS.some((ext) => lower.endsWith(ext))) return false;
  const segments = lower.split('/');
  if (segments.length < 2) return false;
  const first = segments[0] ?? '';
  const second = segments[1] ?? '';
  const isDocDir = (DOC_DIRS as readonly string[]).includes(first);
  const isModuleDocDir = segments.length >= 3 && (MODULE_DOC_DIRS as readonly string[]).includes(second);
  return isDocDir || isModuleDocDir;
}

/**
 * Validate an external URL structurally: parseable, https only, no credentials. Network-level
 * checks (private addresses, redirects) belong to the fetcher.
 * @param url Candidate URL.
 * @returns The normalised URL or the rejection reason.
 */
export function guardUrl(url: string): GuardResult {
  if (url.length > MAX_REF_LENGTH) return { ok: false, reason: 'URL too long' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: 'invalid URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'only https URLs are allowed' };
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'URL contains credentials' };
  }
  if (parsed.hostname === '') return { ok: false, reason: 'URL has no host' };
  return { ok: true, value: parsed.href };
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const PATH_RE =
  /(?<![\w/.:@~-])(\/?(?:\.{1,2}\/)*[\w.-]+(?:\/[\w.@+-]+)+\.(?:md|mdx|txt))(?![\w/-]|\.\w)/gi;
const HASH_RE = /(?<![\w&/#])(?:\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?#(\d{1,9})(?!\w)/gi;

/**
 * Clip a reference for display in notes and labels.
 * @param ref Raw reference text.
 * @returns The text clipped to `MAX_REF_LABEL_CHARS`.
 */
function clipRef(ref: string): string {
  return ref.length > MAX_REF_LABEL_CHARS ? `${ref.slice(0, MAX_REF_LABEL_CHARS)}...` : ref;
}

interface Candidate {
  index: number;
  ref?: ParsedReference;
  rejected?: RejectedReference;
}

/**
 * Turn a repo path candidate into a repo_file reference or a rejection.
 * @param raw Candidate path as written.
 * @param index Position in the description.
 * @returns A candidate carrying either the reference or the rejection.
 */
function repoFileCandidate(raw: string, index: number): Candidate {
  const guarded = guardRepoPath(raw);
  if (!guarded.ok) return { index, rejected: { ref: clipRef(raw), reason: guarded.reason } };
  if (!isAllowlistedDocPath(guarded.value)) {
    return { index, rejected: { ref: clipRef(raw), reason: 'path is outside the documents allowlist' } };
  }
  return { index, ref: { kind: 'repo_file', ref: guarded.value } };
}

/**
 * Classify one URL from the description: same-repo blob, GitHub issue / PR, or external.
 * @param raw URL as written (may carry trailing punctuation).
 * @param index Position in the description.
 * @param repo The PR's repository.
 * @returns A candidate carrying either the reference or the rejection.
 */
function urlCandidate(raw: string, index: number, repo: RepoIdentity): Candidate {
  const trimmed = raw.replace(/[.,;:!?'"*_)\]}>]+$/, '');
  const guarded = guardUrl(trimmed);
  if (!guarded.ok) return { index, rejected: { ref: clipRef(trimmed), reason: guarded.reason } };
  const parsed = new URL(guarded.value);
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com' || host === 'www.github.com') {
    const segs = parsed.pathname.split('/').filter((s) => s !== '');
    const owner = segs[0];
    const name = segs[1];
    const kind = segs[2];
    if (owner && name && kind) {
      const sameRepo =
        owner.toLowerCase() === repo.owner.toLowerCase() && name.toLowerCase() === repo.name.toLowerCase();
      if (kind === 'blob' && sameRepo && segs.length >= 5) {
        let decoded: string;
        try {
          decoded = decodeURIComponent(segs.slice(4).join('/'));
        } catch {
          return { index, rejected: { ref: clipRef(trimmed), reason: 'invalid path encoding' } };
        }
        const file = repoFileCandidate(decoded, index);
        if (file.rejected) return { index, rejected: { ref: clipRef(trimmed), reason: file.rejected.reason } };
        return file;
      }
      const num = segs[3];
      if ((kind === 'issues' || kind === 'pull') && num && /^\d{1,9}$/.test(num)) {
        return {
          index,
          ref: {
            kind: kind === 'pull' ? 'pull_request' : 'issue',
            ref: `${owner}/${name}#${num}`,
            owner,
            repo: name,
            number: Number(num),
          },
        };
      }
    }
  }
  return { index, ref: { kind: 'url', ref: guarded.value } };
}

/**
 * Extract references from a PR description: allowlisted repo documents (relative paths or
 * same-repo blob URLs), GitHub issues / PRs (`#N`, `closes #N`, full URLs of any repo) and other
 * https URLs. Deduplicated, in order of appearance, capped at `MAX_REFERENCES` in total and
 * `MAX_ISSUE_REFERENCES` for issues / PRs. `#N` is typed `issue`; the reader may fall back to
 * a PR. Everything refused is returned in `rejected` with the reason.
 * @param body PR description (untrusted).
 * @param repo The PR's repository.
 * @returns Accepted references and rejected ones.
 */
export function parseReferences(body: string, repo: RepoIdentity): ParsedReferences {
  const text = body.slice(0, MAX_PARSE_CHARS);
  const candidates: Candidate[] = [];

  let masked = '';
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const index = m.index ?? 0;
    candidates.push(urlCandidate(m[0], index, repo));
    masked += text.slice(last, index) + ' '.repeat(m[0].length);
    last = index + m[0].length;
  }
  masked += text.slice(last);

  for (const m of masked.matchAll(PATH_RE)) {
    const raw = m[1];
    if (raw) candidates.push(repoFileCandidate(raw, m.index ?? 0));
  }
  for (const m of masked.matchAll(HASH_RE)) {
    const num = m[1];
    if (!num) continue;
    candidates.push({
      index: m.index ?? 0,
      ref: {
        kind: 'issue',
        ref: `${repo.owner}/${repo.name}#${num}`,
        owner: repo.owner,
        repo: repo.name,
        number: Number(num),
      },
    });
  }
  candidates.sort((a, b) => a.index - b.index);

  const references: ParsedReference[] = [];
  const rejected: RejectedReference[] = [];
  const seen = new Set<string>();
  let issueCount = 0;
  for (const c of candidates) {
    if (c.rejected) {
      rejected.push(c.rejected);
      continue;
    }
    const ref = c.ref;
    if (!ref) continue;
    const key = (ref.kind === 'issue' || ref.kind === 'pull_request' ? ref.ref : `${ref.kind}:${ref.ref}`).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const isIssue = ref.kind === 'issue' || ref.kind === 'pull_request';
    if (isIssue && issueCount >= MAX_ISSUE_REFERENCES) {
      rejected.push({ ref: clipRef(ref.ref), reason: `more than ${MAX_ISSUE_REFERENCES} issue/PR references` });
      continue;
    }
    if (references.length >= MAX_REFERENCES) {
      rejected.push({ ref: clipRef(ref.ref), reason: `more than ${MAX_REFERENCES} references` });
      continue;
    }
    if (isIssue) issueCount += 1;
    references.push(ref);
  }
  return { references, rejected };
}

/**
 * Apply the per-reference and total content budgets in order.
 * @param docs Reference contents as read, in order of appearance.
 * @returns Budgeted documents; cut ones are `truncated`, those past the total budget `skipped`.
 */
export function applyBudgets(docs: readonly LoadedDocument[]): BudgetedDocument[] {
  let remaining = MAX_TOTAL_REFERENCE_CHARS;
  return docs.map((doc) => {
    const allowed = Math.min(MAX_REFERENCE_CHARS, remaining);
    if (allowed <= 0) return { kind: doc.kind, ref: doc.ref, content: '', status: 'skipped', chars: 0 };
    const content = doc.content.slice(0, allowed);
    remaining -= content.length;
    const cut = content.length < doc.content.length || doc.truncated === true;
    return { kind: doc.kind, ref: doc.ref, content, status: cut ? 'truncated' : 'used', chars: content.length };
  });
}

/**
 * Prepare the PR description for the classifier.
 * @param body PR description or null.
 * @returns The description clipped to `MAX_DESCRIPTION_CHARS`, whether it was cut, whether it is empty.
 */
export function prepareDescription(body: string | null | undefined): {
  text: string;
  truncated: boolean;
  empty: boolean;
} {
  const raw = body ?? '';
  const text = raw.slice(0, MAX_DESCRIPTION_CHARS);
  return { text, truncated: text.length < raw.length, empty: raw.trim() === '' };
}

/**
 * Highest confidence the sources allow (D8): `low` when the description is empty or any source is
 * `unavailable` / `blocked`; `medium` when no repo file, issue, PR or URL was `used` / `truncated`;
 * otherwise `high`.
 * @param input.bodyEmpty True when the PR description is empty.
 * @param input.sources All classifier sources with their status.
 * @returns The confidence ceiling.
 */
export function sourceCeiling(input: {
  bodyEmpty: boolean;
  sources: readonly IntentSource[];
}): IntentConfidence {
  if (input.bodyEmpty) return 'low';
  if (input.sources.some((s) => s.status === 'unavailable' || s.status === 'blocked')) return 'low';
  const resolved = input.sources.some(
    (s) =>
      (s.kind === 'repo_file' || s.kind === 'issue' || s.kind === 'pull_request' || s.kind === 'url') &&
      (s.status === 'used' || s.status === 'truncated'),
  );
  return resolved ? 'high' : 'medium';
}

/**
 * Cap the model's own confidence by the source ceiling (the lower of the two wins).
 * @param model Confidence reported by the model.
 * @param ceiling Ceiling from {@link sourceCeiling}.
 * @returns The final confidence.
 */
export function capConfidence(model: IntentConfidence, ceiling: IntentConfidence): IntentConfidence {
  return CONFIDENCE_ORDER[model] <= CONFIDENCE_ORDER[ceiling] ? model : ceiling;
}

/**
 * Build the human-readable missing-context notes in code; a model value never replaces them.
 * @param input.bodyEmpty True when the PR description is empty.
 * @param input.sources All classifier sources with their status.
 * @param input.reasons Optional failure reason per source `ref`.
 * @param input.rejected Optional references the parser refused.
 * @param input.fileCount Optional number of changed files available.
 * @returns Notes such as "PR description is empty" or "<ref>: unavailable (<reason>)".
 */
export function buildMissingContext(input: {
  bodyEmpty: boolean;
  sources: readonly IntentSource[];
  reasons?: Readonly<Record<string, string>>;
  rejected?: readonly RejectedReference[];
  fileCount?: number;
}): string[] {
  const notes: string[] = [];
  if (input.bodyEmpty) notes.push('PR description is empty');
  if (input.fileCount === 0) notes.push('No changed files were available');
  for (const s of input.sources) {
    const ref = clipRef(s.ref);
    if (s.status === 'unavailable' || s.status === 'blocked') {
      const reason = input.reasons?.[s.ref];
      notes.push(`${ref}: ${s.status}${reason ? ` (${clipRef(reason)})` : ''}`);
    } else if (s.status === 'truncated' && s.kind !== 'description' && s.kind !== 'file_list') {
      notes.push(`${ref}: truncated to fit the size budget`);
    } else if (s.status === 'skipped') {
      notes.push(`${ref}: skipped (size budget exhausted)`);
    }
  }
  for (const r of input.rejected ?? []) notes.push(`${clipRef(r.ref)}: ignored (${r.reason})`);
  const hasResolved = input.sources.some(
    (s) => s.kind !== 'description' && s.kind !== 'file_list' && (s.status === 'used' || s.status === 'truncated'),
  );
  if (!input.bodyEmpty && !hasResolved && notes.length === 0) {
    notes.push('No linked document, issue or PR was provided');
  }
  return notes;
}

/**
 * Make a safe `wrapUntrusted` label: only a restricted character set, no quotes, bounded length.
 * @param label Raw label.
 * @returns The sanitised label.
 */
function safeLabel(label: string): string {
  return label.replace(/[^\w:./#@-]/g, '_').slice(0, MAX_REF_LABEL_CHARS);
}

/**
 * Render shaped files as text: one line per file and its hunk headers, no change bodies.
 * @param files Shaped files.
 * @returns The text placed inside the `files` untrusted block.
 */
function renderFiles(files: readonly ShapedFile[]): string {
  if (files.length === 0) return '(no changed files available)';
  const lines: string[] = [];
  for (const f of files) {
    lines.push(`FILE ${f.path} additions=${f.additions} deletions=${f.deletions}`);
    for (const h of f.hunks) lines.push(`  ${h}`);
  }
  return lines.join('\n');
}

/**
 * Build the classifier request messages. The system message is the constant prompt; the user
 * message carries every PR-derived value inside `wrapUntrusted` blocks. Change bodies are never
 * part of the input: files contribute paths, counts and hunk headers only.
 * @param input.title PR title (untrusted).
 * @param input.body PR description (untrusted; clipped to `MAX_DESCRIPTION_CHARS`).
 * @param input.files Shaped files from {@link shapeFiles}.
 * @param input.documents Budgeted references from {@link applyBudgets}.
 * @returns The system and user messages.
 */
export function buildClassifierMessages(input: {
  title: string;
  body: string | null | undefined;
  files: readonly ShapedFile[];
  documents: readonly BudgetedDocument[];
}): ChatMessage[] {
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS);
  const description = prepareDescription(input.body);
  const parts: string[] = [
    'Classify the intent of this pull request.',
    '',
    'PR title:',
    wrapUntrusted('pr-title', title),
    '',
    'PR description:',
    wrapUntrusted('pr-description', description.empty ? '(empty)' : description.text),
    '',
    'Changed files (paths and hunk headers only):',
    wrapUntrusted('files', renderFiles(input.files)),
  ];
  const docs = input.documents.filter((d) => d.status !== 'skipped' && d.content !== '');
  if (docs.length > 0) {
    parts.push('', 'Linked documents:');
    for (const d of docs) parts.push(wrapUntrusted(safeLabel(`ref:${d.kind}:${d.ref}`), d.content));
  }
  return [
    { role: 'system', content: `${INTENT_CLASSIFIER_SYSTEM_PROMPT}\n\n${OUTPUT_LANGUAGE_RULE}` },
    { role: 'user', content: parts.join('\n') },
  ];
}

const UNTRUSTED_BLOCK_RE = /<untrusted source="([^"]*)">\n([\s\S]*?)\n<\/untrusted>/g;

/**
 * Describe the sections of built messages for logging. Returns names, sources and sizes only,
 * never content; query strings of URL labels are cut.
 * @param messages Messages from {@link buildClassifierMessages}.
 * @returns One entry per section.
 */
export function promptSections(messages: readonly ChatMessage[]): PromptSectionInfo[] {
  const sections: PromptSectionInfo[] = [];
  const add = (name: string, source: string, chars: number): void => {
    sections.push({ name, source, chars, tokens_est: estimateTokens(chars) });
  };
  for (const msg of messages) {
    if (msg.role === 'system') {
      add('System prompt', 'engine', msg.content.length);
      continue;
    }
    let framing = msg.content;
    for (const m of msg.content.matchAll(UNTRUSTED_BLOCK_RE)) {
      const label = m[1] ?? '';
      const chars = (m[2] ?? '').length;
      framing = framing.replace(m[0], '');
      if (label === 'pr-title') add('PR title', 'pr', chars);
      else if (label === 'pr-description') add('PR description', 'pr', chars);
      else if (label === 'files') add('Changed files', 'pr_files', chars);
      else if (label.startsWith('ref:')) add('Linked document', label.split('?')[0] ?? label, chars);
      else add(label, 'untrusted', chars);
    }
    add('User framing', 'engine', framing.replace(/\s+/g, ' ').trim().length);
  }
  return sections;
}

/**
 * Estimate how much input the hunk-header-only classifier saves against sending the full diff.
 * Token values are estimates (chars / 4), not tokenizer counts.
 * @param input.fullDiffChars Characters of the full diff (all patches).
 * @param input.classifierChars Characters of the classifier input.
 * @returns Estimated tokens, tokens saved (never negative) and the saving in percent (one decimal).
 */
export function estimateSavings(input: { fullDiffChars: number; classifierChars: number }): SavingsEstimate {
  const fullDiffTokens = estimateTokens(input.fullDiffChars);
  const inputTokens = estimateTokens(input.classifierChars);
  const savedTokens = Math.max(0, fullDiffTokens - inputTokens);
  const savedPct = fullDiffTokens > 0 ? Math.round((savedTokens / fullDiffTokens) * 1000) / 10 : 0;
  return { fullDiffTokens, inputTokens, savedTokens, savedPct, estimated: true };
}
