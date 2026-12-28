// The same CI history is used by the push, the release and the nightly report.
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
  else if (!response.ok) throw new Error("Cannot check the nightly label");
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

export async function lastNight(get: Get, green = false) {
  const found: Run[] = [];
  for (const event of ["schedule", "workflow_dispatch"]) {
    const path = `${workflow}?branch=main&event=${event}${green ? "&status=success" : ""}&per_page=1`;
    const { total_count, workflow_runs } = await get<{ total_count: number; workflow_runs: Run[] }>(path);
    const [run] = workflow_runs;
    if (workflow_runs.length !== Math.min(1, total_count)) throw new Error("Missing nightly history");
    if (run) {
      if (
        run.event !== event ||
        run.head_branch !== "main" ||
        run.path !== ".github/workflows/ci.yml" ||
        !Number.isFinite(Date.parse(run.created_at))
      )
        throw new Error("Unexpected nightly run");
      found.push(run);
    }
  }
  return found.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)[0];
}
