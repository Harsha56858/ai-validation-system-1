import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import express from "express";
import type { Validation } from "../shared/report.ts";
import type { Analyze } from "../server/ai/report.ts";
import { sampleAnalyze } from "../server/ai/sample.ts";
import { createValidatorRouter } from "../server/routes/validations.ts";
import { FileStore } from "../server/storage/store.ts";

const root = await mkdtemp(path.join(tmpdir(), "validator-"));
const cleanups: (() => void)[] = [];
after(async () => {
  cleanups.forEach((c) => c());
  await rm(root, { recursive: true, force: true });
});

export const sampleReport = await sampleAnalyze({
  idea: "", market: "", files: [], signal: new AbortController().signal, onStage() {}, onActivity() {},
});

export async function serve(app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  cleanups.push(() => (server.closeAllConnections(), server.close()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let n = 0;
export async function api(analyze: Analyze | null, extra = {}) {
  const app = express();
  const store = new FileStore(path.join(root, String(n++)));
  app.use("/v", createValidatorRouter({ authenticate: (r) => r.get("x-user") ?? null, analyze, store, maxPerDay: 10, maxConcurrent: 5, ...extra }));
  const base = await serve(app);
  const call = (user: string, p = "/", init: RequestInit = {}) => fetch(`${base}/v${p}`, { ...init, headers: { "x-user": user, "x-requested-with": "t" } });
  const start = (user: string, idea = "An app where students rent cameras to each other", files: File[] = []) => {
    const body = new FormData();
    body.set("idea", idea);
    for (const f of files) body.append("files", f);
    return call(user, "/", { method: "POST", body });
  };
  const settle = async (user: string, id: string) => {
    for (let i = 0; i < 200; i++) {
      const v = (await (await call(user, `/${id}`)).json()) as Validation;
      if (v.status !== "running") return v;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("never settled");
  };
  return { base, call, start, settle, store };
}
export const hang: Analyze = ({ signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason)));
