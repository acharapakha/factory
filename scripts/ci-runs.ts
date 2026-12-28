// The same CI history is used by the push, the release and the full run report.
export type Get = <T>(path: string) => Promise<T>;
export type Run = {
  id: number;
  event: string;
  path: string;
  head_sha: string;
  head_branch: string;
  head_repository: { id: number };
  repository: { id: number };
  status: string;
  conclusion: string | null;
  /** Above 1 while and after a run is repeated. Until it ends again, GitHub no longer says how it ended before. */
  run_attempt: number;
  created_at: string;
};
export type Job = { id: number; name: string; conclusion: string | null };
const workflow = "actions/workflows/ci.yml/runs";

async function send(path: string, method = "GET", data?: object) {
  const { GITHUB_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY } = process.env;
  return fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, "Content-Type": "application/json" },
    ...(data && { body: JSON.stringify(data) }),
    signal: AbortSignal.timeout(15000),
  });
}
export async function request(path: string, method = "GET", data?: object) {
  const response = await send(path, method, data);
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  return response;
}
export async function ensureLabel(name: string) {
  const response = await send(`labels/${name}`);
  if (response.status === 404) await request("labels", "POST", { name, color: "b60205" });
  else if (!response.ok) throw new Error("Cannot check the full-run label");
}

export const github: Get = async (path) => (await request(path)).json();

export async function jobs(get: Get, id: number): Promise<Job[]> {
  if (!Number.isSafeInteger(id)) throw new Error("Missing run id");
  const path = `actions/runs/${id}/jobs?per_page=100`;
  const { total_count, jobs } = await get<{ total_count: number; jobs: Job[] }>(path);
  for (let page = 2; jobs.length < total_count; page++) {
    const next = await get<{ total_count: number; jobs: Job[] }>(`${path}&page=${page}`);
    if (next.total_count !== total_count || !next.jobs.length) throw new Error("Job list changed");
    jobs.push(...next.jobs);
  }
  if (jobs.length !== total_count || new Set(jobs.map((j) => j.id)).size !== total_count)
    throw new Error("Incomplete jobs");
  return jobs;
}

export async function workflowRuns(get: Get, query: string) {
  type Page = { total_count: number; workflow_runs: Run[] };
  const path = `${workflow}?${query}&per_page=100`;
  const { total_count, workflow_runs } = await get<Page>(path);
  for (let page = 2; workflow_runs.length < total_count; page++) {
    const next = await get<Page>(`${path}&page=${page}`);
    if (next.total_count !== total_count || !next.workflow_runs.length) throw new Error("CI history changed");
    workflow_runs.push(...next.workflow_runs);
  }
  if (
    workflow_runs.length !== total_count ||
    new Set(workflow_runs.map((run) => run.id)).size !== total_count ||
    workflow_runs.some((run) => !Number.isSafeInteger(run.id) || run.path !== ".github/workflows/ci.yml" || !run.event)
  )
    throw new Error("Incomplete CI history");
  return workflow_runs;
}

export async function runs(get: Get, sha: string) {
  const history = await workflowRuns(get, `head_sha=${sha}`);
  if (history.some((run) => run.head_sha !== sha)) throw new Error("Unexpected commit");
  return history;
}

export async function complete(get: Get, run: Run) {
  if (run.status !== "completed" || !["success", "failure"].includes(run.conclusion ?? "")) return false;
  const checked = await jobs(get, run.id);
  return (
    ["prepare", "full-run"].every((name) => checked.some((job) => job.name === name && job.conclusion === "success")) &&
    checked.some((job) => job.name === "ci-ok" && (job.conclusion === "success" || job.conclusion === "failure")) &&
    checked.every(
      (job) => job.conclusion && (run.conclusion === "failure" || ["success", "skipped"].includes(job.conclusion)),
    )
  );
}

export const dispatches = "branch=main&event=workflow_dispatch";

/**
 * The newest full run: of all, of those that say something, or of the green ones. A first attempt that still runs or was
 * cancelled says nothing. A repeated run does, also when its repeat was cancelled, since it may have been red before.
 */
export async function lastFullRun(get: Get, which: "any" | "telling" | "green", requireComplete = false) {
  const path = `${workflow}?${dispatches}${which === "green" ? "&status=success" : ""}&per_page=100`;
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const { total_count, workflow_runs } = await get<{ total_count: number; workflow_runs: Run[] }>(
      page === 1 ? path : `${path}&page=${page}`,
    );
    // A list that changes between two pages can hide a run.
    total ??= total_count;
    if (total_count !== total || workflow_runs.length !== Math.min(100, total_count - (page - 1) * 100))
      throw new Error("Missing full run history");
    for (const run of workflow_runs) {
      if (
        run.event !== "workflow_dispatch" ||
        run.head_branch !== "main" ||
        !run.head_sha ||
        run.path !== ".github/workflows/ci.yml" ||
        !Number.isSafeInteger(run.id) ||
        !Number.isFinite(Date.parse(run.created_at)) ||
        !Number.isSafeInteger(run.run_attempt) ||
        (which === "green" && (run.status !== "completed" || run.conclusion !== "success"))
      )
        throw new Error("Unexpected full run");
      const silent = run.conclusion === "cancelled" || (which === "telling" && run.status !== "completed");
      if (silent && run.run_attempt === 1) continue;
      if (!requireComplete || (await complete(get, run))) return run;
    }
    if (page * 100 >= total_count) return;
  }
}
