import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiReportSchema, type AiReport, type Source } from "../../shared/report.ts";
import type { SourceFile } from "../files/readFiles.ts";
import { REPORT_PROMPT, researchPrompt } from "./prompts.ts";
import { AnalysisError, finishReport, ideaText, notesText, requireSources, type Analyze, type Research } from "./report.ts";

type Beta = Anthropic.Beta.BetaMessage;
type Block = Anthropic.Beta.BetaContentBlockParam;

const MODEL = "claude-opus-5-6";
const MAX_RESUMES = 6;
// Only the JSON schema is passed on: the SDK's own parsing would throw on a cut-short reply before stop_reason can be checked.
const REPORT_FORMAT = { type: "json_schema" as const, schema: betaZodOutputFormat(AiReportSchema).schema };
// If a safety check declines a request, the API retries it on its recommended fallback model.
const REQUEST = {
  model: MODEL,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
} satisfies Partial<Anthropic.Beta.MessageCreateParams>;

export function createClaudeAnalyzer(client: Anthropic, maxSearches: number): Analyze {
  return async (input) => {
    const brief: Block[] = [...input.files.flatMap(toBlocks), { type: "text", text: ideaText(input) }];
    input.onStage("researching");
    const research = requireSources(await runResearch(client, brief, maxSearches, input.signal, input.onActivity));
    input.onStage("writing");
    input.onActivity(`Writing the report from ${research.sources.length} sources`);
    return finishReport(await writeReport(client, brief, research, input.signal), research);
  };
}

function toBlocks(file: SourceFile): Block[] {
  const label: Block = { type: "text", text: `Attached file: ${JSON.stringify(file.name)}` };
  if (file.kind === "image") return [label, { type: "image", source: { type: "base64", media_type: file.mediaType, data: file.data } }];
  if (file.kind === "pdf") return [label, { type: "document", title: file.name, source: { type: "base64", media_type: "application/pdf", data: file.data } }];
  return [label, { type: "document", title: file.name, source: { type: "text", media_type: "text/plain", data: file.text } }];
}

async function runResearch(client: Anthropic, brief: Block[], maxSearches: number, signal: AbortSignal, onActivity: (s: string) => void): Promise<Research> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: brief }];
  const turns: Beta[] = [];
  let container: string | undefined;

  for (let i = 0; ; i++) {
    const stream = client.beta.messages.stream(
      {
        ...REQUEST,
        max_tokens: 64_000,
        cache_control: { type: "ephemeral" },
        output_config: { effort: "medium" },
        system: researchPrompt("After each fact, write the full URL of the page it came from."),
        tools: [
          { type: "web_search_20260318", name: "web_search", max_uses: maxSearches },
          { type: "web_fetch_20260318", name: "web_fetch", max_uses: maxSearches, max_content_tokens: 25_000 },
        ],
        messages,
        ...(container && { container }),
      },
      { signal },
    );
    stream.on("contentBlock", (block) => {
      const line = describe(block);
      if (line) onActivity(line);
    });
    const message = await stream.finalMessage();
    logUsage("research", message);
    turns.push(message);
    container = message.container?.id ?? container;
    if (message.stop_reason !== "pause_turn") {
      assertFinished(message);
      break;
    }
    // Long research pauses; sending the turn back unchanged makes it carry on.
    if (i >= MAX_RESUMES) throw new AnalysisError("The research took too long. Try again with a more focused idea.");
    messages.push({ role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] });
  }

  return { ...collect(turns.flatMap((t) => t.content)), suggestions: [] };
}

function describe(block: Anthropic.Beta.BetaContentBlock): string | null {
  if (block.type !== "server_tool_use") return null;
  const input = block.input as { query?: unknown; url?: unknown };
  if (block.name === "web_search" && typeof input.query === "string") return `Searching: ${input.query}`;
  if (block.name === "web_fetch" && typeof input.url === "string" && URL.canParse(input.url)) {
    return `Reading ${new URL(input.url).hostname.replace(/^www\./, "")}`;
  }
  return null;
}

const urlKey = (url: string) => {
  if (!URL.canParse(url)) return null;
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
};

/**
 * Pulls out the notes and the pages they rely on. A page counts as a source only if
 * the search or fetch tool really returned it AND the notes mention or cite it.
 */
export function collect(content: Anthropic.Beta.BetaContentBlock[]): { notes: string; sources: Source[] } {
  const retrieved = new Map<string, Omit<Source, "id">>();
  const used = new Set<string>();
  const add = (url: string, title: string | null, page_age: string | null) => {
    const key = urlKey(url);
    if (key && !retrieved.has(key)) retrieved.set(key, { url, title: title || new URL(url).hostname, page_age });
  };
  let notes = "";

  for (const block of content) {
    if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const r of block.content) add(r.url, r.title, r.page_age);
    } else if (block.type === "web_fetch_tool_result" && block.content.type === "web_fetch_result") {
      add(block.content.url, block.content.content.title, null);
    } else if (block.type === "text") {
      notes += block.text;
      for (const c of block.citations ?? []) {
        if (c.type !== "web_search_result_location") continue;
        const key = urlKey(c.url);
        if (key) used.add(key);
        notes += ` (${c.url})`;
      }
    }
  }
  for (const [url] of notes.matchAll(/https?:\/\/[^\s<>"'\]|]+/g)) {
    // Drop sentence punctuation, and a closing bracket only when the URL never opened one.
    let clean = url.replace(/[.,;:!?*]+$/, "");
    while (clean.endsWith(")") && clean.split(")").length > clean.split("(").length) clean = clean.slice(0, -1).replace(/[.,;:!?*]+$/, "");
    const key = urlKey(clean);
    if (key) used.add(key);
  }
  const sources = [...retrieved].filter(([key]) => used.has(key)).map(([, s], i) => ({ id: i + 1, ...s }));
  return { notes: notes.trim(), sources };
}

async function writeReport(client: Anthropic, brief: Block[], research: Research, signal: AbortSignal): Promise<AiReport> {
  for (let attempt = 0; ; attempt++) {
    const message = await client.beta.messages
      .stream(
        {
          ...REQUEST,
          max_tokens: 48_000,
          output_config: { effort: "high", format: REPORT_FORMAT },
          system: REPORT_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                ...brief,
                { type: "text", text: notesText(research) },
              ],
            },
          ],
        },
        { signal },
      )
      .finalMessage();
    logUsage("report", message);
    // The API can give up on matching the schema; the docs say to discard that reply and resend.
    if (message.stop_reason === "schema_enforcement_failed" && attempt === 0) continue;
    assertFinished(message);
    const text = message.content.findLast((b) => b.type === "text")?.text ?? "";
    return AiReportSchema.parse(JSON.parse(text));
  }
}

/** Token counts for tracking cost. Never logs the idea or the reply. */
function logUsage(step: string, { model, stop_reason, usage: u }: Beta) {
  console.log(
    `[usage] ${step} model=${model} stop=${stop_reason} in=${u.input_tokens} cache_write=${u.cache_creation_input_tokens ?? 0} cache_read=${u.cache_read_input_tokens ?? 0} out=${u.output_tokens} searches=${u.server_tool_use?.web_search_requests ?? 0} fetches=${u.server_tool_use?.web_fetch_requests ?? 0}`,
  );
}

function assertFinished(message: Beta) {
  if (message.stop_reason === "end_turn") return;
  if (message.stop_reason === "refusal") {
    throw new AnalysisError("The AI declined to assess this idea. Try rewording it, and remove anything that could be read as harmful.");
  }
  throw new Error(`Unexpected stop_reason: ${message.stop_reason}`);
}
