import { mock } from "bun:test";
import * as sqlite from "node:sqlite";

/** The launcher still acquires and disposes its start lock. Model SQLite's exclusive lock in memory. */
export async function withStartLock<T>(run: () => Promise<T>): Promise<T> {
  const original = { ...sqlite };
  const held = new Set<string>();
  mock.module("node:sqlite", () => ({
    ...original,
    DatabaseSync: class {
      #owns = false;
      readonly path: string;
      constructor(path: string) {
        this.path = path;
      }
      exec(sql: string) {
        if (sql !== "PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE") throw new Error(`Unexpected SQL: ${sql}`);
        if (held.has(this.path)) throw new Error("locked");
        held.add(this.path);
        this.#owns = true;
      }
      close() {
        if (this.#owns) held.delete(this.path);
        this.#owns = false;
      }
      [Symbol.dispose]() {
        this.close();
      }
    },
  }));
  try {
    return await run();
  } finally {
    mock.module("node:sqlite", () => original);
  }
}
