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
  const { total_count, workflow_runs } = await get<{ total_count: number; workflow_runs: Run[] }>(
    `${workflow}?${query}&per_page=100`,
  );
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

export async function lastFullRun(get: Get, status?: "completed" | "success", requireComplete = false) {
  const path = `${workflow}?${dispatches}${status ? `&status=${status}` : ""}&per_page=100`;
  for (let page = 1; ; page++) {
    const { total_count, workflow_runs } = await get<{ total_count: number; workflow_runs: Run[] }>(
      page === 1 ? path : `${path}&page=${page}`,
    );
    if (workflow_runs.length !== Math.min(100, total_count - (page - 1) * 100))
      throw new Error("Missing full run history");
    for (const run of workflow_runs) {
      if (
        run.event !== "workflow_dispatch" ||
        run.head_branch !== "main" ||
        !run.head_sha ||
        run.path !== ".github/workflows/ci.yml" ||
        !Number.isSafeInteger(run.id) ||
        !Number.isFinite(Date.parse(run.created_at)) ||
        (status && (run.status !== "completed" || !run.conclusion)) ||
        (status === "success" && run.conclusion !== "success")
      )
        throw new Error("Unexpected full run");
      if (run.conclusion !== "cancelled" && (!requireComplete || (await complete(get, run)))) return run;
    }
    if (page * 100 >= total_count) return;
  }
}
