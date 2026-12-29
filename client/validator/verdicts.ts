import type { Dimension, Report } from "../../shared/report.ts";

export const VERDICTS: Record<Report["verdict"], { label: string; badge: string }> = {
  go: { label: "Go for it", badge: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  go_with_changes: { label: "Go, with changes", badge: "bg-blue-50 text-blue-800 border-blue-200" },
  pivot: { label: "Rethink it", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  stop: { label: "Don't build this", badge: "bg-rose-50 text-rose-800 border-rose-200" },
};

export const DIMENSION_LABELS: Record<Dimension, string> = {
  market_demand: "Market demand",
  competition: "Room among competitors",
  differentiation: "What sets it apart",
  feasibility: "Ease of building",
  business_model: "Ability to earn",
  timing: "Timing",
};
