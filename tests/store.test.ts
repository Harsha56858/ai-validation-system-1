import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Validation } from "../shared/report.ts";
import { FileStore } from "../server/storage/store.ts";

test("saving works while the same report is being read", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "store-"));
  try {
    const store = new FileStore(root);
    const report = { id: "00000000-0000-0000-0000-000000000000", idea: "x".repeat(200_000), created_at: "" } as Validation;
    await store.save("u", report);
    let saving = true;
    const readers = Array.from({ length: 4 }, async () => {
      while (saving) assert.equal((await store.get("u", report.id))?.idea.length, 200_000);
    });
    for (let i = 0; i < 40; i++) await store.save("u", report);
    saving = false;
    await Promise.all(readers);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
