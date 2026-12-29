import assert from "node:assert/strict";
import { test } from "node:test";
import { GoogleGenAI } from "@google/genai";
import express from "express";
import { createGeminiAnalyzer, numberSources } from "../server/ai/gemini.ts";
import { sampleReport, serve } from "./helpers.ts";

type Event = { event_type: string; [k: string]: unknown };
const { overall_score: _s, sources: _r, search_suggestions: _g, ...aiReport } = sampleReport;
const done = { event_type: "interaction.completed", interaction: { id: "i", status: "completed" } };
const say = (text: string, index = 2) => ({ event_type: "step.delta", index, delta: { type: "text", text } });
const input = { idea: "rent cameras", market: "India", files: [], signal: new AbortController().signal, onStage() {}, onActivity() {} };

/** Plays the Gemini API over real HTTP, so the SDK's streaming is exercised too. */
async function fakeGemini(replies: (Event[] | { status: number; message: string })[]) {
  const requests: Record<string, any>[] = [];
  const app = express();
  app.use(express.json({ limit: "30mb" }), (req, res) => {
    requests.push(req.body);
    const reply = replies[requests.length - 1]!;
    if (!Array.isArray(reply)) return void res.status(reply.status).json({ error: { code: reply.status, message: reply.message } });
    res.type("text/event-stream");
    for (const e of reply) res.write(`event: ${e.event_type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
  const client = new GoogleGenAI({ apiKey: "test", httpOptions: { baseUrl: await serve(app) } });
  return { requests, analyze: createGeminiAnalyzer(client, "test-model") };
}
const research: Event[] = [
  { event_type: "step.start", index: 0, step: { type: "google_search_call", id: "1", arguments: { queries: ["camera rental demand"] } } },
  { event_type: "step.start", index: 1, step: { type: "google_search_result", call_id: "1", result: [{ search_suggestions: "<b>chips</b>" }] } },
  { event_type: "step.start", index: 2, step: { type: "model_output" } },
  say("Demand is "),
  say("real."),
  { event_type: "step.delta", index: 2, delta: { type: "text_annotation_delta", annotations: [{ type: "url_citation", url: "https://a.com/x", title: "A", start_index: 0, end_index: 15 }] } },
  done,
];

test("Gemini: researches, retries a badly formed report, and returns sources and suggestions", async () => {
  const { requests, analyze } = await fakeGemini([research, [say('{"title": "cut'), done], [say(JSON.stringify(aiReport)), done]]);
  const activity: string[] = [];
  const report = await analyze({
    ...input,
    files: [{ kind: "image", name: "s.png", mediaType: "image/png", data: "AAAA" }],
    onActivity: (l) => activity.push(l),
  });
  assert.deepEqual(report.sources.map((s) => s.url), ["https://a.com/x"]);
  assert.deepEqual(report.search_suggestions, ["<b>chips</b>"]);
  assert.ok(activity.includes("Searching: camera rental demand"));
  assert.equal(requests.length, 3);
  assert.ok(requests.every((r) => r.store === false));
  assert.match(JSON.stringify(requests[0]), /google_search/);
  assert.match(JSON.stringify(requests[0]), /image\/png/);
  assert.match(JSON.stringify(requests[2]), /Demand is real\. \[1\]/);
});

test("Gemini: no sources, a bad key and an unfinished reply all stop without a report", async () => {
  await assert.rejects((await fakeGemini([[say("From memory https://made-up.com"), done]])).analyze(input), /no usable sources/);
  await assert.rejects((await fakeGemini([{ status: 400, message: "API key not valid. Please pass a valid API key." }])).analyze(input), /GEMINI_API_KEY/);
  await assert.rejects((await fakeGemini(Array(6).fill({ status: 429, message: "You exceeded your current quota" }))).analyze(input), /billing in Google AI Studio/);
  const cut = { ...done, interaction: { id: "i", status: "incomplete" } };
  await assert.rejects((await fakeGemini([[say("half"), cut]])).analyze(input), /incomplete/);
});

test("Gemini: citation positions are bytes, and unsafe links are ignored", () => {
  const text = "₹500 a day. Next.";
  const { notes, sources } = numberSources([
    {
      text,
      annotations: [
        { type: "url_citation", url: "https://a.com", title: "A", start_index: 0, end_index: Buffer.byteLength("₹500 a day.") },
        { type: "url_citation", url: "javascript:alert(1)", title: "bad", end_index: 3 },
      ],
    },
  ]);
  assert.equal(notes, "₹500 a day. [1] Next.");
  assert.equal(sources.length, 1);
});
