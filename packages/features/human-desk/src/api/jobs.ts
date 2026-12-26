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
    const { source, workflowPath, jobId, event, runsOn, runnerGroup: group, unresolved } = job;
    if (!isText(workflowPath) || !isText(jobId) || !isText(event) || !Array.isArray(runsOn) || !runsOn.every(isText))
      return UNREAD;
    if (group !== undefined && !isText(group)) return UNREAD;
    const runner =
      unresolved === undefined
        ? [...(group === undefined ? [] : [`group ${quoted(group)}`]), ...runsOn.map(quoted)].join(", ")
        : `unknown, because ${UNKNOWN[String(unresolved)] ?? UNREAD}`;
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

const STEPS = ["push", "pull request", "merge"];
const together = (steps: readonly string[]) => {
  const named = steps.map((step) => `the ${step}`);
  const last = named.pop() ?? "";
  const text = named.length > 0 ? `${named.join(", ")} and ${last}` : last;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/**
 * One line for each job that the push, the pull request and the merge can start, or why that is unknown. A job that
 * several steps start in the same way is listed once, under all of them, so that a long list stays readable.
 */
export function jobLines(steps: readonly unknown[], quoted: (text: string) => string): string[] {
  const found = STEPS.map((step, index) => ({ step, jobs: jobsOf(steps[index], quoted) }));
  const startedBy = new Map<string, string[]>();
  for (const { step, jobs } of found)
    if (typeof jobs !== "string") for (const job of jobs) startedBy.set(job, [...(startedBy.get(job) ?? []), step]);
  // By the first of its steps, so that the card stays in their order.
  const groups = new Map<string, { readonly first: string; readonly lines: string[] }>();
  for (const [job, by] of startedBy) {
    const head = `  ${together(by)}:`;
    const group = groups.get(head) ?? { first: by[0] ?? "", lines: [] };
    groups.set(head, group);
    group.lines.push(`    ${job}`);
  }
  return found.flatMap(({ step, jobs }) => {
    if (typeof jobs === "string") return [`  The ${step}: unknown, because ${jobs}.`];
    if (jobs.length === 0) return [`  The ${step}: none.`];
    return [...groups].flatMap(([head, { first, lines }]) => (first === step ? [head, ...lines] : []));
  });
}
