import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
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
     test("environment", () => { if (process.env.NODE_OPTIONS !== "--no-warnings") throw new Error("changed"); });`,
  );
  writeFileSync(
    join(folder, "shared.mjs"),
    `import { test } from "node:test"; export const same = () => test("same", ${no});`,
  );
  writeFileSync(
    join(folder, "two.test.mjs"),
    `import { after } from "node:test"; import { same } from "./shared.mjs"; same(); after(${no});`,
  );
  writeFileSync(join(folder, "none.test.mjs"), "");
  writeFileSync(join(folder, "broken.test.mjs"), "throw new Error('no');");
  // Inside a test, Node's runner would report to this one.
  const { NODE_TEST_CONTEXT: _outer, NODE_OPTIONS: _options, ...env } = process.env;
  const run = (to: string, ...files: string[]) => {
    const own = pathToFileURL(join(import.meta.dirname, "test-results.ts"));
    own.searchParams.set("to", to);
    const reporters = ["spec", own.href].map((each) => `--test-reporter=${each} --test-reporter-destination=stdout`);
    const NODE_OPTIONS = `${reporters.join(" ")} --no-warnings`;
    return spawnSync(process.execPath, ["--test", ...files], {
      cwd: folder,
      encoding: "utf8",
      env: { ...env, NODE_OPTIONS },
    });
  };
  const { status, stdout } = run(
    join(folder, "results"),
    "one.test.mjs",
    "two.test.mjs",
    "none.test.mjs",
    "broken.test.mjs",
  );
  const lines = globSync(join(folder, "results/*.jsonl")).flatMap((file) =>
    readFileSync(file, "utf8").trim().split("\n"),
  );
  const found = lines.map((line) => {
    const { file, source, path, passed }: Result = JSON.parse(line);
    return `${basename(file)}${source ? ` (${basename(source)})` : ""}: ${path.join(" > ")} ${passed ?? "undecided"}`;
  });
  assert.deepEqual(found.sort(), [
    "one.test.mjs: environment true",
    "one.test.mjs: group > outer > inner false",
    "one.test.mjs: group > outer undecided",
    "one.test.mjs: group > same true",
    "one.test.mjs: group undecided",
    "one.test.mjs: left out undecided",
    "one.test.mjs: setup > never ran undecided",
    "one.test.mjs: setup undecided",
    "one.test.mjs: to do undecided",
    "two.test.mjs (shared.mjs): same false",
  ]);
  assert.equal(status, 1);
  assert.match(stdout, /✔ environment/);

  // A file is no folder. The test passes all the same.
  writeFileSync(join(folder, "three.test.mjs"), `import { test } from "node:test"; test("good", () => {});`);
  const unkept = run(join(folder, "one.test.mjs"), "three.test.mjs");
  assert.equal(unkept.status, 0, unkept.stderr.replaceAll(folder, ""));
  assert.match(unkept.stderr, /can't be kept/);
});
