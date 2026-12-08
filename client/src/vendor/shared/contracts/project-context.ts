import { z } from 'zod';

/**
 * Project Context contracts (SPEC-01): markdown documents of a connected repo's
 * clone, attached per (agent|skill, repo) and injected into review runs.
 */

/** Read status of one repo document: readable, over the size cap, or not valid UTF-8 / not a regular file. */
export const ContextDocStatus = z.enum(['ok', 'too_large', 'unreadable']);
export type ContextDocStatus = z.infer<typeof ContextDocStatus>;

/** One markdown document in the repo document list. `tokens` is null when it could not be counted. */
export const ContextDocument = z.object({
  path: z.string(),
  type: z.string(),
  tokens: z.number().int().nullable(),
  status: ContextDocStatus,
  used_by_agents: z.number().int(),
});
export type ContextDocument = z.infer<typeof ContextDocument>;

/** `GET /repos/:id/context` response. `no_clone` means the repo has no local clone yet. */
export const ContextDocumentList = z.object({
  state: z.enum(['ok', 'no_clone']),
  folders: z.array(z.string()),
  documents: z.array(ContextDocument),
  truncated: z.boolean(),
  total_tokens: z.number().int(),
  /** ISO timestamp of the scan. */
  generated_at: z.string(),
});
export type ContextDocumentList = z.infer<typeof ContextDocumentList>;

/** Longest accepted repo-relative document path, in characters. */
const CONTEXT_PATH_MAX = 1024;

/**
 * Most paths one attachment list may hold: twice the 500-document list cap (AC-8), so attachments
 * whose files went missing still fit.
 */
const CONTEXT_ATTACHMENTS_MAX = 1000;

/** A repo-relative document path sent by the client, bounded before any disk read. */
const ContextPath = z.string().min(1).max(CONTEXT_PATH_MAX);

/** `GET /repos/:id/context/document` query. */
export const ContextDocumentQuery = z.object({
  path: ContextPath,
});
export type ContextDocumentQuery = z.infer<typeof ContextDocumentQuery>;

/** `GET /repos/:id/context/document` response: the full text of one readable document. */
export const ContextDocumentText = z.object({
  path: z.string(),
  type: z.string(),
  tokens: z.number().int(),
  text: z.string(),
});
export type ContextDocumentText = z.infer<typeof ContextDocumentText>;

/** Whether an attached path still exists in the clone. */
export const ContextAttachmentStatus = z.enum(['ok', 'missing']);
export type ContextAttachmentStatus = z.infer<typeof ContextAttachmentStatus>;

/** One document attached to an agent or skill. `type` and `tokens` are null when the file is missing. */
export const ContextAttachment = z.object({
  path: z.string(),
  type: z.string().nullable(),
  tokens: z.number().int().nullable(),
  status: ContextAttachmentStatus,
});
export type ContextAttachment = z.infer<typeof ContextAttachment>;

/** An attachment an agent inherits from one of its enabled skills. */
export const InheritedContextAttachment = ContextAttachment.extend({
  skill_id: z.string(),
  skill_name: z.string(),
});
export type InheritedContextAttachment = z.infer<typeof InheritedContextAttachment>;

/**
 * One group of the "Serializes as" outline (SPEC-03): the documents of one type, in the order a
 * review run places them under their `### <heading>` line. `tokens` is the group subtotal.
 */
export const ContextOutlineGroup = z.object({
  type: z.string(),
  heading: z.string(),
  tokens: z.number().int(),
  paths: z.array(z.string()),
});
export type ContextOutlineGroup = z.infer<typeof ContextOutlineGroup>;

/** Agent attachments for one repo: own list plus those inherited from enabled skills. */
export const AgentContext = z.object({
  repo_id: z.string(),
  attached: z.array(ContextAttachment),
  inherited: z.array(InheritedContextAttachment),
  total_tokens: z.number().int(),
  outline: z.array(ContextOutlineGroup),
});
export type AgentContext = z.infer<typeof AgentContext>;

/** Skill attachments for one repo. */
export const SkillContext = z.object({
  repo_id: z.string(),
  attached: z.array(ContextAttachment),
  total_tokens: z.number().int(),
  outline: z.array(ContextOutlineGroup),
});
export type SkillContext = z.infer<typeof SkillContext>;

/** `?repo_id=` query of the agent and skill context GET routes. */
export const ContextRepoQuery = z.object({
  repo_id: z.string().uuid(),
});
export type ContextRepoQuery = z.infer<typeof ContextRepoQuery>;

/** PUT body: replaces the whole attachment list for (owner, repo). Unknown keys and duplicate paths are rejected. */
export const ContextAttachmentsBody = z
  .object({
    repo_id: z.string().uuid(),
    paths: z
      .array(ContextPath)
      .max(CONTEXT_ATTACHMENTS_MAX)
      .refine((p) => new Set(p).size === p.length, { message: 'paths must be unique' }),
  })
  .strict();
export type ContextAttachmentsBody = z.infer<typeof ContextAttachmentsBody>;
