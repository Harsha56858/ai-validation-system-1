import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { AiReportSchema, DIMENSIONS, type AiReport, type Source } from "../../shared/report.ts";
import { MAX_PDF_PAGES, pdfText } from "../files/pdfText.ts";
import type { SourceFile } from "../files/readFiles.ts";
import { TAVILY_PROMPT } from "./prompts.ts";
import { AnalysisError, finishReport, ideaText, requireSources, type Analyze } from "./report.ts";

export type TavilyModel = "mini" | "pro";
interface Options {
  apiKey: string;
  model: TavilyModel;
  baseUrl?: string;
  pollMs?: number;
}
interface Result {
  request_id?: string;
  status?: string;
  content?: unknown;
  sources?: { title?: string; url?: string }[];
  usage?: { credits?: number };
}
type Json = Record<string, any>;

const TIME_LIMIT_MS = 15 * 60_000;
/** Tavily's limit across all attached files. */
const MAX_FILE_WORDS = 80_000;
const OUTPUT_SCHEMA = (() => {
  const { properties, required } = toTavilySchema(z.toJSONSchema(AiReportSchema) as Json, "report");
  return { properties, required };
})();

/** One Tavily research task searches the web and writes the whole report, so no other AI is needed. */
export function createTavilyAnalyzer({ apiKey, model, baseUrl = "https://api.tavily.com", pollMs = 5000 }: Options): Analyze {
  const call = async (path: string, signal: AbortSignal, body?: unknown): Promise<Result> => {
    const res = await fetch(baseUrl + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
    if (res.ok) return (await res.json()) as Result;
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 432 || res.status === 433) {
      throw new AnalysisError("The research service's credits are used up. The site owner needs to check the Tavily plan.");
    }
    throw Object.assign(new Error(`Tavily answered ${res.status}: ${detail}`), { status: res.status });
  };

  return async (input) => {
    const { signal, onStage, onActivity } = input;
    if (input.files.length) onActivity("Reading your files");
    const files = await toFiles(input.files, signal);
    onStage("researching");
    onActivity("Searching the web and comparing sources. This can take a few minutes.");
    const task = await call("/research", signal, {
      input: `${TAVILY_PROMPT}\n\n${ideaText(input)}`,
      model,
      output_schema: OUTPUT_SCHEMA,
      // A shorter answer needs less research, which is what Tavily charges for.
      output_length: "short",
      ...(files.length ? { files } : {}),
    });
    if (!task.request_id) throw new Error("Tavily did not return a task id");

    const deadline = Date.now() + TIME_LIMIT_MS;
    let result: Result = task;
    let misses = 0;
    while (result.status !== "completed") {
      if (result.status === "failed") throw new AnalysisError("The research service could not finish this report. Please try again.");
      if (Date.now() > deadline) throw new AnalysisError("The research took too long and was stopped. Please try again.");
      await sleep(pollMs, undefined, { signal });
      try {
        result = await call(`/research/${encodeURIComponent(task.request_id)}?include_usage=true`, signal);
        misses = 0;
      } catch (e) {
        signal.throwIfAborted();
        // The task keeps running at Tavily and is already paid for, so a brief network fault shouldn't lose it.
        const status = (e as { status?: number }).status;
        if (e instanceof AnalysisError || status === 401 || status === 404 || ++misses >= 5) throw e;
      }
    }
    console.log(`[usage] tavily task=${task.request_id} model=${model} credits=${result.usage?.credits ?? "unknown"} sources=${result.sources?.length ?? 0}`);

    const sources = toSources(result.sources ?? []);
    requireSources({ notes: "", sources, suggestions: [] });
    onStage("writing");
    onActivity(`Building the report from ${sources.length} sources`);
    const report = toReport(result.content, sources);
    // Tavily saw "deck.pdf.txt"; show the founder the name they uploaded.
    const names = new Map(input.files.map((f, i) => [files[i]!.name, f.name]));
    report.attachment_findings = report.attachment_findings.map((a) => ({ ...a, file: names.get(a.file) ?? a.file }));
    return finishReport(report, { sources, suggestions: [] });
  };
}

/** Tavily reads text only, so PDFs are turned into text here. Office files and CSV already are. */
async function toFiles(files: SourceFile[], signal: AbortSignal) {
  let words = 0;
  const ready = [];
  for (const file of files) {
    const text = await textOf(file, signal);
    words += text.split(/\s+/).length;
    if (words > MAX_FILE_WORDS) throw new AnalysisError("The attached files have too much text. Keep them under 80,000 words in total.");
    ready.push({ name: /\.(txt|md)$/i.test(file.name) ? file.name : `${file.name}.txt`, data: Buffer.from(text, "utf8").toString("base64"), type: "base64" });
  }
  return ready;
}

async function textOf(file: SourceFile, signal: AbortSignal): Promise<string> {
  if (file.kind === "text") return file.text;
  if (file.kind === "image") throw new AnalysisError(`"${file.name}" is an image, which the current research service can't read. Remove it, or describe it in your idea.`);
  const result = await pdfText(Buffer.from(file.data, "base64"), signal);
  if ("error" in result) {
    throw new AnalysisError(result.error === "password" ? `"${file.name}" is locked with a password. Attach an unlocked copy.` : `"${file.name}" could not be opened. Try saving it as a new PDF.`);
  }
  if (!result.text.trim()) throw new AnalysisError(`"${file.name}" has no readable text. It may be a scan or made of pictures. Attach a version with real text, or describe it in your idea.`);
  // Say so in the text itself, so the report doesn't treat part of a document as all of it.
  return result.pages > MAX_PDF_PAGES ? `[Only the first ${MAX_PDF_PAGES} of ${result.pages} pages are included]\n${result.text}` : result.text;
}

/** Tavily needs a type and description on every property, and has no enums. Citations are asked for as addresses. */
function toTavilySchema(node: Json, name: string): Json {
  const label = name.replaceAll("_", " ");
  const description = [node.description ?? label, node.enum && `Exactly one of: ${node.enum.join(", ")}`].filter(Boolean).join(". ");
  if (node.type === "object") {
    const entries = Object.entries(node.properties as Json).map(([key, value]) =>
      key === "source_ids"
        ? ["source_urls", { type: "array", description: "Full web addresses of the pages that support this. Empty if it is your own reasoning.", items: { type: "string", description: "Web address" } }]
        : [key, toTavilySchema(value, key)],
    );
    return { type: "object", description, properties: Object.fromEntries(entries), required: entries.map(([key]) => key) };
  }
  if (node.type === "array") return { type: "array", description, items: toTavilySchema(node.items, label) };
  return { type: node.type === "number" ? "integer" : "string", description };
}

function toSources(found: { title?: string; url?: string }[]): Source[] {
  const seen = new Map<string, Source>();
  for (const { title, url } of found) {
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url) || seen.has(pageKey(url))) continue;
    seen.set(pageKey(url), { id: seen.size + 1, title: title || new URL(url).hostname, url, page_age: null });
  }
  return [...seen.values()];
}

/** The same page can be written with or without www, a trailing slash or a #section. */
function pageKey(url: string) {
  if (!URL.canParse(url)) return url;
  const { hostname, pathname, search } = new URL(url);
  return hostname.replace(/^www\./, "") + pathname.replace(/\/$/, "") + search;
}

/** Checks the reply against the report format and swaps web addresses for source numbers. */
export function toReport(content: unknown, sources: Source[]): AiReport {
  const ids = new Map(sources.map((s) => [pageKey(s.url), s.id]));
  const convert = (value: unknown, key = ""): unknown => {
    if (Array.isArray(value)) return value.map((v) => convert(v));
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) =>
          k === "source_urls" ? ["source_ids", (Array.isArray(v) ? v : []).flatMap((u) => ids.get(pageKey(String(u))) ?? [])] : [k, convert(v, k)],
        ),
      );
    }
    // "Go with changes" and "Market demand" mean the listed values, just written differently.
    if (typeof value !== "string" || !CHOICES.has(key)) return value;
    const choice = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
    // The area only drives the dashboard filter, so an unlisted one ("legal", "operations") isn't worth losing a report over.
    if (key === "area" && !(DIMENSIONS as readonly string[]).includes(choice)) return DIMENSIONS.find((d) => choice.includes(d)) ?? "feasibility";
    return choice;
  };
  const report = convert(typeof content === "string" ? JSON.parse(content) : content) as Json;
  // Leave out a broken list item instead of discarding a whole paid report. The verdict and scores must still be complete.
  for (const [key, list] of Object.entries(AiReportSchema.shape)) {
    if (!(list instanceof z.ZodArray) || key === "scores" || !Array.isArray(report?.[key])) continue;
    const kept = report[key].filter((item: unknown) => z.safeParse(list.element, item).success);
    if (kept.length < report[key].length) console.warn(`Left out ${report[key].length - kept.length} incomplete item(s) from ${key}`);
    report[key] = kept;
  }
  const parsed = AiReportSchema.safeParse(report);
  if (!parsed.success) throw new Error(`Tavily's report did not match the expected format: ${parsed.error.issues.map((i) => i.path.join(".")).slice(0, 8).join(", ")}`);
  return parsed.data;
}
const CHOICES = new Set(["verdict", "confidence", "dimension", "area", "severity", "likelihood"]);
