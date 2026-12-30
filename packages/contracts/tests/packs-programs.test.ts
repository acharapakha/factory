import { afterEach, describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { runCli } from "./contracts-cli.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const WORKSPACE = resolve(PACKAGE, "../..");
const PACKS = join(WORKSPACE, "packages/packs");

function write(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
}

function checkPack(workspace: string) {
  return runCli([
    "check-pack",
    "--root",
    join(workspace, "packages/contracts"),
    join(workspace, "packages/packs/pack-core"),
  ]);
}

describe("packs programs", () => {
  const cleanups: (() => unknown)[] = [];
  afterEach(() => {
    const errors: unknown[] = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
  });

  it("the packs test script validates the pack from package, root and CI and fails on a broken pack", async () => {
    const manifest: { scripts: { test: string } } = JSON.parse(readFileSync(join(PACKS, "package.json"), "utf8"));
    expect(manifest.scripts.test).toMatch(/^bun test --timeout=30000 --test-name-pattern=.*packs real pack-core /);
    expect(manifest.scripts.test).toContain("../contracts/tests/packs.test.ts");
    expect(manifest.scripts.test).toContain("../domain/work/tests/pack-parity.test.ts");
    expect(manifest.scripts.test).toContain("../domain/work/tests/kind.test.ts");
    expect(manifest.scripts.test).toContain("../contracts/tests/pack-ticket.test.ts");
    const result = await checkPack(WORKSPACE);
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toMatch(/packs ok \(authoring, 12 files, content-digest sha256:[0-9a-f]{64}/);

    const dir = mkdtempSync(join(tmpdir(), "pack-core-script-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "packages"), { recursive: true });
    symlinkSync(PACKAGE, join(dir, "packages/contracts"), "dir");
    const brokenCore = join(dir, "packages/packs/pack-core");
    cpSync(join(PACKS, "pack-core"), brokenCore, { recursive: true });
    rmSync(join(brokenCore, ".turbo"), { recursive: true, force: true });
    write(join(brokenCore, ".turbo/turbo-test.log"), "pack tests completed");
    const logged = await checkPack(dir);
    expect(logged.status, logged.stderr || logged.stdout).toBe(0);
    expect(logged.stdout).toBe(result.stdout);
    rmSync(join(brokenCore, ".turbo"), { recursive: true, force: true });
    symlinkSync(dir, join(brokenCore, ".turbo"), "dir");
    const linkedTurbo = await checkPack(dir);
    expect(linkedTurbo.status, linkedTurbo.stderr || linkedTurbo.stdout).toBe(1);
    expect(linkedTurbo.stdout).toMatch(/packs pack-data-only .*\.turbo:\/:/);

    rmSync(join(brokenCore, ".turbo"), { recursive: true, force: true });
    const validatorPath = join(brokenCore, "roles/validator.yaml");
    write(validatorPath, readFileSync(validatorPath, "utf8").replace("  - check_in", "  - check_in\n  - propose_edit"));

    const broken = await checkPack(dir);
    expect(broken.status, broken.stderr || broken.stdout).toBe(1);
    expect(broken.stdout).toMatch(
      /packs pack-tool-permissions .*validator\.yaml:\/tools: propose_edit exceeds role permissions/,
    );
  }, 30_000);
});
