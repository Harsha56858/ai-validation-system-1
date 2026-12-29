import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createTavilyAnalyzer } from "../server/ai/tavily.ts";
import { sampleReport, serve } from "./helpers.ts";

const { overall_score: _s, sources: _r, search_suggestions: _g, ...aiReport } = sampleReport;
const input = { idea: "rent cameras", market: "India", files: [], signal: new AbortController().signal, onStage() {}, onActivity() {} };
const sources = [{ title: "A", url: "https://www.a.com/x" }, { title: "file", url: "notes.txt" }];

/** The sample report as Tavily would write it: addresses instead of numbers, loosely written choices. */
const content = JSON.parse(JSON.stringify(aiReport), (key, value) => (key === "verdict" ? "Go with changes" : value));
for (const list of Object.values(content)) {
  if (!Array.isArray(list)) continue;
  for (const item of list) {
    if (!item?.source_ids) continue;
    delete item.source_ids;
    item.source_urls = ["https://a.com/x/", "https://invented.com"];
  }
}

async function fakeTavily(polls: { status: number; body: unknown }[], start = { status: 201, body: { request_id: "t1", status: "pending" } as unknown }) {
  const requests: Record<string, any>[] = [];
  let polled = 0;
  const app = express();
  app.use(express.json({ limit: "30mb" }));
  app.post("/research", (req, res) => {
    requests.push({ ...req.body, auth: req.headers.authorization });
    res.status(start.status).json(start.body);
  });
  app.get("/research/t1", (_req, res) => {
    const reply = polls[Math.min(polled++, polls.length - 1)]!;
    res.status(reply.status).json(reply.body);
  });
  return { requests, analyze: createTavilyAnalyzer({ apiKey: "tvly-test", model: "mini", baseUrl: await serve(app), pollMs: 5 }) };
}
const finished = (over: object = {}) => ({ status: 200, body: { request_id: "t1", status: "completed", content, sources, usage: { credits: 20 }, ...over } });
const waiting = { status: 202, body: { request_id: "t1", status: "in_progress" } };

test("Tavily: waits for the report, survives a brief fault, and keeps only real citations", async () => {
  const { requests, analyze } = await fakeTavily([waiting, { status: 500, body: {} }, finished()]);
  const report = await analyze({ ...input, files: [{ kind: "text", name: "costs.csv", text: "item,cost" }] });
  assert.equal(report.verdict, "go_with_changes");
  assert.deepEqual(report.sources.map((s) => s.url), ["https://www.a.com/x"]);
  assert.deepEqual(report.positives[0]!.source_ids, [1]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.auth, "Bearer tvly-test");
  assert.equal(requests[0]!.files[0].name, "costs.csv.txt");

  // Tavily rejects properties without a type and description.
  const check = (p: any) => {
    assert.ok(p.type && p.description);
    if (p.type === "array") check(p.items);
    if (p.type === "object") Object.values(p.properties).forEach(check);
  };
  Object.values(requests[0]!.output_schema.properties).forEach(check);
});

/** A one-page PDF. */
const makePdf = (text: string) => {
  const draw = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  return `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${draw.length}>>stream
${draw}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>`;
};

test("Tavily: sends the text of a PDF", async () => {
  const { requests, analyze } = await fakeTavily([finished({ content: { ...content, attachment_findings: [{ file: "deck.pdf.txt", finding: "x" }] } })]);
  const report = await analyze({ ...input, files: [{ kind: "pdf", name: "deck.pdf", data: Buffer.from(makePdf("Deposit is 500 rupees")).toString("base64") }] });
  assert.equal(requests[0]!.files[0].name, "deck.pdf.txt");
  assert.equal(report.attachment_findings[0]!.file, "deck.pdf");
  assert.match(Buffer.from(requests[0]!.files[0].data, "base64").toString(), /Deposit is 500 rupees/);
});

test("Tavily: a small slip doesn't lose the report", async () => {
  const messy = structuredClone(content);
  messy.next_steps[0].area = "Legal and operations";
  delete messy.positives[0].detail;
  const report = await (await fakeTavily([finished({ content: messy })])).analyze(input);
  assert.equal(report.next_steps[0]!.area, "feasibility");
  assert.equal(report.next_steps.length, content.next_steps.length);
  assert.equal(report.positives.length, content.positives.length - 1);
});

test("Tavily: stops clearly when there is no report to trust", async () => {
  await assert.rejects((await fakeTavily([finished({ sources: [] })])).analyze(input), /no usable sources/);
  await assert.rejects((await fakeTavily([{ status: 200, body: { status: "failed" } }])).analyze(input), /could not finish/);
  await assert.rejects((await fakeTavily([finished({ content: { title: "x" } })])).analyze(input), /expected format/);
  await assert.rejects((await fakeTavily([], { status: 432, body: {} })).analyze(input), /credits are used up/);
  await assert.rejects((await fakeTavily([], { status: 401, body: {} })).analyze(input), (e: any) => e.status === 401);
  // Files that can't be read stop the run before any credits are spent.
  const none = await fakeTavily([]);
  const pdf = (data: string) => ({ kind: "pdf" as const, name: "deck.pdf", data: Buffer.from(data).toString("base64") });
  await assert.rejects(none.analyze({ ...input, files: [{ kind: "image", name: "a.png", mediaType: "image/png", data: "" }] }), /a\.png/);
  await assert.rejects(none.analyze({ ...input, files: [pdf("%PDF-1.7 broken")] }), /could not be opened/);
  await assert.rejects(none.analyze({ ...input, files: [pdf(makePdf(""))] }), /no readable text/);
  assert.equal(none.requests.length, 0);
});

test("Tavily: cancelling stops the wait", async () => {
  const { analyze } = await fakeTavily([waiting]);
  await assert.rejects(analyze({ ...input, signal: AbortSignal.timeout(60) }));
});
