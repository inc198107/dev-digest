import { Icon } from "@devdigest/ui";
import type { RiskSeverity } from "@devdigest/shared";

/** Icon per risk kind (design D12); any other kind falls back to `other`. */
export const RISK_ICONS = {
  security: Icon.Shield,
  db_migration: Icon.Database,
  breaking_api: Icon.AlertOctagon,
  perf: Icon.Zap,
  deps: Icon.Boxes,
  config: Icon.Settings,
  other: Icon.AlertTriangle,
} as const;

/** Icon colour per severity (AC-65). */
export const SEVERITY_COLORS: Record<RiskSeverity, string> = {
  high: "var(--crit)",
  medium: "var(--warn)",
  low: "var(--info)",
};

/** Sort rank per severity: high first. */
export const SEVERITY_RANK: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };
