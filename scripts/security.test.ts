import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Scanner } from "../packages/platform/scan/src/index.ts";
import {
  inspectTestFile,
  parseAddedLines,
  SECURITY_PROMISES,
  type SecurityPromise,
  scanDiff,
  verifyPromises,
} from "./security.ts";

const script = join(import.meta.dirname, "security.ts");

function makeRepo(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "security-diff-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.invalid", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main");
  const commit = (files: Readonly<Record<string, string | null>>, message = "change") => {
    for (const [path, content] of Object.entries(files)) {
      const full = join(root, path);
      mkdirSync(dirname(full), { recursive: true });
      if (content === null) rmSync(full);
      else writeFileSync(full, content);
    }
    git("add", "--all");
    git("commit", "-m", message, "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  return { root, commit };
}

// Why: the checked list must always stay in sync with real, active tests in the repository.
test("every listed security promise resolves to active tests in this repository", () => {
  assert.equal(SECURITY_PROMISES.length, 9);
  const result = verifyPromises(SECURITY_PROMISES, join(import.meta.dirname, ".."));
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.deepEqual(result.errors, []);
});

// Why: a removed, renamed, commented-out, or skipped test would silently drop a security proof.
test("verifyPromises fails when a promise has no test or when a named test is missing, skipped, or narrowed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "security-promises-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const check = (source: string | null, promise: SecurityPromise) => {
    if (source !== null) writeFileSync(join(dir, "sample.test.ts"), source);
    return verifyPromises([promise], dir);
  };
  const ref = (name = "holds"): SecurityPromise => ({
    id: "p1",
    promise: "Example promise",
    tests: [{ file: "sample.test.ts", test: name, job: "package" }],
  });

  // No tests and no open gap fails; an explicit open gap with a reason is reported.
  assert.equal(verifyPromises([{ id: "empty", promise: "Empty", tests: [] }], dir).ok, false);
  const gap = verifyPromises(
    [{ id: "gap", promise: "Gap", tests: [], openGap: { reason: "needs real hardware" } }],
    dir,
  );
  assert.equal(gap.ok, true);
  assert.ok(gap.summaryLines.some((line) => line.includes("OPEN GAP (needs real hardware)")));

  // Missing file fails.
  assert.equal(check(null, ref()).ok, false);

  // Active test (including after regexes with quotes and braces) passes.
  const active = `
    import { describe, test } from "node:test";
    const re = /"test(\\"fake\\")"/;
    const other = /\\{skip: true\\}/;
    test("holds", { timeout: 5000, skip: false }, async (t) => {
      await t.test("nested", () => {});
    });
    describe("suite", () => {
      test("nested active", () => {});
    });
  `;
  assert.equal(check(active, ref("holds")).ok, true);
  assert.equal(check(active, ref("nested active")).ok, true);

  // Every way of removing, commenting, skipping, or narrowing a test fails.
  const broken: readonly (readonly [label: string, source: string])[] = [
    ["missing name", `test("renamed", () => {});`],
    ["line comment", `// test("holds", () => {});`],
    ["block comment", `/* test("holds", () => {}); */`],
    ["test.skip", `test.skip("holds", () => {});`],
    ["test.todo", `test.todo("holds", () => {});`],
    ["options skip true", `test("holds", { skip: true }, () => {});`],
    ["options skip shorthand", `const skip = true;\ntest("holds", { skip }, () => {});`],
    ["options skip variable", `test("holds", { skip: noDocker }, () => {});`],
    ["options todo", `test("holds", { todo: "later" }, () => {});`],
    ["no callback todo", `test("holds");`],
    ["callback t.skip", `test("holds", (t) => { t.skip("not now"); });`],
    ["callback t.todo", `test("holds", (t) => { t.todo("later"); });`],
    ["describe.skip", `describe.skip("s", () => { test("holds", () => {}); });`],
    ["describe options skip", `describe("s", { skip: true }, () => { test("holds", () => {}); });`],
    ["test.only in same file", `test.only("other", () => {});\ntest("holds", () => {});`],
    ["describe.only in same file", `describe.only("s", () => { test("holds", () => {}); });`],
  ];
  for (const [label, source] of broken) {
    const result = check(source, ref("holds"));
    assert.equal(result.ok, false, `expected failure for ${label}`);
  }
});

// Why: regexes, strings, and template interpolations must not confuse the test inspector.
test("inspectTestFile ignores strings and template expressions while finding real tests", () => {
  const source = `
    const msg = 'test.skip("real", () => {})';
    const tmpl = \`prefix \${\`test.only('x', () => {})\`} suffix\`;
    test("real", () => { const s = "t.skip()"; void s; });
  `;
  const inspected = inspectTestFile(source);
  assert.equal(inspected.hasOnly, false);
  assert.deepEqual(inspected.tests, [{ name: "real", status: "active" }]);
});

// Why: a secret pattern added in a file or commit message must stop the change without printing the secret.
test("diff scan stops when a change adds a secret pattern without showing the value", async (t) => {
  const { root, commit } = makeRepo(t);
  const canary = ["synthetic", "secret", "pattern", "9876543210"].join("-");
  const scanner: Scanner = {
    async scan(bytes) {
      const lines = Buffer.from(bytes).toString("utf8").split("\n");
      const findings = [];
      for (let i = 0; i < lines.length; i += 1) {
        const col = (lines[i] ?? "").indexOf(canary);
        if (col >= 0) {
          findings.push({
            kind: "rule" as const,
            rule: "fixture-secret",
            startLine: i + 1,
            startColumn: col + 1,
            endLine: i + 1,
            endColumn: col + canary.length,
          });
        }
      }
      return { ok: true, value: findings };
    },
  };

  const base = commit({ "src/a.ts": "line 1\nline 2\nline 3\n", "src/old.ts": `${canary}\n` }, "initial");
  // Removing an old secret line and adding clean code passes.
  const clean = commit({ "src/old.ts": "cleaned\n", "src/b.ts": "export const x = 1;\n" }, "clean change");
  const cleanResult = await scanDiff({ cwd: root, base, head: clean, scanner });
  assert.equal(cleanResult.ok, true);
  assert.deepEqual(cleanResult.findings, []);

  // Adding a secret on line 4 of a file is caught with the exact target line number and without echoing the value.
  const leakedFile = commit({ "src/a.ts": `line 1\nline 2\nline 3\nconst key = "${canary}";\n` }, "add key");
  const fileResult = await scanDiff({ cwd: root, base: clean, head: leakedFile, scanner });
  assert.equal(fileResult.ok, false);
  assert.deepEqual(fileResult.findings, [{ location: "src/a.ts:4", rule: "fixture-secret" }]);
  assert.equal(JSON.stringify(fileResult).includes(canary), false);

  // Adding a secret in a commit message is caught even with an empty file diff.
  const leakedCommit = commit({}, `wip: leaked ${canary}`);
  const commitResult = await scanDiff({ cwd: root, base: leakedFile, head: leakedCommit, scanner });
  assert.equal(commitResult.ok, false);
  assert.equal(commitResult.findings.length, 1);
  assert.match(commitResult.findings[0]?.location ?? "", /^commit [0-9a-f]{12}$/);
  assert.equal(commitResult.findings[0]?.rule, "fixture-secret");
  assert.equal(JSON.stringify(commitResult).includes(canary), false);

  // Chunking a large file preserves exact line numbers.
  const chunked = commit({ "src/c.ts": `aaa\nbbb\nccc\n${canary}\n` }, "chunked");
  const chunkResult = await scanDiff({ cwd: root, base: leakedCommit, head: chunked, scanner, maxChunkBytes: 10 });
  assert.equal(chunkResult.ok, false);
  assert.deepEqual(chunkResult.findings, [{ location: "src/c.ts:4", rule: "fixture-secret" }]);

  // A scanner error fails closed rather than passing clean.
  const failing: Scanner = {
    async scan() {
      return { ok: false, error: { kind: "decode-depth-exceeded", limit: 2 } };
    },
  };
  const errResult = await scanDiff({ cwd: root, base: clean, head: leakedFile, scanner: failing });
  assert.equal(errResult.ok, false);
  assert.match(errResult.error ?? "", /decode-depth-exceeded/);
});

// Why: unified diff parser must ignore removed lines and file headers while tracking added line numbers.
test("parseAddedLines extracts only added lines with target line numbers", () => {
  const diff = [
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -10,2 +10,3 @@",
    "-removed",
    "+first added",
    "+second added",
    "diff --git a/gone.ts b/gone.ts",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-deleted line",
  ].join("\n");
  assert.deepEqual(parseAddedLines(diff), [
    {
      file: "a.ts",
      lines: [
        { lineNumber: 10, text: "first added" },
        { lineNumber: 11, text: "second added" },
      ],
    },
  ]);
});

// Why: the CLI must exit 0 for check-promises and non-zero for invalid arguments.
test("CLI runs check-promises and refuses unknown commands", () => {
  const okRun = spawnSync(process.execPath, [script, "check-promises"], {
    cwd: join(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  assert.equal(okRun.status, 0, okRun.stderr);
  assert.match(okRun.stdout, /9 promises verified/);

  const badRun = spawnSync(process.execPath, [script, "unknown"], {
    cwd: join(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  assert.equal(badRun.status, 1);
});
