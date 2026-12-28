import assert from "node:assert/strict";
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
};
const night = { ...run, id: 6, head_branch: "main", event: "schedule", created_at: "2026-01-01T00:00:00Z" };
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
const answers: Record<string, unknown> = {
  [`commits/${sha}`]: { parents: [{ sha: before }, { sha: head }], commit: { tree: { sha: tree } } },
  [`commits/${head}`]: { commit: { tree: { sha: tree } } },
  [`commits/${sha}/pulls`]: [pull],
  [`compare/${before}...${head}`]: { behind_by: 0 },
  [`${workflow}?head_sha=${head}&per_page=100`]: runs(run),
  [`${workflow}?head_sha=${sha}&per_page=100`]: runs(push),
  [`${workflow}?branch=main&event=schedule&per_page=1`]: runs(night),
  [`${workflow}?branch=main&event=workflow_dispatch&per_page=1`]: runs(),
  "actions/runs/5/jobs?per_page=100": jobs(...tested),
  "actions/runs/6/jobs?per_page=100": jobs(job("ci-ok"), job("nightly")),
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
const latest = (changes: Partial<typeof night>) => ({
  [`${workflow}?branch=main&event=schedule&per_page=1`]: runs({ ...night, ...changes }),
});

// Why: every missing fact must cost time, never coverage.
test("only a green run of the same files can shorten main", async () => {
  const decide = (changes: Record<string, unknown>) => decision(get(changes), sha, before, now);
  assert.equal(await decide({}), 5);
  assert.equal(await decide(latest({ conclusion: "failure" })), 5);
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
    target: { "actions/runs/5/jobs?per_page=100": jobs(job("prepare"), job("ci-ok")) },
    otherQueue: { ...missing, ...queued, "actions/runs/8/jobs?per_page=100": jobs(job("prepare"), job("ci-ok")) },
    none: { [`${workflow}?branch=main&event=schedule&per_page=1`]: runs() },
    stale: latest({ created_at: "2025-12-31T23:59:59Z" }),
    cancelled: latest({ conclusion: "cancelled" }),
    pending: latest({ status: "in_progress" }),
    newerManual: {
      [`${workflow}?branch=main&event=workflow_dispatch&per_page=1`]: runs({
        ...night,
        event: "workflow_dispatch",
        created_at: "2026-01-02T00:00:00Z",
        status: "queued",
      }),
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
