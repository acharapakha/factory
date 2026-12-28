// A push can reuse a green gate only for exactly the files it checked.
import { type Get, github, jobs, lastNight, type Run, runs } from "./ci-runs.ts";

type Commit = { parents: { sha: string }[]; commit: { tree: { sha: string } } };
type Pull = {
  number: number;
  merge_commit_sha: string;
  merged_at: string | null;
  draft: boolean;
  head: { sha: string; ref: string; repo: { id: number } };
  base: { ref: string; repo: { id: number } };
};

async function green(get: Get, run: Run, prepare: string) {
  if (
    !Number.isSafeInteger(run.id) ||
    !run.repository.id ||
    run.repository.id !== run.head_repository.id ||
    run.status !== "completed" ||
    run.conclusion !== "success"
  )
    return false;
  const checked = await jobs(get, run.id);
  return [prepare, "ci-ok"].every((name) => checked.some((job) => job.name === name && job.conclusion === "success"));
}

async function proof(get: Get, sha: string, history: Run[], previous?: string) {
  const merge = await get<Commit>(`commits/${sha}`);
  if (merge.parents.length !== 2) return;
  const [before, head] = merge.parents.map((parent) => parent.sha);
  if (!before || !head || (previous !== undefined && before !== previous)) return;
  const queue = history.filter((run) => run.event === "merge_group");
  if (queue.length) {
    for (const run of queue)
      if (
        !run.head_branch.startsWith("gh-readonly-queue/main/") ||
        !(await green(get, run, "prepare (queue for main)"))
      )
        return;
    return queue[0]?.id;
  }
  const tree = merge.commit.tree.sha;
  if (!tree || (await get<Commit>(`commits/${head}`)).commit.tree.sha !== tree) return;
  if ((await get<{ behind_by: number }>(`compare/${before}...${head}`)).behind_by !== 0) return;
  const pulls = await get<Pull[]>(`commits/${sha}/pulls`);
  const [pull] = pulls;
  if (
    pulls.length !== 1 ||
    !pull ||
    !pull.merged_at ||
    pull.merge_commit_sha !== sha ||
    pull.draft !== false ||
    pull.base.ref !== "main" ||
    pull.head.sha !== head ||
    !pull.head.ref ||
    pull.head.repo.id !== pull.base.repo.id
  )
    return;
  const checks = (await runs(get, head)).filter((run) => run.event === "pull_request");
  // GitHub can lose the association after merge. The job records the target at test time.
  for (const run of checks)
    if (
      run.repository.id !== pull.base.repo.id ||
      run.head_branch !== pull.head.ref ||
      !(await green(get, run, `prepare (main #${pull.number})`))
    )
      return;
  return checks[0]?.id;
}

export async function decision(get: Get, sha: string, previous: string, now: number) {
  try {
    const night = await lastNight(get);
    if (night?.status !== "completed" || !["success", "failure"].includes(night.conclusion ?? "")) return;
    const age = now - Date.parse(night.created_at);
    if (age < 0 || age > 48 * 60 * 60 * 1000) return;
    const checked = await jobs(get, night.id);
    if (
      !checked.some((job) => job.name === "nightly" && job.conclusion === "success") ||
      !checked.some((job) => job.name === "ci-ok" && (job.conclusion === "success" || job.conclusion === "failure")) ||
      checked.some((job) => !job.conclusion || job.conclusion === "cancelled")
    )
      return;
    return await proof(get, sha, await runs(get, sha), previous);
  } catch {
    // Missing evidence costs a full run.
    return undefined;
  }
}

export async function releaseAllowed(get: Get, sha: string) {
  const history = await runs(get, sha);
  const pushes = history.filter((run) => run.event === "push" && run.head_branch === "main");
  if (!pushes.length) return false;
  for (const push of pushes) {
    if (push.status !== "completed" || push.conclusion !== "success") return false;
    const checked = await jobs(get, push.id);
    if (!checked.some((job) => job.name === "ci-ok" && job.conclusion === "success")) return false;
    // Every full push runs images. Only a proven push may skip it.
    const images = checked.find((job) => job.name === "images");
    if (images?.conclusion !== "success" && !(images?.conclusion === "skipped" && (await proof(get, sha, history))))
      return false;
  }
  return true;
}

if (process.argv[1] === import.meta.filename) {
  const { GITHUB_SHA: sha = "", BEFORE = "", PROOF = "" } = process.env;
  const mode = process.argv[2];
  if (mode === "release") {
    if (!(await releaseAllowed(github, sha))) throw new Error("Missing green CI for these files");
  } else {
    const run = await decision(github, sha, BEFORE, Date.now());
    if (mode === "verify") {
      if (!run || String(run) !== PROOF) throw new Error("Could not confirm the same green run");
    } else if (run) console.log(run);
  }
}
