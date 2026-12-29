import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { failedTests, report } from "./full-run.ts";

const url = "https://example.test/actions/runs/42";
const failed = { name: "isolation (projects)", id: 7, conclusion: "failure", tests: ["restores files"] };
const merges = [
  { number: 22, files: ["apps/api/tests/projects.postgres.ts"], ran: [failed.name] },
  { number: 21, files: ["apps/api/tests/projects.postgres.ts"], ran: [] },
];

// Why: the most recent change may have passed the very test that broke.
test("one issue follows the failure until a complete green run", () => {
  const red = report(url, [failed], merges, false);
  expect(red.action).toBe("open");
  expect(red.body).toMatch(/Full run/);
  expect(red.body).toMatch(/isolation.*projects.*\/job\/7[\s\S]*restores files[\s\S]*#21[\s\S]*#22/);
  const again = report(url, [failed], [...merges.slice(1), { number: 20, files: ["README.md"], ran: [] }], true);
  expect(again.action).toBe("comment");
  expect(again.body).toMatch(/Most likely: #21/);
  expect(again.body).not.toMatch(/#20/);
  expect(report(url, [failed], [], true).body).toMatch(/chance or the outside world/i);
  const green = report(url, [{ ...failed, name: "ci-ok", conclusion: "success" }], [], true);
  expect(green.action).toBe("close");
  expect(green.body.includes(url)).toBeTruthy();
  for (const conclusion of [null, "skipped"])
    expect(report(url, [{ ...failed, conclusion }], [], true).action).toBe("none");
});

// Why: logs can carry links, mentions and commands written by a pull request.
test("test names and job names stay text", () => {
  const name = "#12 bad](https://example.test) <img> @team `$(echo bad)`";
  const tests = failedTests(`2026-01-01T00:00:00Z   not ok 1 - ${name}\n✖ another (20ms)\n`);
  expect(tests).toStrictEqual([name, "another"]);
  const { body } = report(url, [{ ...failed, name, tests }], [], false);
  expect(body).not.toMatch(/@|<img>|\]\(https:\/\/example.test\)|\$\(echo/);
  expect(body.includes("another")).toBeTruthy();
  expect(body.includes("&#65283;12")).toBeTruthy();
  expect(body).not.toMatch(/(?:#|&#35;)12/);
});

// Why: a timeout can leave a cancelled job in a failed run.
test("a cancelled job is named", () => {
  const result = report(url, [{ ...failed, conclusion: "cancelled" }], [], true);
  expect(result.action).toBe("comment");
  expect(result.body).toMatch(/isolation.*projects.*job\/7/);
});

// Why: the gate repeats the failure unless it alone found a missing check.
test("ci-ok is listed only when it failed alone", () => {
  const gate = { ...failed, name: "ci-ok", id: 8 };
  expect(report(url, [failed, gate], [], true).body).not.toMatch(/job\/8/);
  expect(report(url, [gate], [], true).body).toMatch(/job\/8/);
});

// Why: even a matching lockfile change can have passed audit before a new advisory.
test("a tested merge is only a possibility", () => {
  const audit = { ...failed, name: "audit" };
  const change = { number: 30, files: ["pnpm-lock.yaml"], ran: ["audit"] };
  const { body } = report(url, [audit], [change], true);
  expect(body).toMatch(/#30/);
  expect(body).not.toMatch(/Most likely/);
});

// Why: rerunning a green full run must leave a newer failure open.
test("only the newest full run can post a recovery and close the issue", () => {
  const check = (id: number) => {
    const preload = `
      globalThis.fetch = async (path, {method}) => {
        if (method !== "GET") { console.log(method); return Response.json({}); }
        if (path.includes("/issues?")) return Response.json([{number: 7}]);
        if (path.includes("/jobs?")) return Response.json({total_count: 1, jobs: [{id: 1, name: "ci-ok", conclusion: "success"}]});
        const event = new URL(path).searchParams.get("event");
        return Response.json({total_count: 1, workflow_runs: [{event, id: 2, head_sha: "same", status: "in_progress", head_branch: "main", run_attempt: 1,
          path: ".github/workflows/ci.yml", created_at: "2026-01-02T00:00:00Z"}]});
      };`;
    return execFileSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "scripts/full-run.ts"],
      {
        encoding: "utf8",
        env: { GITHUB_API_URL: "https://example.test", GITHUB_RUN_ID: String(id), NEEDS: "{}" },
      },
    );
  };
  expect(check(1)).toBe("");
  expect(check(2)).toBe("POST\nPATCH\n");
});

const full = {
  id: 1,
  event: "workflow_dispatch",
  head_branch: "main",
  run_attempt: 1,
  head_sha: "same",
  status: "completed",
  path: ".github/workflows/ci.yml",
  conclusion: "success",
  created_at: "2026-01-01T00:00:00Z",
};
function schedule(history: (typeof full)[] | null, night = false, prepared = true) {
  const preload = `
    globalThis.fetch = async (path, {method, body}) => {
      const {pathname, searchParams} = new URL(path);
      if (method !== "GET") {
        console.log(method, pathname, body);
        return new Response(null, {status: 204});
      }
      const history = ${JSON.stringify(history)};
      if (!history) return new Response(null, {status: 503});
      if (pathname.endsWith("/jobs")) {
        const jobs = ["prepare", "ci-ok", "full-run"].map((name, id) =>
          ({id, name, conclusion: !${prepared} && !id ? "failure" : "success"}));
        return Response.json({total_count: jobs.length, jobs});
      }
      if (!pathname.endsWith("/ci.yml/runs") || searchParams.get("branch") !== "main" ||
          searchParams.get("event") !== "workflow_dispatch") throw Error(path);
      const status = searchParams.get("status");
      const runs = history.filter(r => !status || status === r.status);
      return Response.json({total_count: runs.length, workflow_runs: runs});
    };`;
  const result = spawnSync(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "scripts/schedule-full-run.ts"],
    {
      encoding: "utf8",
      env: {
        GITHUB_API_URL: "https://example.test",
        GITHUB_REPOSITORY: "test",
        GITHUB_SHA: "same",
        NIGHT: String(night),
      },
    },
  );
  return [result.status, result.stdout.trim()];
}

const start = 'POST /repos/test/actions/workflows/ci.yml/dispatches {"ref":"main"}';

// Why: a finished failure has tested this commit too, but a cancelled run has not.
test("dispatch on movement or at night, never behind another full run", () => {
  const moved = { ...full, head_sha: "before" };
  expect(schedule([])).toStrictEqual([0, start]);
  expect(schedule([moved])).toStrictEqual([0, start]);
  expect(schedule([full])).toStrictEqual([0, ""]);
  expect(schedule([{ ...full, conclusion: "failure" }])).toStrictEqual([0, ""]);
  expect(schedule([full], false, false)).toStrictEqual([0, start]);
  expect(schedule([{ ...full, id: 2, conclusion: "cancelled" }, moved])).toStrictEqual([0, start]);
  expect(schedule([{ ...moved, id: 2, conclusion: "cancelled" }, full])).toStrictEqual([0, ""]);
  expect(schedule([full], true)).toStrictEqual([0, start]);
  expect(schedule([{ ...moved, status: "queued" }])).toStrictEqual([0, ""]);
  for (const status of ["in_progress", "queued", "waiting", "pending", "requested"])
    expect(schedule([moved, { ...full, id: 2, status }], true), status).toStrictEqual([0, ""]);
});

// Why: an outage must show up even when the nightly dispatch succeeds.
test("only the night tries to dispatch on a failed lookup and both checks fail", () => {
  expect(schedule([{ ...full, head_sha: "" }])).toStrictEqual([1, ""]);
  expect(schedule(null)).toStrictEqual([1, ""]);
  expect(schedule(null, true)).toStrictEqual([1, start]);
});
