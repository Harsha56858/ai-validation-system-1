// Runs apart from the server, so a damaged or hostile PDF can be stopped without freezing anything.
import { parentPort, workerData } from "node:worker_threads";
import { extractText, getDocumentProxy } from "unpdf";

try {
  const pdf = await getDocumentProxy(new Uint8Array(workerData.data), { verbosity: 0 });
  const pages = Array.from({ length: Math.min(pdf.numPages, workerData.maxPages) }, (_, i) => i + 1);
  const { text } = await extractText(pdf, { pages });
  parentPort.postMessage({ text: text.join("\n\n"), pages: pdf.numPages });
} catch (e) {
  parentPort.postMessage({ error: e?.name === "PasswordException" ? "password" : "unreadable" });
}
