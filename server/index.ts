import { existsSync } from "node:fs";
import path from "node:path";
import express from "express";
import { chooseProvider } from "./ai/provider.ts";
import { AUTH_CONNECTED, authenticate } from "./auth.ts";
import { createValidatorRouter } from "./routes/validations.ts";
import { sampleAnalyze } from "./ai/sample.ts";
import { FileStore } from "./storage/store.ts";

const root = path.resolve(import.meta.dirname, "..");
const sample = process.argv.includes("--sample");
const production = process.env.NODE_ENV === "production";

if (production && (sample || !AUTH_CONNECTED)) {
  console.error("Refusing to start in production: connect sign-in in server/auth.ts first, and don't use --sample.");
  process.exit(1);
}

const number = (name: string, fallback: number) => {
  const n = Number(process.env[name] || fallback);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number above 0`);
  return n;
};

const provider = sample ? null : chooseProvider(process.env, number("MAX_SEARCHES", 15));
const analyze = sample ? sampleAnalyze : (provider?.analyze ?? null);

const app = express();
app.disable("x-powered-by");
app.use(
  "/api/validations",
  createValidatorRouter({
    authenticate,
    analyze,
    sample,
    noImages: provider ? !provider.readsImages : false,
    store: new FileStore(path.join(root, sample ? "data/sample" : "data/reports")),
    maxPerDay: sample ? 1000 : number("MAX_REPORTS_PER_DAY", 10),
    maxConcurrent: number("MAX_CONCURRENT_REPORTS", 5),
  }),
);
if (existsSync(path.join(root, "dist"))) app.use(express.static(path.join(root, "dist")));

const port = number("API_PORT", 8787);
// Without real sign-in, only this computer may connect.
app.listen(port, AUTH_CONNECTED ? "0.0.0.0" : "127.0.0.1", (err) => {
  if (err) throw err;
  console.log(`Idea validator API on http://127.0.0.1:${port}`);
  if (sample) console.log("SAMPLE MODE: reports are made-up demo data.");
  else console.log(provider ? `Using ${provider.name}` : "No AI key: run 'npm run set-key', then restart.");
});
