import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AgentContext,
  ContextAttachmentsBody,
  ContextDocumentList,
  ContextDocumentQuery,
  ContextDocumentText,
  ContextRepoQuery,
  SkillContext,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { CONTEXT_RATE_LIMIT, CONTEXT_SAVE_RATE_LIMIT, IdParams } from './schemas.js';

/**
 * Project context routes (http ring): parse, one use-case call, typed response.
 *   GET /repos/:id/context                  document list of the repo (30/min)
 *   POST /repos/:id/context/reindex         rescan the clone as it is: same body as the GET list, no git/GitHub/repo-intel/LLM (30/min)
 *   GET /repos/:id/context/document?path=   full text of one readable document (30/min)
 *   GET /agents/:id/context?repo_id=        attachments of an agent for a repo
 *   PUT /agents/:id/context                 replace them (422 for a path that cannot be attached; 60/min)
 *   GET /skills/:id/context?repo_id=        attachments of a skill for a repo
 *   PUT /skills/:id/context                 replace them (60/min)
 *
 * @param appBase Encapsulated Fastify instance for this module.
 * @returns Resolves when the routes are registered.
 */
export default async function projectContextRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.projectContextService;

  app.get(
    '/repos/:id/context',
    {
      config: { rateLimit: CONTEXT_RATE_LIMIT },
      schema: { params: IdParams, response: { 200: ContextDocumentList } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listDocuments(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/context/reindex',
    {
      config: { rateLimit: CONTEXT_RATE_LIMIT },
      schema: { params: IdParams, response: { 200: ContextDocumentList } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listDocuments(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context/document',
    {
      config: { rateLimit: CONTEXT_RATE_LIMIT },
      schema: { params: IdParams, querystring: ContextDocumentQuery, response: { 200: ContextDocumentText } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getDocument(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get(
    '/agents/:id/context',
    { schema: { params: IdParams, querystring: ContextRepoQuery, response: { 200: AgentContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getAgentContext(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/agents/:id/context',
    {
      config: { rateLimit: CONTEXT_SAVE_RATE_LIMIT },
      schema: { params: IdParams, body: ContextAttachmentsBody, response: { 200: AgentContext } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.saveAgentContext(workspaceId, req.params.id, req.body);
    },
  );

  app.get(
    '/skills/:id/context',
    { schema: { params: IdParams, querystring: ContextRepoQuery, response: { 200: SkillContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getSkillContext(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/skills/:id/context',
    {
      config: { rateLimit: CONTEXT_SAVE_RATE_LIMIT },
      schema: { params: IdParams, body: ContextAttachmentsBody, response: { 200: SkillContext } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.saveSkillContext(workspaceId, req.params.id, req.body);
    },
  );
}
