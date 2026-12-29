// A push can reuse a green gate only for exactly the files it checked.
import { complete, type Get, github, type Job, jobs, lastFullRun, type Run, runs, workflowRuns } from "./ci-runs.ts";

type Commit = { parents: { sha: string }[] };

function green(run: Run, checked: Job[], prepare: string) {
  if (
    !run.repository.id ||
    run.repository.id !== run.head_repository.id ||
    run.status !== "completed" ||
    run.conclusion !== "success"
  )
    return false;
  return [prepare, "ci-ok"].every((name) => checked.some((job) => job.name === name && job.conclusion === "success"));
}

/** Only a run of the merge queue. A pull request in front of a queue may have had no long job, whatever its ci-ok says. */
async function proof(get: Get, sha: string, history: Run[], previous?: string) {
  const { parents } = await get<Commit>(`commits/${sha}`);
  if (parents.length !== 2 || (previous !== undefined && parents[0]?.sha !== previous)) return;
  const queue = history.filter((run) => run.event === "merge_group");
  for (const run of queue)
    if (
      !run.head_branch.startsWith("gh-readonly-queue/main/") ||
      !green(run, await jobs(get, run.id), "prepare (queue for main)")
    )
      return;
  return queue[0]?.id;
}

export async function decision(get: Get, sha: string, previous: string, now: number) {
  try {
    const full = await lastFullRun(get, "telling");
    if (full?.status !== "completed" || full.conclusion !== "success") return;
    const age = now - Date.parse(full.created_at);
    if (age < 0 || age > 48 * 60 * 60 * 1000 || !(await complete(get, full))) return;
    return await proof(get, sha, await runs(get, sha), previous);
  } catch {
    // Missing evidence costs a full run.
    return undefined;
  }
}

// Include the green full run in the answer so a missing history cannot look clean.
async function greenMain(get: Get, pushes: Run[]) {
  const full = await lastFullRun(get, "green");
  if (full?.conclusion !== "success" || !(await complete(get, full))) return false;
  // A pull request can come from a branch called main, too.
  const recent = (await workflowRuns(get, `branch=main&created=%3E%3D${full.created_at}`)).filter((run) =>
    ["push", "workflow_dispatch"].includes(run.event),
  );
  return (
    recent.some((run) => run.id === full.id && run.event === full.event && run.conclusion === "success") &&
    pushes.every(
      (push) => Date.parse(push.created_at) < Date.parse(full.created_at) || recent.some((run) => run.id === push.id),
    ) &&
    recent.every(
      (run) =>
        run.head_branch === "main" &&
        ((run.status === "completed" && run.conclusion === "success") ||
          (run.run_attempt === 1 &&
            (run.status !== "completed" || (run.conclusion === "cancelled" && run.event === "workflow_dispatch")))),
    )
  );
}

export async function releaseAllowed(get: Get, sha: string) {
  try {
    const history = await runs(get, sha);
    const pushes = history.filter((run) => run.event === "push" && run.head_branch === "main");
    if (!pushes.length) return false;
    let short = false;
    for (const push of pushes) {
      if (push.status !== "completed" || push.conclusion !== "success") return false;
      const checked = await jobs(get, push.id);
      if (!checked.some((job) => job.name === "ci-ok" && job.conclusion === "success")) return false;
      // Every full push runs images. Only a proven push may skip it.
      const images = checked.find((job) => job.name === "images");
      if (images?.conclusion === "skipped") short = true;
      else if (images?.conclusion !== "success") return false;
    }
    if (!short) return true;
    return !!(await proof(get, sha, history)) && (await greenMain(get, pushes));
  } catch {
    return false;
  }
}

export async function verify(get: Get, sha: string, before: string, expected: string) {
  const run = await proof(get, sha, await runs(get, sha), before);
  if (!run || String(run) !== expected) throw new Error("Could not confirm the same green run");
}
if (process.argv[1] === import.meta.filename) {
  const { GITHUB_SHA: sha = "", BEFORE = "", PROOF = "" } = process.env;
  const mode = process.argv[2];
  if (mode === "release") {
    if (!(await releaseAllowed(github, sha))) throw new Error("Missing green CI for these files");
  } else if (mode === "verify") {
    await verify(github, sha, BEFORE, PROOF);
  } else {
    const run = await decision(github, sha, BEFORE, Date.now());
    if (run) console.log(run);
  }
}
