import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Validation } from "../../shared/report.ts";

/** Swap this for a table in the main app's database (columns: id, user_id, created_at, body JSON). */
export interface Store {
  save(userId: string, v: Validation): Promise<void>;
  get(userId: string, id: string): Promise<Validation | null>;
  list(userId: string): Promise<Validation[]>;
  remove(userId: string, id: string): Promise<void>;
}

const ID = /^[0-9a-f-]{36}$/;

/** Windows refuses to replace a file that another program (such as antivirus) has open, so wait and try again. */
async function replaceFile(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (e) {
      const busy = ["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "");
      if (!busy || attempt === 20) throw e;
      await sleep(attempt * 10);
    }
  }
}

/** One JSON file per report, in a folder per user, so one user can never read another's. */
export class FileStore implements Store {
  private queues = new Map<string, Promise<unknown>>();

  constructor(private root: string) {}

  /** Reads and writes of one report take turns, so nobody sees it half replaced. */
  private inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(id) ?? Promise.resolve()).then(work);
    const settled = result.catch(() => {}).then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id);
    });
    this.queues.set(id, settled);
    return result;
  }

  private dir(userId: string) {
    return path.join(this.root, createHash("sha256").update(userId).digest("hex").slice(0, 32));
  }

  async save(userId: string, v: Validation) {
    const dir = this.dir(userId);
    await mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `${v.id}.tmp`);
    await this.inTurn(v.id, async () => {
      await writeFile(tmp, JSON.stringify(v));
      await replaceFile(tmp, path.join(dir, `${v.id}.json`));
    });
  }

  async get(userId: string, id: string) {
    if (!ID.test(id)) return null;
    try {
      const file = path.join(this.dir(userId), `${id}.json`);
      return JSON.parse(await this.inTurn(id, () => readFile(file, "utf8"))) as Validation;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async list(userId: string) {
    let names: string[];
    try {
      names = await readdir(this.dir(userId));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    const all = await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => this.get(userId, n.slice(0, -5))));
    return all.filter((v) => v !== null).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async remove(userId: string, id: string) {
    if (ID.test(id)) await this.inTurn(id, () => rm(path.join(this.dir(userId), `${id}.json`), { force: true, maxRetries: 5 }));
  }
}
