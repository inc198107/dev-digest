import { describe, expect, it } from 'vitest';
import {
  AgentContext,
  ContextAttachment,
  ContextAttachmentsBody,
  ContextOutlineGroup,
  ContextDocumentList,
  ContextDocumentQuery,
  ContextDocumentText,
  ContextRepoQuery,
  RunTrace,
  SkillContext,
  SpecSkipped,
} from '@devdigest/shared';

const REPO_ID = '4f0b5f3e-6a52-4d7c-9a4f-0e9a3b6f2c11';

describe('project context contracts', () => {
  it('parses a document list, including an unreadable document with null tokens', () => {
    const parsed = ContextDocumentList.parse({
      state: 'ok',
      folders: ['docs', 'specs'],
      documents: [
        { path: 'docs/a.md', type: 'doc', tokens: 120, status: 'ok', used_by_agents: 2 },
        { path: 'docs/b.md', type: 'doc', tokens: null, status: 'unreadable', used_by_agents: 0 },
      ],
      truncated: false,
      total_tokens: 120,
      generated_at: '2026-12-05T10:00:00.000Z',
    });
    expect(parsed.documents).toHaveLength(2);
    expect(ContextDocumentList.safeParse({ ...parsed, state: 'cloning' }).success).toBe(false);
  });

  it('parses a document text and requires a non-empty path query', () => {
    expect(
      ContextDocumentText.parse({ path: 'docs/a.md', type: 'doc', tokens: 3, text: '# hi' }).text,
    ).toBe('# hi');
    expect(ContextDocumentQuery.safeParse({ path: '' }).success).toBe(false);
    expect(ContextDocumentQuery.safeParse({ path: 'docs/a.md' }).success).toBe(true);
  });

  it('accepts a missing attachment with type null and tokens null', () => {
    const att = ContextAttachment.parse({
      path: 'docs/gone.md',
      type: null,
      tokens: null,
      status: 'missing',
    });
    expect(att.status).toBe('missing');
    expect(ContextAttachment.safeParse({ ...att, status: 'unknown' }).success).toBe(false);
  });

  it('parses AgentContext with inherited attachments and SkillContext', () => {
    const agent = AgentContext.parse({
      repo_id: REPO_ID,
      attached: [{ path: 'docs/a.md', type: 'doc', tokens: 10, status: 'ok' }],
      inherited: [
        {
          path: 'docs/s.md',
          type: null,
          tokens: null,
          status: 'missing',
          skill_id: 's1',
          skill_name: 'Security',
        },
      ],
      total_tokens: 10,
      outline: [{ type: 'docs', heading: 'Project docs', tokens: 10, paths: ['docs/a.md'] }],
    });
    expect(agent.inherited[0]?.skill_name).toBe('Security');
    expect(
      SkillContext.parse({ repo_id: REPO_ID, attached: [], total_tokens: 0, outline: [] }).total_tokens,
    ).toBe(0);
    expect(
      AgentContext.safeParse({ repo_id: REPO_ID, attached: [], total_tokens: 0 }).success,
    ).toBe(false);
  });

  it('SPEC-03 AC-22 parses outline groups with type, heading, int tokens and ordered paths', () => {
    const outline = [
      { type: 'specs', heading: 'Project specifications', tokens: 7, paths: ['specs/b.md', 'specs/a.md'] },
      { type: 'adr', heading: 'Project adr', tokens: 0, paths: [] },
    ];
    const skill = SkillContext.parse({ repo_id: REPO_ID, attached: [], total_tokens: 7, outline });
    expect(skill.outline).toEqual(outline);
    expect(ContextOutlineGroup.safeParse({ ...outline[0], tokens: 1.5 }).success).toBe(false);
    expect(ContextOutlineGroup.safeParse({ type: 'x', heading: 'Project x', tokens: 1 }).success).toBe(false);
  });

  it('SPEC-03 AC-20 AC-21 rejects a SkillContext and an AgentContext without outline', () => {
    expect(
      SkillContext.safeParse({ repo_id: REPO_ID, attached: [], total_tokens: 0 }).success,
    ).toBe(false);
    expect(
      AgentContext.safeParse({ repo_id: REPO_ID, attached: [], inherited: [], total_tokens: 0 }).success,
    ).toBe(false);
    expect(
      AgentContext.safeParse({
        repo_id: REPO_ID,
        attached: [],
        inherited: [],
        total_tokens: 0,
        outline: [],
      }).success,
    ).toBe(true);
  });

  it('requires a uuid repo_id in the query', () => {
    expect(ContextRepoQuery.safeParse({ repo_id: 'nope' }).success).toBe(false);
    expect(ContextRepoQuery.safeParse({ repo_id: REPO_ID }).success).toBe(true);
  });

  describe('ContextAttachmentsBody', () => {
    it('accepts a unique list and an empty list', () => {
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: ['a.md', 'b.md'] }).success).toBe(true);
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: [] }).success).toBe(true);
    });

    it('rejects duplicate paths with an issue on the paths field', () => {
      const r = ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: ['a.md', 'a.md'] });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0]?.path).toEqual(['paths']);
    });

    it('rejects an extra key (strict) and empty path entries', () => {
      const extra = ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: [], extra: 1 });
      expect(extra.success).toBe(false);
      if (!extra.success) expect(extra.error.issues[0]?.code).toBe('unrecognized_keys');
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: [''] }).success).toBe(false);
    });

    it('bounds the list to 1000 paths of at most 1024 characters', () => {
      const paths = (n: number) => Array.from({ length: n }, (_, i) => `docs/${i}.md`);
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: paths(1000) }).success).toBe(true);
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: paths(1001) }).success).toBe(false);
      const longest = `docs/${'a'.repeat(1016)}.md`;
      expect(longest).toHaveLength(1024);
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: [longest] }).success).toBe(true);
      expect(ContextAttachmentsBody.safeParse({ repo_id: REPO_ID, paths: [`${longest}x`] }).success).toBe(false);
    });
  });

  it('bounds the document query path to 1024 characters', () => {
    expect(ContextDocumentQuery.safeParse({ path: 'a'.repeat(1024) }).success).toBe(true);
    expect(ContextDocumentQuery.safeParse({ path: 'a'.repeat(1025) }).success).toBe(false);
  });

  describe('RunTrace.specs_skipped', () => {
    const base = {
      config: { agent: 'a', model: 'm' },
      stats: {
        duration_ms: 1,
        tokens_in: 1,
        tokens_out: 1,
        findings: 0,
        grounding: '0/0',
      },
      prompt_assembly: { system: '', user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: [],
    };

    it('passes an old trace without specs_skipped', () => {
      const r = RunTrace.safeParse(base);
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.specs_skipped).toBeUndefined();
    });

    it('SPEC-03 AC-18 still parses an old trace whose specs text has no group headings', () => {
      const r = RunTrace.safeParse({
        ...base,
        prompt_assembly: {
          system: 's',
          user: 'u',
          specs: '## Project context\nrule\n<untrusted source="docs/a.md">\nx\n</untrusted>',
        },
        specs_read: ['docs/a.md'],
      });
      expect(r.success).toBe(true);
    });

    it('parses skipped documents and rejects an unknown reason', () => {
      const r = RunTrace.parse({
        ...base,
        specs_skipped: [{ path: 'docs/a.md', reason: 'too_large' }],
      });
      expect(r.specs_skipped).toEqual([{ path: 'docs/a.md', reason: 'too_large' }]);
      expect(SpecSkipped.safeParse({ path: 'x', reason: 'bogus' }).success).toBe(false);
    });
  });
});
