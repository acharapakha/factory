// Reads the workflows of a change, to tell which of their jobs can act outside the repository.
import { parseDocument } from "yaml";
import type { ChangedFile } from "./critical.ts";

type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Workflow {
  /** What counts for every job: triggers, rights, variables and so on. */
  readonly shared: Fields;
  readonly jobs: Readonly<Record<string, Fields>>;
}
export const isWorkflow = (path: string): boolean => path.startsWith(".github/workflows/") && /\.ya?ml$/i.test(path);

/** Null when it can't be read with certainty. */
export function workflowOf(text: string): Workflow | null {
  try {
    const document = parseDocument(text);
    if (document.errors.length > 0 || document.warnings.length > 0) return null;
    const root: unknown = document.toJS();
    if (!isFields(root)) return null;
    const { name: _, jobs, ...shared } = root;
    if (!isFields(jobs)) return null;
    const read: Record<string, Fields> = Object.create(null);
    for (const [id, job] of Object.entries(jobs)) {
      if (!isFields(job)) return null;
      read[id] = job;
    }
    return { shared, jobs: read };
  } catch {
    return null;
  }
}

const HOSTED = /^(?:ubuntu|windows|macos)-[\w.-]+$/;
/** A secret, the riskiest trigger, or a command or action that sends something out. */
const SENDS = /\bsecrets\b|\bpull_request_target\b|\bpublish\b|\b(?:docker|git)\s+push\b/i;

/** Without a word about rights, the repository's settings decide, and nobody can read them here. */
function mayWrite(rights: unknown): boolean {
  if (typeof rights === "string") return rights !== "read-all";
  return !isFields(rights) || Object.values(rights).some((right) => right !== "read" && right !== "none");
}

function actsOutside({ shared, jobs }: Workflow, id: string): boolean {
  const job = jobs[id];
  if (!job) return false;
  const runsOn = job["runs-on"];
  const hosted = job.uses === undefined ? typeof runsOn === "string" && HOSTED.test(runsOn) : runsOn === undefined;
  return (
    !hosted ||
    job.environment !== undefined ||
    mayWrite(job.permissions ?? shared.permissions) ||
    // A line break is written as a letter there, which would hide the start of the next word.
    SENDS.test(JSON.stringify([shared, job]).replace(/\\[nrt]/g, " "))
  );
}

/** Whether a job that can act outside, before or after the change, is no longer the same. */
function workflowReachesOut(before: Workflow | null, after: Workflow | null): boolean {
  const text = (workflow: Workflow | null, id: string) => {
    const { shared, jobs = {} } = workflow ?? {};
    return JSON.stringify([shared, jobs[id]]);
  };
  const same = (id: string) => text(before, id) === text(after, id);
  return [before, after].some(
    (workflow) => workflow !== null && Object.keys(workflow.jobs).some((id) => actsOutside(workflow, id) && !same(id)),
  );
}

/** An action or a script beside the workflows is one piece. Which jobs use it can't be told from the change. */
const sends = (text: string) => SENDS.test(text.replace(/^\s*#.*$/gm, ""));

export function reachesOut({ path, before, after }: ChangedFile): boolean {
  if (!isWorkflow(path)) return before !== after && [before, after].some((text = "") => sends(text));
  const read = (text: string | undefined) => (text === undefined ? null : workflowOf(text));
  return workflowReachesOut(read(before), read(after));
}

export const unclear = ({ path, before, after }: ChangedFile): boolean =>
  isWorkflow(path) && [before, after].some((text) => text !== undefined && workflowOf(text) === null);
