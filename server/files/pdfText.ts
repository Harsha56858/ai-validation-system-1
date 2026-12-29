import { Worker } from "node:worker_threads";

const TIME_LIMIT_MS = 30_000;
export const MAX_PDF_PAGES = 200;

export type PdfText = { text: string; pages: number } | { error: "password" | "unreadable" };

/** Pulls the text out of a PDF, for AI services that can't open PDFs. Pictures in it are not read. */
export function pdfText(data: Buffer, signal: AbortSignal): Promise<PdfText> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdfWorker.mjs", import.meta.url), {
      workerData: { data, maxPages: MAX_PDF_PAGES },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      void worker.terminate();
      settle();
    };
    const cancel = () => finish(() => reject(signal.reason));
    const fail = () => finish(() => resolve({ error: "unreadable" }));
    const timer = setTimeout(fail, TIME_LIMIT_MS);
    signal.addEventListener("abort", cancel);
    worker.once("message", (result: PdfText) => finish(() => resolve(result)));
    worker.once("error", fail);
    worker.once("exit", fail);
    if (signal.aborted) cancel();
  });
}
