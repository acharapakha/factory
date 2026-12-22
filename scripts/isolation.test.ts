import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const cli = (...args: string[]) => spawnSync(process.execPath, ["scripts/isolation.ts", ...args], { encoding: "utf8" });

// Why: an unknown diff or a main run must require proof, while a docs-only PR can avoid the stack.
test("selects isolation unless the change is known to be irrelevant", () => {
  for (const [event, paths, expected] of [
    ["pull_request", "docs/adr/example.md\0", "false"],
    ["push", "docs/adr/example.md\0", "true"],
    ["pull_request", "", "true"],
    ["pull_request", "docs/adr/example.md\0new-surface/file.ts\0", "true"],
    ["pull_request", "docs/adr/looks-safe.md", "true"],
    ["pull_request", "packages/platform-db/schema/tables.yaml\0", "true"],
  ] as const) {
    const result = spawnSync(process.execPath, ["scripts/isolation.ts", "select", event], {
      encoding: "utf8",
      input: paths,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }
});

// Why: the aggregate check must distinguish an approved skip from an incomplete required run.
test("accepts a required success or an explicitly approved skip", () => {
  for (const [required, result, status] of [
    ["true", "success", 0],
    ["false", "skipped", 0],
    ["true", "skipped", 1],
    ["true", "cancelled", 1],
    ["true", "failure", 1],
    ["", "skipped", 1],
  ] as const) {
    const checked = cli("gate", required, result);
    assert.equal(checked.status, status);
    if (status === 1) assert.match(checked.stderr, /Isolation gate/);
  }
});

// Why: a successful Node process can have omitted or skipped a required proof.
test("requires every registered PostgreSQL proof to pass", async (t) => {
  const { required } = await import("../packages/testkit/isolation-manifest.ts");
  assert.ok(required.length > 0);
  const dir = mkdtempSync(join(tmpdir(), "isolation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "proofs.mjs");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.GITHUB_STEP_SUMMARY;
  for (const [mode, status, outcome] of [
    ["pass", 0, "PASSED"],
    ["missing", 1, "MISSING"],
    ["skip", 1, "SKIPPED"],
    ["fail", 1, "FAILED"],
  ] as const) {
    const source = required
      .map((name, index) => {
        if (index !== 0 || mode === "pass") return `test(${JSON.stringify(name)}, () => {});`;
        if (mode === "skip") return `test.skip(${JSON.stringify(name)}, () => {});`;
        if (mode === "fail") return `test(${JSON.stringify(name)}, () => { throw Error("failed"); });`;
        return "";
      })
      .join("\n");
    writeFileSync(
      file,
      `import { test } from "node:test";
${source}`,
    );
    const result = spawnSync(process.execPath, ["--test", "--test-reporter=./scripts/isolation-reporter.ts", file], {
      encoding: "utf8",
      env,
    });
    assert.match(result.stdout, new RegExp(`Isolation proof: ${outcome}`), result.stderr);
    assert.equal(result.status, status);
  }
});
