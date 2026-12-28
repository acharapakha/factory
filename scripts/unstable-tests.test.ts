import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Result } from "./test-results.ts";
import { markdown, type Run, read, type Tested, unstable } from "./unstable-tests.ts";

const run = (id: number, tree: string, conclusion = "success", attempt = 1): Run => ({
  id,
  tree,
  conclusion,
  attempt,
  url: `https://example.test/${id}`,
});
const result = (name: string, passed: boolean | undefined, file = "a.test.ts", group = "group"): Result => ({
  file,
  path: [group, name],
  ...(passed !== undefined && { passed }),
});
const job = (...results: Result[]): Tested => ({ job: "test-0", results });
const [good, bad, out] = [result("one", true), result("one", false), result("one", undefined)];
const group: Result = { file: "a.test.ts", path: ["group"] };
const names = (runs: readonly Run[], tested: Record<number, readonly Tested[]>) =>
  unstable(runs, ({ id }) => tested[id] ?? assert.fail(`run ${id} is not needed`)).map(
    ({ path, times, runs }) => `${path.at(-1)} ${times} ${[...runs].map(({ id }) => id)}`,
  );

test("a test counts when it failed and passed on the same files, over runs, attempts and trees", () => {
  const found = names([run(1, "x", "failure"), run(2, "x"), run(3, "y", "success", 3)], {
    1: [job(bad, result("two", true))],
    2: [job(good, result("two", true))],
    3: [job(bad, result("two", false)), job(bad), job(good, result("two", true))],
  });
  assert.deepEqual(found, ["one 3 1,3", "two 1 3"]);
});

test("a test is not named without a pass of its own on the same files", () => {
  const two = [run(1, "x", "failure"), run(2, "x", "failure")];
  for (const [what, first, second] of [
    ["always red", job(bad), job(bad)],
    ["left out", job(bad), job()],
    ["another file", job(bad), job(result("one", true, "b.test.ts"))],
    ["another file that it imports", job({ ...bad, source: "b.ts" }), job({ ...good, source: "c.ts" })],
    ["another group", job(bad), job(result("one", true, "a.test.ts", "other"))],
    ["another job", job(bad), { job: "live-0", results: [good] }],
    ["two of one name", job(bad, good), job(good, good)],
    ["in two groups of one name", job(bad, group, group), job(group, group, good)],
    ["two of one name, and one was left out", job(bad, out), job(out, good)],
  ] as const)
    assert.deepEqual(names(two, { 1: [first], 2: [second] }), [], what);
  // Files that nobody knows any more.
  assert.deepEqual(
    names(
      [
        { ...run(1, "", "failure"), tree: null },
        { ...run(2, ""), tree: null },
      ],
      {},
    ),
    [],
  );
  // Other files, or never red: nothing is even read.
  assert.deepEqual(names([run(1, "x", "failure"), run(2, "y"), run(3, "z"), run(4, "z")], {}), []);
});

test("the artifacts of a run are read by job and attempt", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "unstable-tests-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [artifact, line] of [
    ["tests-1-test-0", bad],
    ["tests-2-test-0", good],
  ] as const) {
    mkdirSync(join(folder, artifact));
    writeFileSync(join(folder, artifact, "some.jsonl"), `${JSON.stringify(line)}\n`);
  }
  const tested = read(folder);
  assert.deepEqual(
    tested.map(({ job }) => job),
    ["test-0", "test-0"],
  );
  assert.equal(unstable([run(1, "x", "success", 2)], () => tested).length, 1);
});

// Why: the text goes into a page that people read, where a name could call people or draw a link.
test("a test's name stays text", () => {
  const name = "a` | @somebody [x](https://example.test)";
  const tests = unstable([run(1, "x", "success", 2)], () => [job(result(name, false)), job(result(name, true))]);
  assert.match(
    markdown(tests, 3),
    /\n\| 1 \| `group` > `aˋ ¦ @somebody \[x\]\(https:\/\/example\.test\)` \| `a\.test\.ts` \| `test-0` \|/,
  );
  assert.match(markdown([], 3), /last 3 days\n\nNone\.\n$/);
});
