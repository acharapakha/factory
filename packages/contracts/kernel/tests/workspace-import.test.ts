import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Result } from "@acharapakha/factory-contracts/kernel";

const packageDir = resolve(import.meta.dirname, "../..");

describe("workspace import", () => {
  // A fresh workspace consumer must resolve the package export to the same runnable TypeScript source.
  it("a consumer imports kernel's .ts source through a workspace symlink and runs it", async () => {
    const consumer = mkdtempSync(join(tmpdir(), "kernel-consumer-"));
    try {
      const link = join(consumer, "node_modules", "@acharapakha", "factory-contracts");
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(packageDir, link, "dir");
      writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module" }));
      const entry = Bun.resolveSync("@acharapakha/factory-contracts/kernel", consumer);
      expect(entry).toBe(join(packageDir, "kernel/src/index.ts"));
      expect(Bun.resolveSync("@acharapakha/factory-contracts/kernel", import.meta.dirname)).toBe(entry);
      const { ok, err } = await import("@acharapakha/factory-contracts/kernel");
      const results: readonly Result<number, string>[] = [ok(1), err("nope")];
      expect(results).toStrictEqual([
        { ok: true, value: 1 },
        { ok: false, error: "nope" },
      ]);
    } finally {
      rmSync(consumer, { recursive: true, force: true });
    }
  });
});
