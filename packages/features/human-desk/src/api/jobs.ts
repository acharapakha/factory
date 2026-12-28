// The workflow jobs on the card, from the facts the broker stored with each step.
type Node = Readonly<Record<string, unknown>>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string";

const UNREAD = "they could not be read";
const UNKNOWN: Readonly<Record<string, string>> = {
  pushed_workflows_unverified: "the workflow files of the change can't be read",
  base_workflows_unverified: "the workflow files of a branch needed for this step can't be read",
  truncated_tree: "the repository has too many files to list",
  dynamic_runs_on: "a job names its runner only when it runs",
  reusable_workflow_unresolved: "a job uses a workflow from another file",
  workflow_parse_error: "a workflow file, its events or one of its jobs can't be understood",
  too_many_jobs: "the workflow files name more jobs than can be listed",
  missing_permission: "the login may not read them",
};

/** Each job with all its events, or why the jobs are unknown. */
function jobsOf(fact: unknown, quoted: (text: string) => string): string[] | string {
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

const MAX_JOB_TEXT = 12_000;

/** Share the space left on the card between the steps. Only the display is shortened. */
export function jobLines(steps: readonly unknown[], quoted: (text: string) => string, room = MAX_JOB_TEXT): string[] {
  const perStep = Math.floor(Math.min(MAX_JOB_TEXT, room) / steps.length);
  return steps.flatMap((entry) => {
    const action = isNode(entry) ? entry.action : null;
    const step = action === "merge" ? "merge" : action === "git_push" ? "push" : "pull request";
    const fact = isNode(entry) && isNode(entry.live) ? entry.live.triggers_executor : undefined;
    const jobs = jobsOf(fact, quoted);
    const listeners = isNode(fact) ? fact.listeners : undefined;
    const rows = typeof jobs === "string" ? [] : jobs.map((job) => `    ${job}`);
    const warnings = [];
    if (isNode(listeners)) {
      const files: readonly unknown[] = Array.isArray(listeners.files) ? listeners.files : [];
      for (const file of files) {
        if (isNode(file) && isText(file.path) && isText(file.name))
          rows.push(`    Workflow ${quoted(file.name)} in ${quoted(file.path)} may start after another workflow runs.`);
      }
      if (listeners.incomplete)
        warnings.push("    Whether more workflows may start is unknown because some workflow files could not be read.");
    }
    const heading =
      typeof jobs === "string"
        ? `  The ${step}: unknown, because ${jobs}.`
        : rows.length
          ? `  The ${step}:`
          : `  The ${step}: none.`;
    const omitted = (count: number) => `    ${count} more jobs or workflows omitted.`;
    const lines = [heading];
    let left = perStep - [heading, ...warnings, omitted(rows.length), ""].join("\n").length;
    for (const [at, row] of rows.entries()) {
      left -= row.length + 1;
      if (left < 0) {
        lines.push(omitted(rows.length - at));
        break;
      }
      lines.push(row);
    }
    return [...lines, ...warnings];
  });
}
