import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import express from "express";
import { collect, createClaudeAnalyzer } from "../server/ai/claude.ts";
import { chooseProvider } from "../server/ai/provider.ts";
import { finishReport } from "../server/ai/report.ts";
import { sampleReport, serve } from "./helpers.ts";

test("only pages that were retrieved and used become sources", () => {
  const result = (url: string) => ({ type: "web_search_result", url, title: url, page_age: null });
  const { sources } = collect([
    { type: "web_search_tool_result", content: [result("https://www.a.com/x/"), result("https://unused.com/"), result("https://w.org/A_(b)")] },
    { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } },
    { type: "text", text: "Fact (https://a.com/x). Fact https://w.org/A_(b), and invented https://fake.com/y", citations: null },
  ] as never);
  assert.deepEqual(sources.map((s) => s.url), ["https://www.a.com/x/", "https://w.org/A_(b)"]);
});

test("invented citations are dropped and scores are clamped", () => {
  const r = finishReport(
    {
      ...sampleReport,
      scores: sampleReport.scores.map((s) => ({ ...s, score: 99, source_ids: [1, 77] })),
      market_facts: [{ label: "x", value: "1", context: "", source_ids: [77] }],
    },
    { sources: sampleReport.sources, suggestions: [] },
  );
  assert.equal(r.overall_score, 100);
  assert.deepEqual(r.scores[0]!.source_ids, [1]);
  assert.equal(r.market_facts.length, 0);
});

/** Plays the Claude API over real HTTP, so the SDK's streaming and parsing are exercised too. */
async function fakeClaude(replies: { stop_reason: string; content: Record<string, unknown>[] }[]) {
  const requests: Record<string, any>[] = [];
  const app = express();
  app.post("/v1/messages", express.json({ limit: "30mb" }), (req, res) => {
    requests.push(req.body);
    const reply = replies[requests.length - 1]!;
    const usage = { input_tokens: 1, output_tokens: 1 };
    const send = (e: { type: string; [k: string]: unknown }) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.type("text/event-stream");
    send({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage, container: { id: "c1", expires_at: "" } } });
    reply.content.forEach((block, index) => {
      const { text, input, ...rest } = block;
      if (block.type === "text") {
        send({ type: "content_block_start", index, content_block: { ...rest, text: "" } });
        send({ type: "content_block_delta", index, delta: { type: "text_delta", text } });
      } else if (block.type === "server_tool_use") {
        send({ type: "content_block_start", index, content_block: { ...rest, input: {} } });
        send({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } });
      } else send({ type: "content_block_start", index, content_block: block });
      send({ type: "content_block_stop", index });
    });
    send({ type: "message_delta", delta: { stop_reason: reply.stop_reason, stop_sequence: null }, usage });
    send({ type: "message_stop" });
    res.end();
  });
  const client = new Anthropic({ apiKey: "test", baseURL: await serve(app), maxRetries: 0 });
  return { requests, analyze: createClaudeAnalyzer(client, 3) };
}
const search = { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "camera rental demand" } };
const found = { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://a.com/x", title: "A", page_age: null, encrypted_content: "" }] };
const { overall_score: _s, sources: _r, search_suggestions: _g, ...aiReport } = sampleReport;
const input = { idea: "rent cameras", market: "India", files: [], signal: new AbortController().signal, onStage() {} };

test("pipeline: resumes a paused search, retries a schema failure, returns a sourced report", async () => {
  const { requests, analyze } = await fakeClaude([
    { stop_reason: "pause_turn", content: [search] },
    { stop_reason: "end_turn", content: [found, { type: "text", text: "Demand is real https://a.com/x" }] },
    { stop_reason: "schema_enforcement_failed", content: [{ type: "text", text: '{"title": "cut' }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(aiReport) }] },
  ]);
  const activity: string[] = [];
  const report = await analyze({ ...input, onActivity: (l) => activity.push(l) });
  assert.deepEqual(report.sources.map((s) => s.url), ["https://a.com/x"]);
  assert.ok(activity.includes("Searching: camera rental demand"));
  assert.equal(requests[1]!.messages.at(-1).role, "assistant");
  assert.equal(requests[1]!.container, "c1");
  assert.equal(requests[3]!.output_config.format.type, "json_schema");
});

test("pipeline: no live sources means no report, and a refusal is explained", async () => {
  const none = await fakeClaude([{ stop_reason: "end_turn", content: [{ type: "text", text: "From memory: great idea" }] }]);
  await assert.rejects(none.analyze({ ...input, onActivity() {} }), /no usable sources/);
  const refused = await fakeClaude([{ stop_reason: "refusal", content: [] }]);
  await assert.rejects(refused.analyze({ ...input, onActivity() {} }), /declined/);
});

test("the provider follows the keys, and ignores other tools' credentials", () => {
  assert.equal(chooseProvider({ ANTHROPIC_AUTH_TOKEN: "x" }, 5), null);
  assert.equal(chooseProvider({ GEMINI_API_KEY: "" }, 5), null);
  assert.match(chooseProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "c" }, 5)!.name, /^Gemini/);
  assert.match(chooseProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "c", AI_PROVIDER: "claude" }, 5)!.name, /^Claude/);
  assert.match(chooseProvider({ TAVILY_API_KEY: "t" }, 5)!.name, /^Tavily \(mini\)/);
  assert.throws(() => chooseProvider({ TAVILY_API_KEY: "t", TAVILY_MODEL: "big" }, 5), /mini or pro/);
  assert.throws(() => chooseProvider({ GEMINI_API_KEY: "g", AI_PROVIDER: "claude" }, 5), /ANTHROPIC_API_KEY/);
});
