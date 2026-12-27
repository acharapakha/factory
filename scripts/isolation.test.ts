import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { required } from "@acharapakha/factory-testkit/isolation-manifest";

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
    ["pull_request", "apps/runner/src/bindings/tracing.ts\0", "true"],
    ["pull_request", "packages/platform/otel/src/export.ts\0", "true"],
    ["pull_request", "scripts/runner-telemetry.live.ts\0", "true"],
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
test("requires every registered isolation proof to pass", async (t) => {
  const [first, ...remaining] = required;
  assert.ok(first);
  const label = JSON.stringify(first);
  const otherProofs = remaining.map((name) => `test(${JSON.stringify(name)}, () => {});`).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "isolation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "proofs.mjs");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.GITHUB_STEP_SUMMARY;
  for (const [mode, proof, status, outcome] of [
    ["pass", `test(${label}, async (t) => { await t.test("child", () => {}); });`, 0, "PASSED"],
    ["missing", "", 1, "MISSING"],
    ["skip", `test.skip(${label}, () => {});`, 1, "SKIPPED"],
    ["empty skip reason", `test(${label}, (t) => t.skip(""));`, 1, "SKIPPED"],
    ["empty todo reason", `test(${label}, (t) => t.todo(""));`, 1, "SKIPPED"],
    [
      "skipped subtest",
      `test(${label}, async (t) => { await t.test("child", (c) => c.skip("skipped")); });`,
      1,
      "INCOMPLETE",
    ],
    [
      "todo subtest",
      `test(${label}, async (t) => {
        await t.test("child", { todo: "later" }, () => { throw Error("failed"); });
      });`,
      1,
      "INCOMPLETE",
    ],
    ["fail", `test(${label}, () => { throw Error("failed"); });`, 1, "FAILED"],
  ] as const) {
    await t.test(mode, () => {
      writeFileSync(file, `import { test } from "node:test";\n${proof}\n${otherProofs}`);
      const result = spawnSync(process.execPath, ["--test", "--test-reporter=./scripts/isolation-reporter.ts", file], {
        encoding: "utf8",
        env,
      });
      assert.equal(result.status, status, result.stdout || result.stderr);
      assert.ok(result.stdout.includes(`Isolation proof: ${outcome} — ${first}`), result.stdout || result.stderr);
    });
  }
});

// Why: a proof that belongs to no part, or a part that CI doesn't start, would be left out without a word.
test("CI runs every part, and every database proof belongs to exactly one", () => {
  const run = (command: string, ...args: string[]) => {
    const result = spawnSync(command, args, { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split("\n");
  };
  const rows = run("bash", "packages/platform-db/tests/postgres.sh", "--files").map((line) => line.split(" "));
  const [, parts = ""] = /part: \[(.+)\]/.exec(readFileSync(".github/workflows/ci.yml", "utf8")) ?? [];
  assert.deepEqual(parts.split(", ").sort(), [...new Set(rows.map(([part]) => part))].sort());
  // A proof says in its first lines who starts it, or by its name.
  const proofs = run(
    "git",
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "apps/*.ts",
    "packages/*.ts",
  ).filter(
    (file) =>
      !file.includes("/fixtures/") &&
      (file.endsWith(".postgres.ts") || /^(\/\/.*\n)*\/\/.*tests\/postgres\.sh/.test(readFileSync(file, "utf8"))),
  );
  const named = rows.map(([, file]) => file);
  for (const file of proofs) assert.equal(named.filter((name) => name === file).length, 1, file);
  assert.equal(new Set(named).size, named.length);
  for (const file of named) assert.ok(readFileSync(file ?? "", "utf8").includes("test("), file);
});
