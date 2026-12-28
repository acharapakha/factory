import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
  for (const conclusion of [null, "skipped"])
    assert.equal(report(url, [{ ...failed, conclusion }], [], true).action, "none");
});

// Why: logs can carry links, mentions and commands written by a pull request.
test("test names and job names stay text", () => {
  const name = "#12 bad](https://example.test) <img> @team `$(echo bad)`";
  const tests = failedTests(`2026-01-01T00:00:00Z   not ok 1 - ${name}\n✖ another (20ms)\n`);
  assert.deepEqual(tests, [name, "another"]);
  const { body } = report(url, [{ ...failed, name, tests }], [], false);
  assert.doesNotMatch(body, /@|<img>|\]\(https:\/\/example.test\)|\$\(echo/);
  assert.ok(body.includes("another"));
  assert.ok(body.includes("&#65283;12"));
  assert.doesNotMatch(body, /(?:#|&#35;)12/);
});

// Why: a timeout can leave a cancelled job in a failed run.
test("a cancelled job is named", () => {
  const result = report(url, [{ ...failed, conclusion: "cancelled" }], [], true);
  assert.equal(result.action, "comment");
  assert.match(result.body, /isolation.*projects.*job\/7/);
});

// Why: the gate repeats the failure unless it alone found a missing check.
test("ci-ok is listed only when it failed alone", () => {
  const gate = { ...failed, name: "ci-ok", id: 8 };
  assert.doesNotMatch(report(url, [failed, gate], [], true).body, /job\/8/);
  assert.match(report(url, [gate], [], true).body, /job\/8/);
});

// Why: even a matching lockfile change can have passed audit before a new advisory.
test("a tested merge is only a possibility", () => {
  const audit = { ...failed, name: "audit" };
  const change = { number: 30, files: ["pnpm-lock.yaml"], ran: ["audit"] };
  const { body } = report(url, [audit], [change], true);
  assert.match(body, /#30/);
  assert.doesNotMatch(body, /Most likely/);
});

// Why: rerunning a green night must leave a newer failure open.
test("only the newest night can post a recovery and close the issue", () => {
  const check = (id: number) => {
    const preload = `
      globalThis.fetch = async (path, {method}) => {
        if (method !== "GET") { console.log(method); return Response.json({}); }
        if (path.includes("/issues?")) return Response.json([{number: 7}]);
        if (path.includes("/jobs?")) return Response.json({total_count: 1, jobs: [{id: 1, name: "ci-ok", conclusion: "success"}]});
        const event = new URL(path).searchParams.get("event");
        const day = event === "schedule" ? 1 : 2;
        return Response.json({total_count: 1, workflow_runs: [{event, id: day, head_branch: "main",
          path: ".github/workflows/ci.yml", created_at: "2026-01-0" + day + "T00:00:00Z"}]});
      };`;
    return execFileSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "scripts/nightly.ts"],
      {
        encoding: "utf8",
        env: { GITHUB_API_URL: "https://example.test", GITHUB_RUN_ID: String(id), NEEDS: "{}" },
      },
    );
  };
  assert.equal(check(1), "");
  assert.equal(check(2), "POST\nPATCH\n");
});
