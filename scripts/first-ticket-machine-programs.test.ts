import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { emptyHome } from "./first-ticket-home.ts";

describe("first ticket machine programs", () => {
  // Why: a home holds a database's files and secrets. Left behind, each run would add another one, and no test would notice.
  it("the home is gone once the process has ended", async () => {
    const previous = new Set(process.rawListeners("exit"));
    const home = await emptyHome(undefined, async () => 20_001);
    const added = process.rawListeners("exit").filter((listener) => !previous.has(listener));
    try {
      expect(existsSync(home.user)).toBe(true);
      expect(added).toHaveLength(1);
    } finally {
      for (const listener of added) listener.call(process, 0);
    }
    expect(existsSync(home.user)).toBe(false);
  });
});
