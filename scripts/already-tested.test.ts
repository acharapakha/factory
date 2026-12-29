import { describe, expect, it } from "bun:test";
import { decision, releaseAllowed, verify } from "./already-tested.ts";

const sha = "a".repeat(64);
const before = "b".repeat(64);
const head = "c".repeat(64);
const workflow = "actions/workflows/ci.yml/runs";
const now = Date.parse("2026-01-03T00:00:00Z");
const repo = { id: 1 };
const run = {
  id: 5,
  created_at: "2026-01-03T00:00:00Z",
  head_sha: sha,
  head_branch: "gh-readonly-queue/main/pr-12",
  path: ".github/workflows/ci.yml",
  event: "merge_group",
  repository: repo,
  head_repository: repo,
  status: "completed",
  conclusion: "success",
  run_attempt: 1,
};
const full = { ...run, id: 6, head_branch: "main", event: "workflow_dispatch", created_at: "2026-01-01T00:00:00Z" };
const push = { ...run, id: 7, head_sha: sha, head_branch: "main", event: "push" };
let id = 0;
const job = (name: string, conclusion = "success") => ({ id: ++id, name, conclusion });
const jobs = (...names: ReturnType<typeof job>[]) => ({ total_count: names.length, jobs: names });
const runs = (...list: (typeof run)[]) => ({ total_count: list.length, workflow_runs: list });
const tested = [job("prepare (queue for main)"), job("ci-ok")];
const dispatches = `${workflow}?branch=main&event=workflow_dispatch`;
const finished = `${dispatches}&per_page=100`;
const green = `${dispatches}&status=success&per_page=100`;
const since = `${workflow}?branch=main&created=%3E%3D${full.created_at}&per_page=100`;
const checks = `${workflow}?head_sha=${sha}&per_page=100`;
const answers: Record<string, unknown> = {
  [`commits/${sha}`]: { parents: [{ sha: before }, { sha: head }] },
  [checks]: runs(push, run),
  [finished]: runs(full),
  [green]: runs(full),
  [since]: runs(push, full),
  "actions/runs/5/jobs?per_page=100": jobs(...tested),
  "actions/runs/6/jobs?per_page=100": jobs(job("prepare"), job("ci-ok"), job("full-run")),
  "actions/runs/7/jobs?per_page=100": jobs(job("ci-ok"), job("images", "skipped")),
};
const get =
  (changes: Record<string, unknown>) =>
  async <T>(path: string) => {
    const value = { ...answers, ...changes }[path];
    if (!value) throw new Error(path);
    return value as T;
  };
const queued = (changes: Partial<typeof run>) => ({ [checks]: runs(push, { ...run, ...changes }) });
/** All that once let the run of a pull request stand for main's. Its ci-ok can be green without the long jobs. */
const pullRequest = {
  [checks]: runs(push),
  [`commits/${sha}`]: { parents: [{ sha: before }, { sha: head }], commit: { tree: { sha: head } } },
  [`commits/${head}`]: { commit: { tree: { sha: head } } },
  [`compare/${before}...${head}`]: { behind_by: 0 },
  [`commits/${sha}/pulls`]: [
    {
      number: 12,
      merge_commit_sha: sha,
      merged_at: run.created_at,
      draft: false,
      base: { ref: "main", repo },
      head: { sha: head, ref: "topic", repo },
    },
  ],
  [`${workflow}?head_sha=${head}&per_page=100`]: runs({
    ...run,
    head_sha: head,
    event: "pull_request",
    head_branch: "topic",
  }),
  "actions/runs/5/jobs?per_page=100": jobs(job("prepare (main #12)"), job("ci-ok")),
};
const latest = (changes: Partial<typeof full>) => ({
  [finished]: runs({ ...full, ...changes }),
});

describe("already tested", () => {
  // Why: every missing fact must cost time, never coverage.
  it("only a green run of the same files can shorten main", async () => {
    const decide = (changes: Record<string, unknown>) => decision(get(changes), sha, before, now);
    expect(await decide({})).toBe(5);
    expect(await decision(get({}), sha, head, now)).toBe(undefined);
    for (const [reason, changes] of Object.entries({
      direct: { [`commits/${sha}`]: { parents: [{ sha: before }] } },
      pullRequest,
      fork: queued({ head_repository: { id: 2 } }),
      branch: queued({ head_branch: "other" }),
      red: queued({ conclusion: "failure" }),
      waiting: queued({ status: "queued" }),
      missing: { [checks]: runs(push) },
      second: { [checks]: runs(push, run, { ...run, id: 10, conclusion: "failure" }) },
      truncated: { [checks]: { ...runs(push, run), total_count: 101 } },
      error: { "actions/runs/5/jobs?per_page=100": undefined },
      partial: { "actions/runs/5/jobs?per_page=100": { ...jobs(...tested), total_count: 3 } },
      gate: { "actions/runs/5/jobs?per_page=100": jobs(job("prepare (queue for main)"), job("ci-ok", "cancelled")) },
      target: { "actions/runs/5/jobs?per_page=100": jobs(job("prepare"), job("ci-ok")) },
      none: { [finished]: runs() },
      stale: latest({ created_at: "2025-12-31T23:59:59Z" }),
      cancelled: latest({ conclusion: "cancelled" }),
      pending: latest({ status: "in_progress" }),
      wrongEvent: latest({ event: "push" }),
      wrongBranch: latest({ head_branch: "other" }),
      failedGate: {
        "actions/runs/6/jobs?per_page=100": jobs(job("prepare"), job("ci-ok", "failure"), job("full-run")),
      },
      unprepared: {
        ...latest({ conclusion: "failure" }),
        "actions/runs/6/jobs?per_page=100": jobs(job("prepare", "failure"), job("ci-ok", "failure"), job("full-run")),
      },
      incomplete: { "actions/runs/6/jobs?per_page=100": jobs(job("ci-ok")) },
    }))
      expect(await decide(changes), reason).toBe(undefined);
  });

  // Why: the release must still have both halves of a short push when it starts.
  it("the client needs main's green push and its proof", async () => {
    expect(await releaseAllowed(get({}), sha)).toBeTruthy();
    expect(!(await releaseAllowed(get(pullRequest), sha))).toBeTruthy();
    expect(!(await releaseAllowed(get(queued({ conclusion: "failure" })), sha))).toBeTruthy();
    expect(!(await releaseAllowed(get({ [checks]: runs() }), sha))).toBeTruthy();
    expect(
      await releaseAllowed(
        get({
          ...queued({ conclusion: "failure" }),
          "actions/runs/7/jobs?per_page=100": jobs(job("ci-ok"), job("images")),
        }),
        sha,
      ),
    ).toBeTruthy();
  });

  // Why: cancelling a run must neither hide a failure nor erase a recent success.
  it("only a complete green full run makes main short again", async () => {
    const red = { ...full, id: 8, conclusion: "failure" };
    const cancelled = { ...full, id: 9, conclusion: "cancelled" };
    const decide = (...history: (typeof full)[]) =>
      decision(
        get({
          [finished]: runs(...history),
          "actions/runs/8/jobs?per_page=100": jobs(
            job("prepare"),
            job("images", "cancelled"),
            job("ci-ok", "failure"),
            job("full-run"),
          ),
        }),
        sha,
        before,
        now,
      );
    expect(await decide(red, full)).toBe(undefined);
    expect(await decide(cancelled, red, full)).toBe(undefined);
    expect(await decide(cancelled, full)).toBe(5);
    expect(await decide({ ...full, id: 10 }, red)).toBe(undefined);
    expect(await decide(full, red)).toBe(5);
    // GitHub forgets how a run ended while it is repeated. A first attempt that still runs hides nothing.
    const running = { ...full, id: 11, status: "in_progress" };
    expect(await decide({ ...running, run_attempt: 2 }, full)).toBe(undefined);
    expect(await decide(running, full)).toBe(5);
    expect(await decide(running, red, full)).toBe(undefined);
    expect(await decide({ ...cancelled, run_attempt: 2 }, full)).toBe(undefined);
    expect(await decide({ ...full, id: 6, run_attempt: 2 })).toBe(5);
    // A run that leaves the list between two pages moves the red one out of sight.
    const page = Array.from({ length: 100 }, (_, i) => ({ ...cancelled, id: 100 + i }));
    const paged = (second: number) =>
      decision(
        get({
          [finished]: { total_count: 101, workflow_runs: page },
          [`${finished}&page=2`]: { total_count: second, workflow_runs: [full] },
        }),
        sha,
        before,
        now,
      );
    expect(await paged(101)).toBe(5);
    expect(await paged(100)).toBe(undefined);
  });

  // Why: a full run can expire or a new one start while the push runs.
  it("verify needs only the same proof, even without full run history", async () => {
    const lookup = get(answers);
    const proofOnly: typeof lookup = async (path) => {
      if (path.includes("branch=main")) throw Error("full run checked twice");
      return lookup(path);
    };
    await expect(verify(proofOnly, sha, before, "5")).resolves.toBeUndefined();
    await expect(verify(proofOnly, sha, before, "6")).rejects.toThrow("Could not confirm the same green run");
  });

  // Why: a short push can miss a regression already found on main.
  it("a short push needs a complete green full run and no later red run on main", async () => {
    const red = { ...push, id: 9, head_sha: before, conclusion: "failure" };
    const allow = (history: unknown) => releaseAllowed(get({ [since]: history }), sha);
    expect(await allow(runs(push, red, full))).toBe(false);
    expect(await allow(runs(push, { ...red, event: "workflow_dispatch" }, full))).toBe(false);
    expect(await allow(runs(push, { ...red, event: "workflow_dispatch", conclusion: "cancelled" }, full))).toBe(true);
    expect(await allow(runs(push))).toBe(false);
    expect(await allow(runs(full))).toBe(false);
    expect(await allow(runs(push, push, full))).toBe(false);
    expect(await allow(runs(push, { ...red, conclusion: "cancelled" }, full))).toBe(false);
    expect(await allow({ ...runs(push, full), total_count: 101 })).toBe(false);
    const running = { ...red, status: "in_progress" };
    expect(await allow(runs(push, { ...running, run_attempt: 2 }, full))).toBe(false);
    expect(await allow(runs(push, running, full))).toBe(true);
    const repeated = { ...red, event: "workflow_dispatch", conclusion: "cancelled", run_attempt: 2 };
    expect(await allow(runs(push, repeated, full))).toBe(false);
    expect(await allow(runs(push, { ...repeated, conclusion: "success" }, full))).toBe(true);
    // A pull request from a branch called main says nothing about main.
    expect(await allow(runs(push, { ...red, event: "pull_request" }, full))).toBe(true);
    const long = { total_count: 3, workflow_runs: [push, full] };
    expect(
      await releaseAllowed(get({ [since]: long, [`${since}&page=2`]: { total_count: 3, workflow_runs: [red] } }), sha),
    ).toBe(false);
    expect(await allow(undefined)).toBe(false);
    expect(
      await releaseAllowed(get({ "actions/runs/6/jobs?per_page=100": jobs(job("ci-ok"), job("full-run")) }), sha),
    ).toBe(false);
    expect(await releaseAllowed(get({ [green]: runs() }), sha)).toBe(false);
  });
});
