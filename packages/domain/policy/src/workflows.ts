// Reads the workflows of a change, to tell which of their jobs can act outside the repository.
import { type Document, isAlias, isNode, parseDocument, visit } from "yaml";
import type { ChangedFile } from "./critical.ts";

type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Workflow {
  /** What counts for every job: triggers, rights, variables and so on. */
  readonly shared: Fields;
  readonly jobs: Readonly<Record<string, Fields>>;
}
/** In any case of letters, because a job can name a folder that is written differently. */
export const isWorkflow = (path: string): boolean => /^\.github\/workflows\/.*\.ya?ml$/is.test(path);

/** An anchor, an alias or a tag: what such a text means stands somewhere else, or never ends. */
function indirect(document: Document): boolean {
  let found = false;
  visit(document, (_, node) => {
    found ||= isNode(node) && (Boolean(node.tag) || isAlias(node) || Boolean(node.anchor));
    return found ? visit.BREAK : undefined;
  });
  return found;
}

/** In another spelling a key could mean something to the host that nobody looks for here. */
const plainKeys = (fields: Fields) => Object.keys(fields).every((key) => /^[a-z]+(?:-[a-z]+)*$/.test(key));

/** Null when it can't be read with certainty. */
export function workflowOf(text: string): Workflow | null {
  try {
    const document = parseDocument(text);
    if (document.errors.length > 0 || document.warnings.length > 0 || indirect(document)) return null;
    const root: unknown = document.toJS();
    if (!isFields(root) || !plainKeys(root)) return null;
    const { name: _, jobs, ...shared } = root;
    if (!isFields(jobs)) return null;
    const read: Record<string, Fields> = Object.create(null);
    for (const [id, job] of Object.entries(jobs)) {
      if (!isFields(job) || !plainKeys(job)) return null;
      read[id] = job;
    }
    return { shared, jobs: read };
  } catch {
    return null;
  }
}

/**
 * The labels of GitHub's own runners, as it documents them. A runner of your own can have any other name. A new one is
 * added here once it is in https://docs.github.com/en/actions/reference/runners/github-hosted-runners or, for the
 * larger macOS runners, in https://docs.github.com/en/actions/reference/runners/larger-runners, or in the table of
 * https://github.com/actions/runner-images. Until then a job that uses it counts as able to act outside.
 */
const HOSTED = new Set([
  ...["ubuntu-latest", "ubuntu-26.04", "ubuntu-24.04", "ubuntu-22.04", "ubuntu-slim"],
  ...["ubuntu-26.04-arm", "ubuntu-24.04-arm", "ubuntu-22.04-arm"],
  ...["windows-latest", "windows-2025", "windows-2025-vs2026", "windows-2022"],
  ...["windows-11-arm", "windows-11-vs2026-arm"],
  ...["macos-latest", "macos-26", "macos-15", "macos-26-intel", "macos-15-intel", "xcode-27"],
  ...["macos-latest-large", "macos-26-large", "macos-15-large"],
  ...["macos-latest-xlarge", "macos-26-xlarge", "macos-15-xlarge", "xcode-27-xlarge"],
]);
/** A secret, the riskiest trigger, or a command or action that sends something out. */
const SENDS = /\bsecrets\b|\bpull_request_target\b|\bpublish\b|\b(?:docker|git)\s+push\b/i;

/** Looks at each text as it is. In JSON a space can be written as letters, which would hide where a word starts. */
function sends(value: unknown): boolean {
  if (typeof value === "string") return SENDS.test(value);
  if (Array.isArray(value)) return value.some(sends);
  return isFields(value) && Object.entries(value).some(([key, inner]) => SENDS.test(key) || sends(inner));
}

/** Without a word about rights, the repository's settings decide, and nobody can read them here. */
function mayWrite(rights: unknown): boolean {
  if (typeof rights === "string") return rights !== "read-all";
  return !isFields(rights) || Object.values(rights).some((right) => right !== "read" && right !== "none");
}

function actsOutside({ shared, jobs }: Workflow, id: string): boolean {
  const job = jobs[id];
  if (!job) return false;
  const runsOn = job["runs-on"];
  return (
    // A called workflow can bring an environment or a runner of its own, and the change doesn't show it.
    job.uses !== undefined ||
    !(typeof runsOn === "string" && HOSTED.has(runsOn)) ||
    job.environment !== undefined ||
    mayWrite(job.permissions ?? shared.permissions) ||
    sends([shared, job])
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

/** A local action runs with the rights of the jobs that use it, and the change doesn't show which ones these are. */
const isAction = (path: string) => /^\.github\/actions\//i.test(path);
const withoutNotes = (text: string) => text.replace(/^\s*#.*$/gm, "");

export function reachesOut({ path, before, after }: ChangedFile): boolean {
  if (isAction(path)) return true;
  if (!isWorkflow(path)) return before !== after && [before, after].some((text = "") => sends(withoutNotes(text)));
  const read = (text: string | undefined) => (text === undefined ? null : workflowOf(text));
  return workflowReachesOut(read(before), read(after));
}

export const unclear = ({ path, before, after }: ChangedFile): boolean =>
  isWorkflow(path) && [before, after].some((text) => text !== undefined && workflowOf(text) === null);
