import { setTimeout as sleep } from "node:timers/promises";
import type { AiReport, Source } from "../../shared/report.ts";
import { finishReport, type Analyze } from "./report.ts";

/** Made-up data for working on the screens without an API key. The UI labels it as a sample. */
const sources: Source[] = [1, 2, 3].map((id) => ({
  id,
  title: `Sample source ${id} (not a real page)`,
  url: `https://example.com/sample-${id}`,
  page_age: null,
}));

const report: AiReport = {
  title: "Sample: neighbourhood equipment sharing",
  verdict: "go_with_changes",
  headline: "It could work if you start with one costly item type in one place, instead of renting everything to everyone.",
  summary:
    "This is placeholder text that shows how a report looks. People do rent items they use rarely, and the need in this idea is easy to understand. The hard part is having enough items close to each renter from the first day. Starting narrow makes that problem much smaller.",
  confidence: "medium",
  confidence_reason: "Placeholder: demand is well covered by sources, but local prices were hard to confirm.",
  scores: [
    { dimension: "market_demand", score: 7, reason: "Placeholder: people already rent cameras and tools.", source_ids: [1] },
    { dimension: "competition", score: 4, reason: "Placeholder: local rental shops and chat groups fill the need today.", source_ids: [2] },
    { dimension: "differentiation", score: 5, reason: "Placeholder: verified campus users could set it apart.", source_ids: [] },
    { dimension: "feasibility", score: 7, reason: "Placeholder: the app is simple, but damage claims are not.", source_ids: [] },
    { dimension: "business_model", score: 5, reason: "Placeholder: commission is small on low-priced items.", source_ids: [3] },
    { dimension: "timing", score: 6, reason: "Placeholder: digital payments make deposits easier.", source_ids: [] },
  ],
  positives: [
    { area: "market_demand", point: "The problem is real and easy to explain", detail: "Placeholder: buying a camera for one event is poor value.", source_ids: [1] },
    { area: "business_model", point: "Owners earn from idle items", detail: "Placeholder: both sides gain, which helps early sign-ups.", source_ids: [] },
    { area: "feasibility", point: "Cheap to test", detail: "Placeholder: a form and a chat group are enough to begin.", source_ids: [] },
  ],
  concerns: [
    { area: "market_demand", likelihood: "high", point: "Too few items at the start", detail: "Placeholder: renters leave when the item they want isn't nearby.", severity: "high", fix: "Launch with one category on one campus and list 50 items yourself first.", source_ids: [2] },
    { area: "feasibility", likelihood: "medium", point: "Damage and theft", detail: "Placeholder: one bad rental can cost more than months of commission.", severity: "high", fix: "Take a deposit and photos at handover.", source_ids: [] },
    { area: "business_model", likelihood: "high", point: "Users may deal directly next time", detail: "Placeholder: after one rental they have each other's number.", severity: "medium", fix: "Offer damage cover that only applies inside the app.", source_ids: [] },
    { area: "differentiation", likelihood: "medium", point: "Easy for others to copy", detail: "Placeholder: the basic app has nothing that is hard to rebuild.", severity: "medium", fix: "Win one campus fully, so items and trust are hard to match.", source_ids: [] },
    { area: "competition", likelihood: "low", point: "A large marketplace adds rentals", detail: "Placeholder: big sellers could offer this to users they already have.", severity: "high", fix: "Focus on handover and trust between students, which they do poorly.", source_ids: [2] },
    { area: "timing", likelihood: "low", point: "Demand drops outside term time", detail: "Placeholder: campuses are quiet for months.", severity: "low", fix: "Add a non-student group before the first long break.", source_ids: [] },
  ],
  market_facts: [
    { label: "Market size", value: "Sample figure", context: "Year and region appear here", source_ids: [1] },
    { label: "Yearly growth", value: "Sample figure", context: "Year and region appear here", source_ids: [2] },
    { label: "Usual daily price", value: "Sample figure", context: "Year and region appear here", source_ids: [3] },
  ],
  competitors: [
    { name: "Sample rental shop", what_they_do: "Rents cameras by the day", strength: "Trusted, items in stock", threat: 7, gap: "High deposits and closed on Sundays", source_ids: [2] },
    { name: "Sample chat groups", what_they_do: "Students lend to each other", strength: "Free", threat: 5, gap: "No protection when something breaks", source_ids: [] },
    { name: "Sample resale site", what_they_do: "Sells used gear", strength: "Huge choice", threat: 4, gap: "Buyers must resell later", source_ids: [] },
  ],
  target_customers: [
    { segment: "Engineering and media students", need: "Project gear for a few weeks", how_to_reach: "Department groups and project fairs" },
    { segment: "Hobby photographers", need: "A better lens for one trip", how_to_reach: "Local photo walks" },
  ],
  revenue_options: [
    { model: "Commission", how_it_works: "Keep a share of each rental", watch_out: "Very little on cheap items" },
    { model: "Damage cover", how_it_works: "A small fee per rental", watch_out: "May need an insurance partner" },
  ],
  legal_and_risk: [{ topic: "Deposits", detail: "Placeholder: holding customer money may need a licensed payment partner.", source_ids: [3] }],
  attachment_findings: [],
  next_steps: [
    { area: "market_demand", step: "Ask 30 students about their last rental", how: "Short interviews about what they rented and paid", success_signal: "12 or more rented something in the last 6 months", effort: "1 week, almost free" },
    { area: "feasibility", step: "Run 10 rentals by hand", how: "Use a form, chat and a payment app", success_signal: "8 finish without a dispute, 4 people come back", effort: "3 weeks, small deposit fund" },
    { area: "business_model", step: "Test the price", how: "Offer the same item at two daily prices to different groups", success_signal: "The higher price keeps at least 70% of the bookings", effort: "2 weeks, free" },
  ],
  unknowns: ["Placeholder: how often items get damaged", "Placeholder: whether owners will lend to strangers"],
};

export const sampleAnalyze: Analyze = async ({ onStage, onActivity, signal }) => {
  onStage("researching");
  for (const line of ["Searching: sample query about demand", "Reading example.com", "Searching: sample query about competitors", "Reading example.com"]) {
    onActivity(line);
    await sleep(900, undefined, { signal });
  }
  onStage("writing");
  onActivity("Writing the report from 3 sources");
  await sleep(1500, undefined, { signal });
  return finishReport(report, { sources, suggestions: [] });
};
