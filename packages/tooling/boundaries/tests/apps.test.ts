import { describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boundaries } from "./gate.ts";

const PACKAGE = join(import.meta.dirname, "..");

const c8 = async (root: string) => await boundaries("check", "--only", "C8", "--root", root);

describe("apps", () => {
  // Why: a binding that is a symlink can point at any code, in the repo or outside it; C8
  // must report it rather than follow it or skip it.
  it("C8 reports a symlinked binding and a symlinked folder in a server app without following them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "boundaries-c8-"));
    const outside = mkdtempSync(join(tmpdir(), "boundaries-c8-outside-"));
    try {
      cpSync(join(PACKAGE, "fixtures/clean"), dir, { recursive: true });
      writeFileSync(join(outside, "logic.ts"), "export const logic = 1;\n");
      symlinkSync(join(outside, "logic.ts"), join(dir, "apps/api/src/bindings/logic.ts"));
      symlinkSync(outside, join(dir, "apps/api/src/helpers"));
      const run = await c8(dir);
      expect(run.status).toBe(1);
      expect(run.stdout).toMatch(/^C8 app-unanalysable apps\/api\/src\/bindings\/logic\.ts: is a symlink/m);
      expect(run.stdout).toMatch(/^C8 app-unanalysable apps\/api\/src\/helpers: is a symlink/m);
      expect(run.stdout).not.toMatch(/helpers\/logic\.ts/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
