import { dispatches, type Get, github, lastFullRun, request, workflowRuns } from "./ci-runs.ts";

async function due(get: Get, sha: string, night: boolean) {
  // A rerun of an older commit can be active behind a newer finished run.
  for (const status of ["requested", "waiting", "pending", "queued", "in_progress"]) {
    if ((await workflowRuns(get, `${dispatches}&status=${status}`)).length) return false;
  }
  return night || (await lastFullRun(get, "completed", true))?.head_sha !== sha;
}

const { NIGHT, GITHUB_SHA = "" } = process.env;
const night = NIGHT === "true";
const start = await due(github, GITHUB_SHA, night).catch((error) => {
  console.error(error);
  process.exitCode = 1;
  return night;
});
if (start) await request("actions/workflows/ci.yml/dispatches", "POST", { ref: "main" });
