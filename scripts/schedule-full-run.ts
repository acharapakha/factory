import { dispatches, type Get, github, lastFullRun, request, workflowRuns } from "./ci-runs.ts";

export async function due(get: Get, sha: string, night: boolean) {
  // A rerun of an older commit can be active behind a newer finished run.
  for (const status of ["requested", "waiting", "pending", "queued", "in_progress"]) {
    if ((await workflowRuns(get, `${dispatches}&status=${status}`)).length) return false;
  }
  return night || (await lastFullRun(get, "telling", true))?.head_sha !== sha;
}

export async function scheduleFullRun(env: NodeJS.ProcessEnv, api = { github, request }, error = console.error) {
  const { NIGHT, GITHUB_SHA = "" } = env;
  const night = NIGHT === "true";
  let status = 0;
  const start = await due(api.github, GITHUB_SHA, night).catch((cause) => {
    error(cause);
    status = 1;
    return night;
  });
  if (start) await api.request("actions/workflows/ci.yml/dispatches", "POST", { ref: "main" });
  return status;
}
if (import.meta.main) process.exitCode = await scheduleFullRun(process.env);
