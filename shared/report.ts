import { z } from "zod";

/** What the AI must return. Kept free of min/max rules; the server clamps scores itself. */
const cites = z.array(z.number()).describe("Numbers of the sources that support this. Empty if it is your own reasoning.");

export const DIMENSIONS = [
  "market_demand",
  "competition",
  "differentiation",
  "feasibility",
  "business_model",
  "timing",
] as const;

export const LEVELS = ["high", "medium", "low"] as const;
const area = z.enum(DIMENSIONS).describe("The score dimension this affects most. Used to filter the dashboard.");

export const AiReportSchema = z.object({
  title: z.string().describe("Short name for the idea, max 8 words"),
  verdict: z.enum(["go", "go_with_changes", "pivot", "stop"]),
  headline: z.string().describe("One plain sentence answering: will this work?"),
  summary: z.string().describe("3 to 5 sentences explaining the verdict"),
  confidence: z.enum(["low", "medium", "high"]),
  confidence_reason: z.string(),
  scores: z.array(
    z.object({
      dimension: z.enum(DIMENSIONS),
      score: z.number().describe("Whole number, 0 (very weak) to 10 (very strong). For competition, 10 means an open field."),
      reason: z.string(),
      source_ids: cites,
    }),
  ).describe("Exactly one entry per dimension"),
  positives: z.array(z.object({ area, point: z.string(), detail: z.string(), source_ids: cites })),
  concerns: z.array(
    z.object({
      area,
      point: z.string(),
      detail: z.string(),
      severity: z.enum(LEVELS).describe("How much damage it does if it happens"),
      likelihood: z.enum(LEVELS).describe("How likely it is to happen"),
      fix: z.string().describe("What the founder can do about it"),
      source_ids: cites,
    }),
  ),
  market_facts: z.array(
    z.object({
      label: z.string(),
      value: z.string().describe("The figure, e.g. '₹4,200 crore' or '18% a year'"),
      context: z.string().describe("Year, region and what it measures"),
      source_ids: cites,
    }),
  ),
  competitors: z.array(
    z.object({
      name: z.string(),
      what_they_do: z.string(),
      strength: z.string(),
      threat: z.number().describe("Whole number, 0 to 10: how hard this competitor makes it for this idea"),
      gap: z.string().describe("What they leave open for this idea"),
      source_ids: cites,
    }),
  ),
  target_customers: z.array(z.object({ segment: z.string(), need: z.string(), how_to_reach: z.string() })),
  revenue_options: z.array(z.object({ model: z.string(), how_it_works: z.string(), watch_out: z.string() })),
  legal_and_risk: z.array(z.object({ topic: z.string(), detail: z.string(), source_ids: cites })),
  attachment_findings: z.array(z.object({ file: z.string(), finding: z.string() })).describe("Empty if no files were attached"),
  next_steps: z.array(
    z.object({
      area,
      step: z.string(),
      how: z.string(),
      success_signal: z.string().describe("A measurable result that says keep going"),
      effort: z.string().describe("Rough time and cost"),
    }),
  ),
  unknowns: z.array(z.string()).describe("What could not be verified, and assumptions made"),
});

export type AiReport = z.infer<typeof AiReportSchema>;
export type Dimension = (typeof DIMENSIONS)[number];
export type Level = (typeof LEVELS)[number];

export interface Source {
  id: number;
  title: string;
  url: string;
  page_age: string | null;
}

export interface Report extends AiReport {
  /** 0-100, calculated by the server from `scores`. */
  overall_score: number;
  sources: Source[];
  /** HTML from Google that must be displayed with results from Gemini. Untrusted: only show it in a sandboxed frame. */
  search_suggestions?: string[];
}

export type Stage = "queued" | "reading" | "researching" | "writing" | "done";

export interface Validation {
  id: string;
  status: "running" | "done" | "failed" | "cancelled";
  stage: Stage;
  created_at: string;
  finished_at: string | null;
  idea: string;
  market: string;
  files: { name: string; size: number }[];
  /** Live log of what the research is doing. */
  activity: string[];
  error: string | null;
  report: Report | null;
  /** True for made-up data from `npm run dev:sample`. */
  sample: boolean;
}

export type ValidationSummary = Pick<Validation, "id" | "status" | "created_at" | "idea"> & {
  title: string | null;
  verdict: AiReport["verdict"] | null;
  overall_score: number | null;
};

export const LIMITS = {
  ideaMin: 30,
  ideaMax: 12_000,
  marketMax: 120,
  files: 5,
  fileBytes: 10 * 1024 * 1024,
  imageBytes: 5 * 1024 * 1024,
  totalBytes: 18 * 1024 * 1024,
  /** Only some AI services can read these. */
  imageExtensions: [".png", ".jpg", ".jpeg", ".webp", ".gif"],
  extensions: [".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md"],
} as const;
