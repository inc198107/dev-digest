import { z } from 'zod';
import { defineTool } from '../application/tool.js';
import { notImplemented } from '../domain/messages.js';

/**
 * `get_blast_radius`: a registered stub (R14). It never calls the API and always answers
 * `not_implemented` with the planned milestone and a next step.
 */
export const getBlastRadiusTool = defineTool({
  name: 'get_blast_radius',
  description: 'Not implemented yet (planned: DevDigest M4 Blast Radius). Always returns not_implemented; do not call.',
  inputShape: {
    repo: z.string().min(1).max(200),
    pr: z.number().int().min(1).max(1_000_000),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler() {
    return notImplemented();
  },
});
