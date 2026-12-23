// The workflow jobs on the card, from the facts the broker stored with each step.
type Node = Readonly<Record<string, unknown>>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string";

const UNREAD = "they could not be read";
const UNKNOWN: Readonly<Record<string, string>> = {
  pushed_workflows_unverified: "the workflow files of the change can't be read",
  base_workflows_unverified: "the workflow files of the target branch can't be read",
  truncated_tree: "the repository has too many files to list",
  dynamic_runs_on: "a job names its runner only when it runs",
  reusable_workflow_unresolved: "a job uses a workflow from another file",
  workflow_parse_error: "a workflow file, its events or one of its jobs can't be understood",
  too_many_jobs: "the workflow files name more jobs than can be listed",
  missing_permission: "the login may not read them",
};

/** Each job with all its events, or why the jobs are unknown. */
function jobsOf(step: unknown, quoted: (text: string) => string): string[] | string {
  const fact = isNode(step) && isNode(step.live) ? step.live.triggers_executor : undefined;
  if (!isNode(fact)) return UNREAD;
  if (fact.status !== "known") return UNKNOWN[String(fact.reason)] ?? UNREAD;
  if (!Array.isArray(fact.triggeredJobs)) return UNREAD;
  const jobs: readonly unknown[] = fact.triggeredJobs;
  const found = new Map<string, { readonly name: string; readonly own: boolean; readonly events: Set<string> }>();
  for (const job of jobs) {
    if (!isNode(job)) return UNREAD;
    const { source, workflowPath, jobId, event, runsOn, runnerGroup: group } = job;
    if (!isText(workflowPath) || !isText(jobId) || !isText(event) || !Array.isArray(runsOn) || !runsOn.every(isText))
      return UNREAD;
    if (group !== undefined && !isText(group)) return UNREAD;
    const runner = [...(group === undefined ? [] : [`group ${quoted(group)}`]), ...runsOn.map(quoted)].join(", ");
    const name = `${quoted(workflowPath)} job ${quoted(jobId)}, runner ${runner}`;
    const own = source === "pushed";
    // The change's version of a file comes first. A job that the repository's version starts in the same way is the same.
    if (!own && found.get(`pushed ${name}`)?.events.has(event)) continue;
    const key = `${own ? "pushed" : "base"} ${name}`;
    const entry = found.get(key) ?? { name, own, events: new Set() };
    found.set(key, entry);
    entry.events.add(event);
  }
  return [...found.values()].map(
    ({ name, own, events }) =>
      `${name} (on ${[...events].join(", ")}${own ? "" : "; from the workflow files the repository has now"})`,
  );
}

/** One line for each job that the push, the pull request and the merge can start, or why that is unknown. */
export function jobLines(steps: readonly unknown[], quoted: (text: string) => string): string[] {
  return ["push", "pull request", "merge"].flatMap((step, index) => {
    const jobs = jobsOf(steps[index], quoted);
    if (typeof jobs === "string") return [`  The ${step}: unknown, because ${jobs}.`];
    return jobs.length > 0 ? [`  The ${step}:`, ...jobs.map((job) => `    ${job}`)] : [`  The ${step}: none.`];
  });
}
