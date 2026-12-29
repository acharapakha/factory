import { describe, expect, it } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ciJobs } from "./ci-jobs.ts";
import type { Get } from "./ci-runs.ts";
import { failedTests, fullRun, report as summarize } from "./full-run.ts";
import { postgresTestFiles } from "./postgres-test-files.ts";
import { scheduleFullRun } from "./schedule-full-run.ts";

const root = join(import.meta.dirname, "..");
const postgres = "packages/platform-db/tests/postgres.sh";
const jobs = ciJobs(
  {
    files: () => [
      ".github/workflows/ci.yml",
      ...globSync("{apps,packages}/*/package.json", { cwd: root }),
      postgres,
      "apps/api/tests/projects.postgres.ts",
      "README.md",
    ],
    proofs: () => postgresTestFiles(readFileSync(join(root, postgres), "utf8"), root),
    before: () => undefined,
  },
  (path) => join(root, path),
);
const report = (...args: Parameters<typeof summarize>) =>
  summarize(args[0], args[1], args[2], args[3], args[4], jobs.affected);

const url = "https://example.test/actions/runs/42";
const failed = { name: "isolation (projects)", id: 7, conclusion: "failure", tests: ["restores files"] };
const merges = [
  { number: 22, files: ["apps/api/tests/projects.postgres.ts"], ran: [failed.name] },
  { number: 21, files: ["apps/api/tests/projects.postgres.ts"], ran: [] },
];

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
async function schedule(history: (typeof full)[] | null, night = false, prepared = true) {
  const output: string[] = [];
  const github: Get = async (path) => {
    const { pathname, searchParams } = new URL(path, "https://example.test/");
    if (!history) throw Error("GitHub returned 503");
    if (pathname.endsWith("/jobs")) {
      const jobs = ["prepare", "ci-ok", "full-run"].map((name, id) => ({
        id,
        name,
        conclusion: !prepared && !id ? "failure" : "success",
      }));
      return Response.json({ total_count: jobs.length, jobs }).json();
    }
    if (
      !pathname.endsWith("/ci.yml/runs") ||
      searchParams.get("branch") !== "main" ||
      searchParams.get("event") !== "workflow_dispatch"
    )
      throw Error(path);
    const status = searchParams.get("status");
    const runs = history.filter((run) => !status || status === run.status);
    return Response.json({ total_count: runs.length, workflow_runs: runs }).json();
  };
  const status = await scheduleFullRun(
    { GITHUB_SHA: "same", NIGHT: String(night) },
    {
      github,
      request: async (path, method, data) => {
        output.push(`${method} /repos/test/${path} ${JSON.stringify(data)}`);
        return new Response(null, { status: 204 });
      },
    },
    () => {},
  );
  return [status, output.join("\n")];
}

const start = 'POST /repos/test/actions/workflows/ci.yml/dispatches {"ref":"main"}';

describe("full run", () => {
  // Why: the most recent change may have passed the very test that broke.
  it("one issue follows the failure until a complete green run", () => {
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
  it("test names and job names stay text", () => {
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
  it("a cancelled job is named", () => {
    const result = report(url, [{ ...failed, conclusion: "cancelled" }], [], true);
    expect(result.action).toBe("comment");
    expect(result.body).toMatch(/isolation.*projects.*job\/7/);
  });

  // Why: the gate repeats the failure unless it alone found a missing check.
  it("ci-ok is listed only when it failed alone", () => {
    const gate = { ...failed, name: "ci-ok", id: 8 };
    expect(report(url, [failed, gate], [], true).body).not.toMatch(/job\/8/);
    expect(report(url, [gate], [], true).body).toMatch(/job\/8/);
  });

  // Why: even a matching lockfile change can have passed audit before a new advisory.
  it("a tested merge is only a possibility", () => {
    const audit = { ...failed, name: "audit" };
    const change = { number: 30, files: ["pnpm-lock.yaml"], ran: ["audit"] };
    const { body } = report(url, [audit], [change], true);
    expect(body).toMatch(/#30/);
    expect(body).not.toMatch(/Most likely/);
  });

  // Why: rerunning a green full run must leave a newer failure open.
  it("only the newest full run can post a recovery and close the issue", async () => {
    const check = async (id: number) => {
      const methods: string[] = [];
      const github: Get = async (path) => {
        const event = new URL(path, "https://example.test/").searchParams.get("event");
        const answer = path.startsWith("issues?")
          ? [{ number: 7 }]
          : path.includes("/jobs?")
            ? { total_count: 1, jobs: [{ id: 1, name: "ci-ok", conclusion: "success" }] }
            : {
                total_count: 1,
                workflow_runs: [
                  {
                    event,
                    id: 2,
                    head_sha: "same",
                    status: "in_progress",
                    head_branch: "main",
                    run_attempt: 1,
                    path: ".github/workflows/ci.yml",
                    created_at: "2026-01-02T00:00:00Z",
                  },
                ],
              };
        return Response.json(answer).json();
      };
      await fullRun(
        { GITHUB_RUN_ID: String(id), NEEDS: "{}" },
        {
          github,
          request: async (_, method = "GET") => {
            methods.push(method);
            return Response.json({});
          },
          ensureLabel: async () => {
            throw Error("unexpected label creation");
          },
        },
      );
      return methods;
    };
    expect(await check(1)).toEqual([]);
    expect(await check(2)).toEqual(["POST", "PATCH"]);
  });

  // Why: a finished failure has tested this commit too, but a cancelled run has not.
  it("dispatch on movement or at night, never behind another full run", async () => {
    const moved = { ...full, head_sha: "before" };
    expect(await schedule([])).toStrictEqual([0, start]);
    expect(await schedule([moved])).toStrictEqual([0, start]);
    expect(await schedule([full])).toStrictEqual([0, ""]);
    expect(await schedule([{ ...full, conclusion: "failure" }])).toStrictEqual([0, ""]);
    expect(await schedule([full], false, false)).toStrictEqual([0, start]);
    expect(await schedule([{ ...full, id: 2, conclusion: "cancelled" }, moved])).toStrictEqual([0, start]);
    expect(await schedule([{ ...moved, id: 2, conclusion: "cancelled" }, full])).toStrictEqual([0, ""]);
    expect(await schedule([full], true)).toStrictEqual([0, start]);
    expect(await schedule([{ ...moved, status: "queued" }])).toStrictEqual([0, ""]);
    for (const status of ["in_progress", "queued", "waiting", "pending", "requested"])
      expect(await schedule([moved, { ...full, id: 2, status }], true), status).toStrictEqual([0, ""]);
  });

  // Why: an outage must show up even when the nightly dispatch succeeds.
  it("only the night tries to dispatch on a failed lookup and both checks fail", async () => {
    expect(await schedule([{ ...full, head_sha: "" }])).toStrictEqual([1, ""]);
    expect(await schedule(null)).toStrictEqual([1, ""]);
    expect(await schedule(null, true)).toStrictEqual([1, start]);
  });
});
