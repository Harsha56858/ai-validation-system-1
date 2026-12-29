import { DIMENSIONS, type AiReport, type Dimension, type Report, type Source, type Stage } from "../../shared/report.ts";
import type { SourceFile } from "../files/readFiles.ts";

export interface AnalyzeInput {
  idea: string;
  market: string;
  files: SourceFile[];
  signal: AbortSignal;
  onStage: (stage: Stage) => void;
  onActivity: (line: string) => void;
}
export type Analyze = (input: AnalyzeInput) => Promise<Report>;

/** An expected failure whose message is safe to show to the user. */
export class AnalysisError extends Error {}

export interface Research {
  notes: string;
  sources: Source[];
  /** Google's search suggestions (HTML), which must be shown with Gemini's search results. */
  suggestions: string[];
}

/** Without real pages there is nothing to validate against, so never fall back to the model's memory. */
export function requireSources(research: Research): Research {
  if (research.sources.length === 0) throw new AnalysisError("Live web research returned no usable sources, so no report was made. Please try again.");
  return research;
}

export const ideaText = ({ idea, market }: AnalyzeInput) =>
  `Today's date: ${new Date().toISOString().slice(0, 10)}\nLaunch market: ${market || "not stated; infer it from the idea, or assess globally and say so"}\n\n<idea>\n${idea}\n</idea>`;

export function notesText({ notes, sources }: Research) {
  const list = sources.map((s) => `[${s.id}] ${s.title} | ${s.url}${s.page_age ? ` | ${s.page_age}` : ""}`).join("\n");
  return `<research_notes>\n${notes}\n</research_notes>\n\n<sources>\n${list}\n</sources>\n\nWrite the validation report.`;
}

export const WEIGHTS: Record<Dimension, number> = {
  market_demand: 30,
  differentiation: 20,
  business_model: 15,
  feasibility: 15,
  competition: 10,
  timing: 10,
};

const outOfTen = (n: number) => Math.min(10, Math.max(0, Math.round(n)));

/** Drops citations to sources that don't exist, and calculates the overall score. */
export function finishReport(ai: AiReport, { sources, suggestions }: Pick<Research, "sources" | "suggestions">): Report {
  const real = new Set(sources.map((s) => s.id));
  const clean = <T extends { source_ids: number[] }>(items: T[]) =>
    items.map((item) => ({ ...item, source_ids: [...new Set(item.source_ids)].filter((id) => real.has(id)) }));

  const scores = DIMENSIONS.map((dimension) => {
    const found = ai.scores.find((s) => s.dimension === dimension);
    if (!found) throw new Error(`Report is missing a score for ${dimension}`);
    return { ...found, score: outOfTen(found.score) };
  });
  // A market figure with no real page behind it is exactly what this tool must not show.
  const market_facts = clean(ai.market_facts).filter((f) => f.source_ids.length > 0);

  return {
    ...ai,
    scores: clean(scores),
    positives: clean(ai.positives),
    concerns: clean(ai.concerns),
    market_facts,
    competitors: clean(ai.competitors).map((c) => ({ ...c, threat: outOfTen(c.threat) })),
    legal_and_risk: clean(ai.legal_and_risk),
    overall_score: Math.round(scores.reduce((sum, s) => sum + s.score * WEIGHTS[s.dimension], 0) / 10),
    sources,
    search_suggestions: suggestions,
  };
}
