import type { Risk } from "@devdigest/shared";
import { RISK_ICONS, SEVERITY_RANK } from "./constants";

/** A file reference split into the file path and an optional 1-based start line. */
export interface RiskRef {
  path: string;
  line?: number;
}

const LINE_TAIL = /^(\d+)(?:-\d+)?$/;

/**
 * Splits a risk file reference (`path`, `path:12` or `path:12-18`) into path and start line.
 * @param ref - The reference as the model wrote it.
 * @returns The path and, for a valid line suffix of 1 or more, the start line.
 */
export function parseRiskRef(ref: string): RiskRef {
  const at = ref.lastIndexOf(":");
  if (at <= 0) return { path: ref };
  const tail = LINE_TAIL.exec(ref.slice(at + 1));
  if (!tail?.[1]) return { path: ref };
  const line = Number(tail[1]);
  const path = ref.slice(0, at);
  return Number.isSafeInteger(line) && line >= 1 ? { path, line } : { path };
}

/**
 * Orders risks high, then medium, then low; model order is kept within a severity.
 * @param risks - Risks in model order.
 * @returns A new, sorted array.
 */
export function sortRisks(risks: readonly Risk[]): Risk[] {
  return risks
    .map((risk, index) => ({ risk, index }))
    .sort((a, b) => SEVERITY_RANK[a.risk.severity] - SEVERITY_RANK[b.risk.severity] || a.index - b.index)
    .map(({ risk }) => risk);
}

/**
 * Picks the icon of a risk kind.
 * @param kind - Free-text kind from the model.
 * @returns The icon of a known kind, otherwise the `other` icon.
 */
export function riskIcon(kind: string): (typeof RISK_ICONS)[keyof typeof RISK_ICONS] {
  return Object.hasOwn(RISK_ICONS, kind) ? RISK_ICONS[kind as keyof typeof RISK_ICONS] : RISK_ICONS.other;
}
