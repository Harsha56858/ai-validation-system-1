import type { GoogleGenAI, Interactions } from "@google/genai";
import { z } from "zod";
import { AiReportSchema, type AiReport, type Source } from "../../shared/report.ts";
import type { SourceFile } from "../files/readFiles.ts";
import { REPORT_PROMPT, researchPrompt } from "./prompts.ts";
import { AnalysisError, finishReport, ideaText, notesText, requireSources, type Analyze, type Research } from "./report.ts";

type Request = Omit<Interactions.CreateModelInteractionParamsStreaming, "stream" | "store" | "model">;
type Content = Interactions.TextContent | Interactions.ImageContent | Interactions.DocumentContent;
export interface Part {
  text: string;
  annotations: Interactions.Annotation[];
}

const { $schema: _, ...REPORT_JSON_SCHEMA } = z.toJSONSchema(AiReportSchema);
/** Google allows up to five search suggestions beside a result. */
const MAX_SUGGESTIONS = 5;

export function createGeminiAnalyzer(client: GoogleGenAI, model: string): Analyze {
  return async (input) => {
    const { signal, onStage, onActivity } = input;
    const brief: Content[] = [...input.files.flatMap(toContent), { type: "text", text: ideaText(input) }];

    onStage("researching");
    const found = await ask(client, model, "research", signal, onActivity, {
      input: brief,
      system_instruction: researchPrompt("Base every fact on a page you found with search, so that it is cited."),
      tools: [{ type: "google_search" }, { type: "url_context" }],
      generation_config: { thinking_level: "medium" },
    });
    const research = requireSources({ ...numberSources(found.parts), suggestions: found.suggestions });

    onStage("writing");
    onActivity(`Writing the report from ${research.sources.length} sources`);
    return finishReport(await writeReport(client, model, brief, research, signal), research);
  };
}

function toContent(file: SourceFile): Content[] {
  const label: Content = { type: "text", text: `Attached file: ${JSON.stringify(file.name)}` };
  if (file.kind === "image") return [label, { type: "image", mime_type: file.mediaType, data: file.data }];
  if (file.kind === "pdf") return [label, { type: "document", mime_type: "application/pdf", data: file.data }];
  return [label, { type: "text", text: `<file>\n${file.text}\n</file>` }];
}

async function writeReport(client: GoogleGenAI, model: string, brief: Content[], research: Research, signal: AbortSignal): Promise<AiReport> {
  for (let attempt = 0; ; attempt++) {
    const { parts } = await ask(client, model, "report", signal, () => {}, {
      input: [...brief, { type: "text", text: notesText(research) }],
      system_instruction: REPORT_PROMPT,
      response_format: { type: "text", mime_type: "application/json", schema: REPORT_JSON_SCHEMA },
      generation_config: { thinking_level: "high" },
    });
    try {
      return AiReportSchema.parse(JSON.parse(parts.map((p) => p.text).join("")));
    } catch (e) {
      // Now and then a reply doesn't fit the format. One more try usually does.
      if (attempt > 0) throw new Error("Gemini's report did not match the expected format", { cause: e });
    }
  }
}

/** Sends one request and gathers the streamed reply. */
async function ask(client: GoogleGenAI, model: string, step: string, signal: AbortSignal, onActivity: (line: string) => void, request: Request) {
  const parts = new Map<number, Part>();
  const suggestions = new Set<string>();
  const announced = new Set<string>();
  const announce = (line: string) => {
    if (!announced.has(line)) onActivity(line);
    announced.add(line);
  };
  // Search details can arrive when a step starts or in a later update, so both go through here.
  const readTool = (item: Interactions.Step | Interactions.StepDelta["delta"]) => {
    if (item.type === "google_search_call") {
      for (const q of item.arguments?.queries ?? []) announce(`Searching: ${q}`);
    } else if (item.type === "url_context_call") {
      for (const url of item.arguments?.urls ?? []) if (URL.canParse(url)) announce(`Reading ${new URL(url).hostname.replace(/^www\./, "")}`);
    } else if (item.type === "google_search_result") {
      for (const r of item.result ?? []) if (r.search_suggestions) suggestions.add(r.search_suggestions);
    }
  };
  const partAt = (index: number) => {
    const part = parts.get(index) ?? { text: "", annotations: [] };
    parts.set(index, part);
    return part;
  };

  let status = "no reply";
  try {
    const stream = await client.interactions.create(
      // store: false keeps founders' ideas out of Google's saved interaction history.
      { ...request, model, store: false, stream: true },
      { fetch_options: { signal }, timeout_ms: 15 * 60_000 },
    );
    for await (const event of stream) {
      signal.throwIfAborted();
      if (event.event_type === "step.start") {
        readTool(event.step);
        if (event.step.type === "model_output") {
          for (const c of event.step.content ?? []) {
            if (c.type !== "text") continue;
            partAt(event.index).text += c.text;
            partAt(event.index).annotations.push(...(c.annotations ?? []));
          }
        }
      } else if (event.event_type === "step.delta") {
        readTool(event.delta);
        if (event.delta.type === "text") partAt(event.index).text += event.delta.text;
        else if (event.delta.type === "text_annotation_delta") partAt(event.index).annotations.push(...(event.delta.annotations ?? []));
      } else if (event.event_type === "interaction.completed") {
        status = event.interaction.status;
        const u = event.interaction.usage;
        // Token counts for tracking cost. Never logs the idea or the reply.
        console.log(`[usage] ${step} model=${model} status=${status} in=${u?.total_input_tokens ?? 0} out=${u?.total_output_tokens ?? 0} thinking=${u?.total_thought_tokens ?? 0} searches=${announced.size}`);
      } else if (event.event_type === "error") {
        throw new Error(`Gemini stream error: ${event.error?.code ?? ""} ${event.error?.message ?? ""}`);
      }
    }
  } catch (e) {
    signal.throwIfAborted();
    // Google answers a wrong key with 400, which would otherwise look like a problem with the files.
    if (e instanceof Error && /API[ _]key[ _](not valid|invalid|expired)/i.test(e.message)) {
      throw new AnalysisError("The AI service rejected this site's API key. The site owner needs to check GEMINI_API_KEY.");
    }
    // Google gives newer models no free search, so an unpaid key gets a 429 here even on its first report.
    if (step === "research" && (e as { status?: unknown }).status === 429) {
      console.error("Gemini refused the search request:", e instanceof Error ? e.message : e);
      throw new AnalysisError("Live web search isn't available on this site's Gemini plan, or its limit is used up. The site owner needs to check billing in Google AI Studio.");
    }
    throw e;
  }
  if (status !== "completed") throw new Error(`Gemini stopped with status: ${status}`);
  return { parts: [...parts.entries()].sort(([a], [b]) => a - b).map(([, p]) => p), suggestions: [...suggestions].slice(0, MAX_SUGGESTIONS) };
}

/**
 * Turns Gemini's citations into numbered sources and puts [n] after the text each one supports.
 * Only links from its search citations count. Links it merely writes in the text are ignored.
 */
export function numberSources(parts: Part[]): { notes: string; sources: Source[] } {
  const sources = new Map<string, Source>();
  const notes = parts.map(({ text, annotations }) => {
    const bytes = Buffer.from(text, "utf8"); // citation positions are counted in bytes
    const marks = new Map<number, Set<number>>();
    for (const a of annotations) {
      if (a.type !== "url_citation" || !a.url || !/^https?:\/\//i.test(a.url) || !URL.canParse(a.url)) continue;
      const source = sources.get(a.url) ?? { id: sources.size + 1, title: a.title || new URL(a.url).hostname, url: a.url, page_age: null };
      sources.set(a.url, source);
      const end = Math.min(a.end_index ?? bytes.length, bytes.length);
      marks.set(end, (marks.get(end) ?? new Set()).add(source.id));
    }
    let out = "";
    let from = 0;
    for (const [end, ids] of [...marks].sort(([a], [b]) => a - b)) {
      out += bytes.subarray(from, end).toString("utf8") + [...ids].map((id) => ` [${id}]`).join("");
      from = end;
    }
    return out + bytes.subarray(from).toString("utf8");
  });
  return { notes: notes.join("\n").trim(), sources: [...sources.values()] };
}
