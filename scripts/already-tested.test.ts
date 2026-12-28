import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { decision, releaseAllowed } from "./already-tested.ts";

const sha = "a".repeat(64);
const before = "b".repeat(64);
const head = "c".repeat(64);
const tree = "d".repeat(64);
const workflow = "actions/workflows/ci.yml/runs";
const now = Date.parse("2026-01-03T00:00:00Z");
const repo = { id: 1 };
const run = {
  id: 5,
  created_at: "2026-01-03T00:00:00Z",
  head_sha: head,
  head_branch: "topic",
  path: ".github/workflows/ci.yml",
  event: "pull_request",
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
const pull = {
  number: 12,
  merge_commit_sha: sha,
  merged_at: "2026-01-03T00:00:00Z",
  draft: false,
  base: { ref: "main", repo },
  head: { sha: head, ref: "topic", repo },
};
const tested = [job("prepare (main #12)"), job("ci-ok")];
const dispatches = `${workflow}?branch=main&event=workflow_dispatch`;
const finished = `${dispatches}&per_page=100`;
const green = `${dispatches}&status=success&per_page=100`;
const since = `${workflow}?branch=main&created=%3E%3D${full.created_at}&per_page=100`;
const answers: Record<string, unknown> = {
  [`commits/${sha}`]: { parents: [{ sha: before }, { sha: head }], commit: { tree: { sha: tree } } },
  [`commits/${head}`]: { commit: { tree: { sha: tree } } },
  [`commits/${sha}/pulls`]: [pull],
  [`compare/${before}...${head}`]: { behind_by: 0 },
  [`${workflow}?head_sha=${head}&per_page=100`]: runs(run),
  [`${workflow}?head_sha=${sha}&per_page=100`]: runs(push),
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
const pr = (changes: Partial<typeof run>) => ({
  [`${workflow}?head_sha=${head}&per_page=100`]: runs({ ...run, ...changes }),
});
const latest = (changes: Partial<typeof full>) => ({
  [finished]: runs({ ...full, ...changes }),
});

// Why: every missing fact must cost time, never coverage.
test("only a green run of the same files can shorten main", async () => {
  const decide = (changes: Record<string, unknown>) => decision(get(changes), sha, before, now);
  assert.equal(await decide({}), 5);
  assert.equal(await decision(get({}), sha, head, now), undefined);
  const queue = { ...push, id: 8, event: "merge_group", head_branch: "gh-readonly-queue/main/pr-12" };
  const queued = {
    [`${workflow}?head_sha=${sha}&per_page=100`]: runs(push, queue),
    "actions/runs/8/jobs?per_page=100": jobs(job("prepare (queue for main)"), job("ci-ok")),
  };
  assert.equal(await decide({ ...queued, [`commits/${head}`]: undefined }), 8);
  const missing = { [`${workflow}?head_sha=${head}&per_page=100`]: runs() };
  for (const [reason, changes] of Object.entries({
    direct: { [`commits/${sha}`]: { parents: [{ sha: before }] } },
    files: { [`commits/${head}`]: { commit: { tree: { sha: head } } } },
    behind: { [`compare/${before}...${head}`]: { behind_by: 1 } },
    older: { [`commits/${sha}/pulls`]: [{ ...pull, head: { ...pull.head, sha: before } }] },
    draft: { [`commits/${sha}/pulls`]: [{ ...pull, draft: true }] },
    base: { [`commits/${sha}/pulls`]: [{ ...pull, base: { ref: "other", repo } }] },
    fork: pr({ head_repository: { id: 2 } }),
    branch: pr({ head_branch: "other" }),
    wrong: pr({ head_sha: sha }),
    event: pr({ event: "push" }),
    path: pr({ path: "other" }),
    red: pr({ conclusion: "failure" }),
    waiting: pr({ status: "queued" }),
    missing,
    second: { [`${workflow}?head_sha=${head}&per_page=100`]: runs(run, { ...run, id: 10, conclusion: "failure" }) },
    truncated: { [`${workflow}?head_sha=${head}&per_page=100`]: { ...runs(run), total_count: 101 } },
    error: { "actions/runs/5/jobs?per_page=100": undefined },
    partial: { "actions/runs/5/jobs?per_page=100": { ...jobs(...tested), total_count: 3 } },
    gate: { "actions/runs/5/jobs?per_page=100": jobs(job("prepare (main #12)"), job("ci-ok", "cancelled")) },
    ambiguous: { "actions/runs/5/jobs?per_page=100": jobs(...tested, job("ci-ok (draft)")) },
    target: { "actions/runs/5/jobs?per_page=100": jobs(job("prepare"), job("ci-ok")) },
    otherQueue: { ...missing, ...queued, "actions/runs/8/jobs?per_page=100": jobs(job("prepare"), job("ci-ok")) },
    none: { [finished]: runs() },
    stale: latest({ created_at: "2025-12-31T23:59:59Z" }),
    cancelled: latest({ conclusion: "cancelled" }),
    pending: latest({ status: "in_progress" }),
    wrongEvent: latest({ event: "push" }),
    wrongBranch: latest({ head_branch: "other" }),
    failedGate: { "actions/runs/6/jobs?per_page=100": jobs(job("prepare"), job("ci-ok", "failure"), job("full-run")) },
    unprepared: {
      ...latest({ conclusion: "failure" }),
      "actions/runs/6/jobs?per_page=100": jobs(job("prepare", "failure"), job("ci-ok", "failure"), job("full-run")),
    },
    incomplete: { "actions/runs/6/jobs?per_page=100": jobs(job("ci-ok")) },
  }))
    assert.equal(await decide(changes), undefined, reason);
});

// Why: the release must still have both halves of a short push when it starts.
test("the client needs main's green push and its proof", async () => {
  assert.ok(await releaseAllowed(get({}), sha));
  assert.ok(!(await releaseAllowed(get(pr({ conclusion: "failure" })), sha)));
  assert.ok(!(await releaseAllowed(get({ [`${workflow}?head_sha=${sha}&per_page=100`]: runs() }), sha)));
  assert.ok(
    await releaseAllowed(
      get({ ...pr({ conclusion: "failure" }), "actions/runs/7/jobs?per_page=100": jobs(job("ci-ok"), job("images")) }),
      sha,
    ),
  );
});

// Why: cancelling a run must neither hide a failure nor erase a recent success.
test("only a complete green full run makes main short again", async () => {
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
  assert.equal(await decide(red, full), undefined);
  assert.equal(await decide(cancelled, red, full), undefined);
  assert.equal(await decide(cancelled, full), 5);
  assert.equal(await decide({ ...full, id: 10 }, red), undefined);
  assert.equal(await decide(full, red), 5);
  // GitHub forgets how a run ended while it is repeated. A first attempt that still runs hides nothing.
  const running = { ...full, id: 11, status: "in_progress" };
  assert.equal(await decide({ ...running, run_attempt: 2 }, full), undefined);
  assert.equal(await decide(running, full), 5);
  assert.equal(await decide(running, red, full), undefined);
  assert.equal(await decide({ ...cancelled, run_attempt: 2 }, full), undefined);
  assert.equal(await decide({ ...full, id: 6, run_attempt: 2 }), 5);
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
  assert.equal(await paged(101), 5);
  assert.equal(await paged(100), undefined);
});

// Why: the same commit often runs as a draft before it is ready.
test("ignore drafts but require at least one ready run and every ready run green", async () => {
  const draft = { ...run, id: 8 };
  const decide = (...checks: (typeof run)[]) =>
    decision(
      get({
        [`${workflow}?head_sha=${head}&per_page=100`]: runs(draft, ...checks),
        "actions/runs/8/jobs?per_page=100": jobs(job("prepare"), job("ci-ok (draft)", draft.conclusion)),
        "actions/runs/9/jobs?per_page=100": jobs(...tested),
      }),
      sha,
      before,
      now,
    );
  for (const conclusion of ["success", "failure", "cancelled"]) {
    draft.conclusion = conclusion;
    assert.equal(await decide(run), 5);
    assert.equal(await decide(), undefined);
  }
  const other = { ...run, id: 9 };
  assert.equal(await decide(run, other), 5);
  for (const conclusion of ["failure", "cancelled"])
    assert.equal(await decide(run, { ...other, conclusion }), undefined);
  assert.equal(await decide(run, { ...other, status: "in_progress" }), undefined);
});

// Why: a full run can expire or a new one start while the push runs.
test("verify needs only the same proof, even without full run history", () => {
  const preload = `globalThis.fetch = async path => {
    if (path.includes("branch=main")) throw Error("full run checked twice");
    return Response.json((${JSON.stringify(answers)})[path.split("/repos/test/")[1]]);
  }`;
  const verify = (proof: string) =>
    spawnSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "scripts/already-tested.ts", "verify"],
      { env: { GITHUB_REPOSITORY: "test", GITHUB_SHA: sha, BEFORE: before, PROOF: proof } },
    );
  assert.equal(verify("5").status, 0);
  assert.equal(verify("6").status, 1);
});

// Why: a short push can miss a regression already found on main.
test("a short push needs a complete green full run and no later red run on main", async () => {
  const red = { ...push, id: 9, head_sha: before, conclusion: "failure" };
  const allow = (history: unknown) => releaseAllowed(get({ [since]: history }), sha);
  assert.equal(await allow(runs(push, red, full)), false);
  assert.equal(await allow(runs(push, { ...red, event: "workflow_dispatch" }, full)), false);
  assert.equal(await allow(runs(push, { ...red, event: "workflow_dispatch", conclusion: "cancelled" }, full)), true);
  assert.equal(await allow(runs(push)), false);
  assert.equal(await allow(runs(full)), false);
  assert.equal(await allow(runs(push, push, full)), false);
  assert.equal(await allow(runs(push, { ...red, conclusion: "cancelled" }, full)), false);
  assert.equal(await allow({ ...runs(push, full), total_count: 101 }), false);
  const running = { ...red, status: "in_progress" };
  assert.equal(await allow(runs(push, { ...running, run_attempt: 2 }, full)), false);
  assert.equal(await allow(runs(push, running, full)), true);
  const repeated = { ...red, event: "workflow_dispatch", conclusion: "cancelled", run_attempt: 2 };
  assert.equal(await allow(runs(push, repeated, full)), false);
  assert.equal(await allow(runs(push, { ...repeated, conclusion: "success" }, full)), true);
  // A pull request from a branch called main says nothing about main.
  assert.equal(await allow(runs(push, { ...red, event: "pull_request" }, full)), true);
  const long = { total_count: 3, workflow_runs: [push, full] };
  assert.equal(
    await releaseAllowed(get({ [since]: long, [`${since}&page=2`]: { total_count: 3, workflow_runs: [red] } }), sha),
    false,
  );
  assert.equal(await allow(undefined), false);
  assert.equal(
    await releaseAllowed(get({ "actions/runs/6/jobs?per_page=100": jobs(job("ci-ok"), job("full-run")) }), sha),
    false,
  );
  assert.equal(await releaseAllowed(get({ [green]: runs() }), sha), false);
});
