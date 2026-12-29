import { chmodSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// These fixtures can be interleaved by one test. Drain them in acquisition order, newest first.
export const fixtureCleanups: (() => unknown)[] = [];

export async function closeFixtures(cleanups = fixtureCleanups) {
  const errors: unknown[] = [];
  for (const close of cleanups.splice(0).reverse()) {
    try {
      await close();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
}

export function privateRoot() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-api-")));
  fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
  chmodSync(root, 0o700);
  return root;
}
