import assert from "node:assert/strict";
import { test } from "node:test";
import type { Validation } from "../shared/report.ts";
import { api, hang, sampleReport } from "./helpers.ts";

test("a report runs, saves, and is private to its owner", async () => {
  const a = await api(async () => sampleReport);
  const { id } = (await (await a.start("asha")).json()) as Validation;
  assert.equal((await a.settle("asha", id)).status, "done");
  assert.equal((await a.call("ravi", `/${id}`)).status, 404);
  assert.equal((await a.call("ravi", `/${id}`, { method: "DELETE" })).status, 404);
  assert.deepEqual(await (await a.call("ravi")).json(), []);
  assert.equal((await (await a.call("asha")).json() as unknown[]).length, 1);
  assert.equal((await a.call("asha", `/${id}`, { method: "DELETE" })).status, 204);
  assert.equal((await a.call("asha", `/${id}`)).status, 404);
});

test("rejects signed-out, cross-site, too-short and unconfigured requests", async () => {
  const a = await api(async () => sampleReport);
  assert.equal((await fetch(`${a.base}/v/`)).status, 401);
  assert.equal((await fetch(`${a.base}/v/`, { method: "POST", headers: { "x-user": "u" } })).status, 403);
  assert.equal((await a.start("u", "too short")).status, 400);
  assert.equal((await (await api(null)).start("u")).status, 503);
});

test("cancel and delete stop a running report; limits hold", async () => {
  const a = await api(hang, { maxPerDay: 2 });
  const one = (await (await a.start("u")).json()) as Validation;
  assert.equal((await a.start("u")).status, 429);
  await a.call("u", `/${one.id}/cancel`, { method: "POST" });
  assert.equal((await a.settle("u", one.id)).status, "cancelled");
  const two = (await (await a.start("u")).json()) as Validation;
  await a.call("u", `/${two.id}`, { method: "DELETE" });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await a.call("u", `/${two.id}`)).status, 404);
  assert.equal((await a.start("u")).status, 429, "deleting a report must not hand back quota");
});

test("a report cut off by a restart shows as failed", async () => {
  const a = await api(hang);
  const v = (await (await a.start("u")).json()) as Validation;
  const id = "00000000-0000-0000-0000-000000000000";
  await a.store.save("u", { ...v, id });
  assert.equal(((await (await a.call("u", `/${id}`)).json()) as Validation).status, "failed");
});

test("uploads with a bad type or too many files are refused", async () => {
  const a = await api(async () => sampleReport);
  const bad = await a.start("u", undefined, [new File(["MZ"], "virus.exe")]);
  assert.equal(bad.status, 400);
  const six = await a.start("u", undefined, Array.from({ length: 6 }, (_, i) => new File(["x"], `${i}.txt`)));
  assert.match(((await six.json()) as { error: string }).error, /up to 5 files/);
});

test("a report saved in an older format asks for a re-run", async () => {
  const a = await api(async () => sampleReport);
  const { id } = (await (await a.start("u")).json()) as Validation;
  const done = await a.settle("u", id);
  const old = { ...done, report: { ...done.report!, concerns: [{ point: "x" }] } } as unknown as Validation;
  await new Promise((r) => setTimeout(r, 50));
  await a.store.save("u", old);
  const seen = (await (await a.call("u", `/${id}`)).json()) as Validation;
  assert.equal(seen.report, null);
  assert.match(seen.error!, /older version/);
});
