import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { required } from "@acharapakha/factory-testkit/isolation-manifest";
import { select } from "./ci-jobs.ts";

// Why: a successful Node process can have omitted or skipped a required proof.
test("requires every registered isolation proof to pass", async () => {
  const [first, ...remaining] = required;
  if (!first) expect.unreachable();
  const label = JSON.stringify(first);
  const otherProofs = remaining.map((name) => `test(${JSON.stringify(name)}, () => {});`).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "isolation-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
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
    await (() => {
      writeFileSync(file, `import { test } from "node:test";\n${proof}\n${otherProofs}`);
      const result = spawnSync(process.execPath, ["--test", "--test-reporter=./scripts/isolation-reporter.ts", file], {
        encoding: "utf8",
        env,
      });
      expect(result.status, result.stdout || result.stderr).toBe(status);
      if (!result.stdout.includes(`Isolation proof: ${outcome} — ${first}`))
        expect.unreachable(result.stdout || result.stderr);
    })();
  }
});

// Why: a proof that belongs to no part, or a part that CI doesn't start, would be left out without a word.
test("CI runs every part, and every database proof belongs to exactly one", () => {
  const run = (command: string, ...args: string[]) => {
    const result = spawnSync(command, args, { encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim().split("\n");
  };
  const rows = run("bash", "packages/platform-db/tests/postgres.sh", "--files").map((line) => line.split(" "));
  const started = select("push", []).isolation?.map(({ part }) => part);
  expect(started?.sort()).toStrictEqual([...new Set(rows.map(([part]) => part))].sort());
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
  // These halves of one file run in two parts.
  const divided = "apps/api/tests/projects.postgres.ts";
  const both = rows.filter(([, file]) => file === divided).map(([part]) => part);
  expect(both).toStrictEqual(["setup", "projects"]);
  const named = rows.filter(([part, file]) => part !== "projects" || file !== divided).map(([, file]) => file);
  for (const file of proofs) expect(named.filter((name) => name === file).length, file).toBe(1);
  expect(new Set(named).size).toBe(named.length);
  for (const file of named) if (!readFileSync(file ?? "", "utf8").includes("test(")) expect.unreachable(file);
});

// Why: one half skips by name, and that also skips a test inside another one. Then neither half would run it.
test("no test inside another one has a name that divides the halves", () => {
  const script = readFileSync("packages/platform-db/tests/postgres.sh", "utf8");
  const patterns = new Map(
    [...script.matchAll(/^ *(?:half=|(\w+)\) halves )'([^']+)'/gm)].map(([, part = "projects", names = ""]) => [
      part,
      names,
    ]),
  );
  expect([...patterns.keys()]).toStrictEqual(["projects", "approvals", "items"]);
  const first = script.match(/^first='([^']+)'/m)?.[1];
  if (!first) expect.unreachable();
  // One half skips exactly what the other one runs.
  expect(script).toMatch(/--test-skip-pattern="\$half\|\$first" "\$projects"/);
  expect(script).toMatch(/--test-skip-pattern="\$half" --test-name-pattern="\$first" "\$projects"/);
  const files = execFileSync("bash", ["packages/platform-db/tests/postgres.sh", "--files"], { encoding: "utf8" });
  for (const [, part = "", file = ""] of files.matchAll(/^(\w+) (.+)$/gm)) {
    const names = patterns.get(part);
    if (names === undefined) continue;
    for (const [, name = ""] of readFileSync(file, "utf8").matchAll(/\w+\.test\(\s*["'`]([^"'`]+)/g)) {
      expect(name, file).not.toMatch(new RegExp(names));
      if (part === "projects") expect(name, file).not.toMatch(new RegExp(first));
    }
  }
});
