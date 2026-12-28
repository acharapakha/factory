import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import type { Result } from "./test-results.ts";

test("each test's file, groups and result are kept, and the log and the tests' own environment stay as they were", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "test-results-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const no = '() => { throw new Error("no"); }';
  writeFileSync(
    join(folder, "one.test.mjs"),
    `import { before, suite, test } from "node:test";
     suite("group", { concurrency: true }, () => {
       test("same", () => new Promise((done) => setTimeout(done, 50)));
       test("outer", (t) => t.test("inner", ${no}));
     });
     suite("left out", { skip: true }, () => { test("same", () => {}); });
     suite("setup", () => { before(${no}); test("never ran", () => {}); });
     test("to do", { todo: true }, ${no});
     test("environment", () => { if (process.env.NODE_OPTIONS !== undefined) throw new Error("changed"); });`,
  );
  writeFileSync(join(folder, "two.test.mjs"), `import { test } from "node:test"; test("same", ${no});`);
  // Inside a test, Node's runner would report to this one.
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
  const reporters = ["spec", join(import.meta.dirname, "test-results.ts")];
  const { stdout } = spawnSync(process.execPath, ["--test", "one.test.mjs", "two.test.mjs"], {
    cwd: folder,
    encoding: "utf8",
    env: {
      ...env,
      TEST_RESULTS: join(folder, "results"),
      NODE_OPTIONS: reporters.map((each) => `--test-reporter=${each} --test-reporter-destination=stdout`).join(" "),
    },
  });
  const lines = globSync(join(folder, "results/*.jsonl")).flatMap((file) =>
    readFileSync(file, "utf8").trim().split("\n"),
  );
  const found = lines.map((line) => {
    const { file, path, passed }: Result = JSON.parse(line);
    return `${basename(file)}: ${path.join(" > ")} ${passed ? "passed" : "failed"}`;
  });
  assert.deepEqual(found.sort(), [
    "one.test.mjs: environment passed",
    "one.test.mjs: group > outer > inner failed",
    "one.test.mjs: group > same passed",
    "one.test.mjs: setup failed",
    "two.test.mjs: same failed",
  ]);
  assert.match(stdout, /✔ environment/);
});
