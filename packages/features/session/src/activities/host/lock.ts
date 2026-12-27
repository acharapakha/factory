import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";

/** How long the clean-up may hold one project. Then its process ends, which gives the lock back. */
export const CLEAN_UP_MS = 60_000;
/** SQLite's code for a lock that another connection holds. */
const BUSY = 5;
/** A connection that nothing refers to is collected, and that would give its lock back. */
const held = new Set<DatabaseSync>();

/**
 * Holds a project's host folder, so that only one process works with its run. The system gives the lock back when the
 * process ends, however it ends, and no program that it started inherits it. Without the lock the answer is who has it.
 */
export async function holdHost(
  root: string,
  name: string,
  waitMs = 0,
): Promise<{ release(): void } | { heldBy: string }> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const holder = join(root, "lock-holder");
  const end = Date.now() + waitMs;
  for (;;) {
    const lock = new DatabaseSync(join(root, "host.lock"), { timeout: 0 });
    try {
      lock.exec("BEGIN EXCLUSIVE");
      // Only for the message of whoever finds the lock held.
      await writeFile(holder, `${name} (process ${process.pid})`, { mode: 0o600 });
      held.add(lock);
      return {
        release: () => {
          if (held.delete(lock)) lock.close();
        },
      };
    } catch (error) {
      lock.close();
      if (!(error instanceof Error && "errcode" in error && error.errcode === BUSY)) throw error;
    }
    if (Date.now() >= end) return { heldBy: (await readFile(holder, "utf8").catch(() => "")) || "another process" };
    await pause(200);
  }
}
