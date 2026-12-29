import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import multer from "multer";
import { AiReportSchema, LIMITS, type Validation, type ValidationSummary } from "../../shared/report.ts";
import { AnalysisError, type Analyze } from "../ai/report.ts";
import { readFiles, UserError, type SourceFile } from "../files/readFiles.ts";
import type { Store } from "../storage/store.ts";

export interface ValidatorOptions {
  /** Return the signed-in user's id, or null when the request isn't signed in. */
  authenticate: (req: Request) => Promise<string | null> | string | null;
  /** null when no AI credentials are configured. */
  analyze: Analyze | null;
  store: Store;
  maxPerDay: number;
  maxConcurrent: number;
  /** Set when the AI can't read images, so the form can say so before anything is sent. */
  noImages?: boolean;
  /** Marks every report as made-up demo data. */
  sample?: boolean;
}

interface Job {
  userId: string;
  validation: Validation;
  abort: AbortController;
}

const DAY = 24 * 60 * 60 * 1000;

export function createValidatorRouter(opts: ValidatorOptions) {
  const { store } = opts;
  const router = express.Router();
  const jobs = new Map<string, Job>();
  // Kept apart from saved reports so that deleting a report doesn't hand back quota.
  const starts = new Map<string, number[]>();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: LIMITS.files, fileSize: LIMITS.fileBytes, fields: 5, fieldSize: 100_000 },
    defParamCharset: "utf8",
  });

  router.use(async (req, res, next) => {
    const userId = await opts.authenticate(req);
    if (!userId) return void res.status(401).json({ error: "Please sign in to validate an idea." });
    // Browsers won't send a custom header cross-site without permission, which blocks forged requests.
    if (req.method !== "GET" && !req.get("x-requested-with")) return void res.status(403).json({ error: "Request blocked." });
    res.locals.userId = userId;
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/status", (_req, res) => {
    res.json({ ready: opts.analyze !== null, sample: opts.sample ?? false, no_images: opts.noImages ?? false });
  });

  router.get("/", async (_req, res) => {
    const items = await store.list(res.locals.userId);
    res.json(
      items.map((saved): ValidationSummary => {
        const v = current(saved);
        return {
          id: v.id,
          status: v.status,
          created_at: v.created_at,
          idea: v.idea.slice(0, 140),
          title: v.report?.title ?? null,
          verdict: v.report?.verdict ?? null,
          overall_score: v.report?.overall_score ?? null,
        };
      }),
    );
  });

  // Run the limits before multer so a blocked user can't make the server buffer files.
  router.post("/", checkLimits, upload.array("files"), async (req, res) => {
    const userId: string = res.locals.userId;
    const idea = String(req.body?.idea ?? "").trim();
    const market = String(req.body?.market ?? "").trim();
    if (idea.length < LIMITS.ideaMin) throw new UserError(`Describe your idea in at least ${LIMITS.ideaMin} characters.`);
    if (idea.length > LIMITS.ideaMax) throw new UserError(`Keep the description under ${LIMITS.ideaMax.toLocaleString("en")} characters, and attach longer documents.`);
    if (market.length > LIMITS.marketMax) throw new UserError(`Keep the launch market under ${LIMITS.marketMax} characters.`);
    const uploads = (req.files as Express.Multer.File[] | undefined) ?? [];
    const files = readFiles(uploads.map((f) => ({ name: f.originalname, data: f.buffer })));
    // Again, because two uploads can pass the first check side by side.
    limitError(userId);

    const validation: Validation = {
      id: randomUUID(),
      status: "running",
      stage: "queued",
      created_at: new Date().toISOString(),
      finished_at: null,
      idea,
      market,
      files: uploads.map((f) => ({ name: f.originalname, size: f.size })),
      activity: files.length ? [`Reading ${files.length} attached file${files.length > 1 ? "s" : ""}`] : [],
      error: null,
      report: null,
      sample: opts.sample ?? false,
    };
    const job: Job = { userId, validation, abort: new AbortController() };
    jobs.set(validation.id, job);
    const recent = recentStarts(userId);
    starts.set(userId, [...recent, Date.now()]);
    try {
      await store.save(userId, validation);
    } catch (e) {
      jobs.delete(validation.id);
      starts.set(userId, recent);
      throw e;
    }
    void run(job, files);
    res.status(202).json(validation);
  });

  router.get("/:id", async (req, res) => {
    const v = await find(req, res);
    if (v) res.json(v);
  });

  router.post("/:id/cancel", async (req, res) => {
    const v = await find(req, res);
    if (!v) return;
    jobs.get(v.id)?.abort.abort();
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    const v = await find(req, res);
    if (!v) return;
    const job = jobs.get(v.id);
    jobs.delete(v.id);
    job?.abort.abort();
    await store.remove(res.locals.userId, v.id);
    res.status(204).end();
  });

  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof UserError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) {
      const error =
        err.code === "LIMIT_FILE_SIZE"
          ? `Each file can be up to ${LIMITS.fileBytes / 1024 / 1024} MB.`
          : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE"
            ? `Attach up to ${LIMITS.files} files.`
            : "The upload could not be read.";
      return void res.status(400).json({ error });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  };
  router.use(onError);
  return router;

  /** Prefers the live job; a saved "running" report without one was cut off by a restart. */
  function current(saved: Validation): Validation {
    const live = jobs.get(saved.id);
    if (live) return live.validation;
    if (saved.report && !AiReportSchema.safeParse(saved.report).success) {
      return { ...saved, status: "failed", report: null, error: "This report was made by an older version. Please run it again." };
    }
    if (saved.status !== "running") return saved;
    return { ...saved, status: "failed", error: "The server restarted before this report finished. Please run it again." };
  }

  async function find(req: Request, res: Response) {
    const saved = await store.get(res.locals.userId, String(req.params.id));
    if (!saved) return void res.status(404).json({ error: "Report not found." });
    return current(saved);
  }

  function recentStarts(userId: string) {
    return (starts.get(userId) ?? []).filter((t) => t > Date.now() - DAY);
  }

  function limitError(userId: string) {
    if (!opts.analyze) throw new UserError("AI validation isn't connected yet. The site owner needs to add an API key.", 503);
    const running = [...jobs.values()];
    if (running.some((j) => j.userId === userId)) throw new UserError("You already have a report in progress. Wait for it to finish or cancel it.", 429);
    if (running.length >= opts.maxConcurrent) throw new UserError("Many reports are running right now. Please try again in a few minutes.", 429);
    if (recentStarts(userId).length >= opts.maxPerDay) {
      throw new UserError(`You've used your ${opts.maxPerDay} reports for today. Please come back tomorrow.`, 429);
    }
  }

  function checkLimits(_req: Request, res: Response, next: () => void) {
    limitError(res.locals.userId);
    next();
  }

  async function run({ userId, validation: v, abort }: Job, files: SourceFile[]) {
    try {
      v.stage = "reading";
      v.report = await opts.analyze!({
        idea: v.idea,
        market: v.market,
        files,
        signal: abort.signal,
        onStage: (s) => (v.stage = s),
        onActivity: (line) => v.activity.push(line.slice(0, 200)),
      });
      v.status = "done";
      v.stage = "done";
    } catch (e) {
      if (abort.signal.aborted) v.status = "cancelled";
      else {
        v.status = "failed";
        v.error = messageFor(e);
        // The idea itself is never logged.
        console.error(`Validation ${v.id} failed:`, e instanceof Error ? `${e.name}: ${e.message}` : e);
      }
    }
    v.finished_at = new Date().toISOString();
    // A deleted report has already left the map and must not be written back.
    if (!jobs.has(v.id)) return;
    try {
      await store.save(userId, v);
    } catch (e) {
      console.error(`Could not save validation ${v.id}:`, e);
    } finally {
      jobs.delete(v.id);
    }
  }
}

function messageFor(e: unknown): string {
  if (e instanceof AnalysisError) return e.message;
  // Every AI connection puts the HTTP status on its errors.
  const status = (e as { status?: unknown } | null)?.status;
  if (status === 401 || status === 403) return "The AI service rejected this site's credentials. The site owner needs to check the API key.";
  if (status === 429) return "The AI service's usage limit has been reached. Please try again later.";
  if (status === 503 || status === 529) return "The AI service is busy right now. Please try again in a few minutes.";
  if (status === 400) return "The AI service could not process this request. If you attached files, try fewer or smaller ones.";
  return "The report could not be completed. Please try again.";
}
