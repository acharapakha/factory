import assert from "node:assert/strict";
import { test } from "node:test";
import { failedTests, report } from "./nightly.ts";

const url = "https://example.test/actions/runs/42";
const failed = { name: "isolation (projects)", id: 7, conclusion: "failure", tests: ["restores files"] };
const merges = [
  { number: 22, files: ["apps/api/tests/projects.postgres.ts"], ran: [failed.name] },
  { number: 21, files: ["apps/api/tests/projects.postgres.ts"], ran: [] },
];

// Why: the most recent change may have passed the very test that broke.
test("one issue follows the failure until a complete green run", () => {
  const red = report(url, [failed], merges, false);
  assert.equal(red.action, "open");
  assert.match(red.body, /isolation.*projects.*\/job\/7[\s\S]*restores files[\s\S]*#21[\s\S]*#22/);
  const again = report(url, [failed], [...merges.slice(1), { number: 20, files: ["README.md"], ran: [] }], true);
  assert.equal(again.action, "comment");
  assert.match(again.body, /Most likely: #21/);
  assert.doesNotMatch(again.body, /#20/);
  assert.match(report(url, [failed], [], true).body, /chance or the outside world/i);
  const green = report(url, [{ ...failed, name: "ci-ok", conclusion: "success" }], [], true);
  assert.equal(green.action, "close");
  assert.ok(green.body.includes(url));
  for (const conclusion of ["cancelled", null, "skipped"])
    assert.equal(report(url, [{ ...failed, conclusion }], [], true).action, "none");
});

// Why: logs can carry links, mentions and commands written by a pull request.
test("test names and job names stay text", () => {
  const name = "bad](https://example.test) <img> @team `$(echo bad)`";
  const tests = failedTests(`2026-01-01T00:00:00Z   not ok 1 - ${name}\n✖ another (20ms)\n`);
  assert.deepEqual(tests, [name, "another"]);
  const { body } = report(url, [{ ...failed, name, tests }], [], false);
  assert.doesNotMatch(body, /@|<img>|\]\(https:\/\/example.test\)|\$\(echo/);
  assert.ok(body.includes("another"));
});
