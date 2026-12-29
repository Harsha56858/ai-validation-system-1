// Asks for the Tavily key and saves it in .env, without showing it on screen.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

const root = path.resolve(import.meta.dirname, "..");
const file = process.argv[2] ?? path.join(root, ".env");
const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });

process.stdout.write("Paste your Tavily key, then press Enter (it stays hidden): ");
const rl = createInterface({ input: process.stdin, output: hidden, terminal: process.stdin.isTTY });
rl.once("SIGINT", () => process.exit(1));
rl.once("line", (line) => {
  rl.close();
  const key = line.trim().replace(/^TAVILY_API_KEY=/, "").replace(/^["']|["']$/g, "");
  if (!/^tvly-[\w-]{15,}$/.test(key)) {
    console.log("\nThat doesn't look like a full Tavily key (they start with tvly-), so nothing was saved. Copy it again and re-run the command.");
    process.exitCode = 1;
    return;
  }
  if (!existsSync(file)) copyFileSync(path.join(root, ".env.example"), file);
  const text = readFileSync(file, "utf8");
  const entry = `TAVILY_API_KEY=${key}`;
  const found = /^TAVILY_API_KEY=.*$/m;
  writeFileSync(file, found.test(text) ? text.replace(found, () => entry) : `${entry}\n${text}`);
  console.log(`\nSaved. The key has ${key.length} characters and ends in "${key.slice(-3)}".`);
});
