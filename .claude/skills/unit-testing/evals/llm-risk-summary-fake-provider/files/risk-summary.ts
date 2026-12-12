import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const RiskSummarySchema = z.object({
  headline: z.string(),
  risks: z.array(
    z.object({
      area: z.string(),
      level: z.enum(['low', 'medium', 'high']),
      note: z.string(),
    }),
  ),
});

export type RiskSummary = z.infer<typeof RiskSummarySchema>;

export interface RiskReport {
  headline: string;
  risks: RiskSummary['risks'];
  highCount: number;
  generatedAt: string;
  model: string;
}

const LEVEL_ORDER = { high: 0, medium: 1, low: 2 } as const;

export async function summarizeRisks(
  llm: LLMProvider,
  diff: string,
  model = 'gpt-4.1',
): Promise<RiskReport> {
  if (!diff.trim()) {
    return {
      headline: 'No changes',
      risks: [],
      highCount: 0,
      generatedAt: new Date().toISOString(),
      model,
    };
  }

  const result = await llm.completeStructured({
    model,
    schemaName: 'RiskSummary',
    schema: RiskSummarySchema,
    messages: [
      { role: 'system', content: 'Summarize the risks introduced by this diff.' },
      { role: 'user', content: diff },
    ],
  });

  const risks = result.data.risks
    .filter((risk) => risk.note.trim().length > 0)
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

  return {
    headline: result.data.headline.trim(),
    risks,
    highCount: risks.filter((risk) => risk.level === 'high').length,
    generatedAt: new Date().toISOString(),
    model: result.model,
  };
}
