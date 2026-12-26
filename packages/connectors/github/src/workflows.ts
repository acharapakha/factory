import type {
  CodeHostEffectClass,
  CodeHostUnknownFactReason,
  TriggeredWorkflowJob,
  WorkflowFileSnapshot,
} from "@acharapakha/factory-ports/code-host";
import { parseDocument } from "yaml";
import { record } from "./http.ts";

export interface WorkflowAnalysisInput {
  readonly effectClass: CodeHostEffectClass;
  readonly branch: string;
  readonly baseBranch: string;
  readonly creating: boolean;
  readonly defaultBranch: string | undefined;
  readonly prBases: ReadonlySet<string>;
  readonly pushedFiles: readonly WorkflowFileSnapshot[];
  readonly baseFiles: ReadonlyMap<string, readonly WorkflowFileSnapshot[]>;
}

export type WorkflowAnalysisOutcome =
  | { readonly status: "known"; readonly triggeredJobs: readonly TriggeredWorkflowJob[] }
  | { readonly status: "unknown"; readonly reason: CodeHostUnknownFactReason };

const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/i;
/** Longest list of jobs in characters. The files come from the change, and the list is stored with each step. */
const MAX_JOBS_TEXT = 16_000;
const SAFE_GLOB_PATTERN = /^[A-Za-z0-9._/*-]+$/;
const ALLOWED_EVENT_FILTER_KEYS = new Set(["branches", "branches-ignore"]);

interface EventTarget {
  readonly event: string;
  readonly refBranch: string;
}

/**
 * Compiles only the subset of GitHub Actions branch glob patterns whose semantics can be decided
 * exactly: ASCII branch characters, `*`, and whole-segment `**`. Everything else returns null
 * so the caller fails closed to unknown.
 */
function compileExactGlob(pattern: string): RegExp | null {
  if (pattern.length === 0 || !SAFE_GLOB_PATTERN.test(pattern) || pattern.includes("***")) {
    return null;
  }
  const segments = pattern.split("/");
  for (const seg of segments) {
    if (seg.includes("**") && seg !== "**") return null;
  }

  let out = "^";
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i] ?? "";
    const isLast = i === segments.length - 1;
    if (seg === "**") {
      out += isLast ? ".*" : "(?:.*/)?";
      continue;
    }
    let part = "";
    for (const ch of seg) {
      if (ch === "*") part += "[^/]*";
      else if (ch === "." || ch === "-") part += `\\${ch}`;
      else part += ch;
    }
    out += part;
    if (!isLast) out += "/";
  }
  out += "$";
  return new RegExp(out);
}

function matchesBranchFilters(
  branch: string,
  patterns: readonly string[],
  allowNegation: boolean,
): boolean | "unknown" {
  if (patterns.length === 0) return "unknown";
  let matched = false;
  for (let i = 0; i < patterns.length; i++) {
    const raw = patterns[i] ?? "";
    const negated = raw.startsWith("!");
    if (negated && (!allowNegation || i === 0)) return "unknown";
    const re = compileExactGlob(negated ? raw.slice(1) : raw);
    if (re === null) return "unknown";
    if (re.test(branch)) matched = !negated;
  }
  return matched;
}

function stringList(value: unknown): readonly string[] | "invalid" {
  if (typeof value === "string") {
    if (value.length === 0 || value.includes("${{")) return "invalid";
    return [value];
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "invalid";
    const items: string[] = [];
    for (const item of value) {
      if (typeof item !== "string" || item.length === 0 || item.includes("${{")) return "invalid";
      items.push(item);
    }
    return items;
  }
  return "invalid";
}

function eventMatchesConfig(config: unknown, branch: string): boolean | "unknown" {
  if (config === null || config === undefined) return true;
  if (!record(config)) return "unknown";
  for (const key of Object.keys(config)) {
    if (!ALLOWED_EVENT_FILTER_KEYS.has(key)) return "unknown";
  }
  const hasBranches = config.branches !== undefined;
  const hasBranchesIgnore = config["branches-ignore"] !== undefined;
  if (hasBranches && hasBranchesIgnore) return "unknown";

  if (hasBranches) {
    const list = stringList(config.branches);
    if (list === "invalid") return "unknown";
    return matchesBranchFilters(branch, list, true);
  }
  if (hasBranchesIgnore) {
    const list = stringList(config["branches-ignore"]);
    if (list === "invalid") return "unknown";
    const ignored = matchesBranchFilters(branch, list, false);
    return ignored === "unknown" ? "unknown" : !ignored;
  }
  return true;
}

function matchingTriggerEvents(onField: unknown, targets: readonly EventTarget[]): readonly string[] | "unknown" {
  const matched: string[] = [];
  if (typeof onField === "string") {
    for (const t of targets) {
      if (t.event === onField && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  if (Array.isArray(onField)) {
    for (const entry of onField) {
      if (typeof entry !== "string") return "unknown";
    }
    for (const t of targets) {
      if (onField.includes(t.event) && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  if (record(onField)) {
    for (const t of targets) {
      if (!Object.hasOwn(onField, t.event)) continue;
      const decision = eventMatchesConfig(onField[t.event], t.refBranch);
      if (decision === "unknown") return "unknown";
      if (decision && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  return "unknown";
}

type Runner = Pick<TriggeredWorkflowJob, "runsOn" | "runnerGroup">;
/** A workflow that starts, by the name others listen for, with the branches its run can be on. */
interface Started {
  readonly name: string;
  readonly branches: readonly string[];
}
interface JobList {
  readonly jobs: TriggeredWorkflowJob[];
  readonly started: Started[];
  /** Of all texts together. */
  length: number;
}

function extractRunner(value: unknown): Runner | "dynamic_runs_on" | "workflow_parse_error" {
  if (!record(value)) {
    const runsOn = extractLabels(value);
    return typeof runsOn === "string" ? runsOn : { runsOn };
  }
  const { group, labels } = value;
  const runsOn = labels === undefined ? [] : extractLabels(labels);
  if (typeof runsOn === "string") return runsOn;
  if (group === undefined) return runsOn.length > 0 ? { runsOn } : "workflow_parse_error";
  if (typeof group !== "string" || !group.trim()) return "workflow_parse_error";
  return group.includes("${{") ? "dynamic_runs_on" : { runsOn, runnerGroup: group.trim() };
}

function extractLabels(value: unknown): readonly string[] | "dynamic_runs_on" | "workflow_parse_error" {
  if (typeof value === "string") {
    if (value.includes("${{")) return "dynamic_runs_on";
    const trimmed = value.trim();
    return trimmed.length > 0 ? [trimmed] : "workflow_parse_error";
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "workflow_parse_error";
    const labels: string[] = [];
    for (const item of value) {
      if (typeof item !== "string") return "workflow_parse_error";
      if (item.includes("${{")) return "dynamic_runs_on";
      const trimmed = item.trim();
      if (!trimmed) return "workflow_parse_error";
      labels.push(trimmed);
    }
    return labels;
  }
  return "workflow_parse_error";
}

function parseWorkflowYaml(content: string): Record<string, unknown> | null {
  try {
    const doc = parseDocument(content, { strict: true });
    if (doc.errors.length > 0) return null;
    const root: unknown = doc.toJS({ maxAliasCount: 50 });
    if (!record(root) || !Object.hasOwn(root, "on")) return null;
    return root;
  } catch {
    return null;
  }
}

const nameOf = (root: Record<string, unknown>) =>
  typeof root.name === "string" && root.name.trim().length > 0 ? root.name.trim() : undefined;

/**
 * Lists the jobs of one workflow. A job whose runner can't be told ends the list with that reason, or with `keep` is
 * listed with it.
 */
function addJobs(
  from: Pick<TriggeredWorkflowJob, "source" | "workflowPath">,
  root: Record<string, unknown>,
  events: readonly string[],
  out: JobList,
  keep = false,
): CodeHostUnknownFactReason | null {
  if (!record(root.jobs)) return "workflow_parse_error";
  const workflowName = nameOf(root);
  for (const [jobId, rawJob] of Object.entries(root.jobs)) {
    if (!record(rawJob)) return "workflow_parse_error";
    const read = rawJob.uses === undefined ? extractRunner(rawJob["runs-on"]) : "reusable_workflow_unresolved";
    if (typeof read === "string" && !keep) return read;
    const runner: Runner | Pick<TriggeredWorkflowJob, "runsOn" | "unresolved"> =
      typeof read === "string" ? { runsOn: [], unresolved: read } : read;
    for (const event of events) {
      const job: TriggeredWorkflowJob = {
        ...from,
        ...(workflowName === undefined ? {} : { workflowName }),
        jobId,
        event,
        ...runner,
      };
      const group = "runnerGroup" in runner ? (runner.runnerGroup ?? "") : "";
      const texts = [job.workflowPath, workflowName ?? "", jobId, event, group, ...runner.runsOn];
      out.length += texts.reduce((sum, text) => sum + text.length, 0);
      if (out.length > MAX_JOBS_TEXT) return "too_many_jobs";
      out.jobs.push(job);
    }
  }
  return null;
}

function analyzeWorkflowSet(
  source: "pushed" | "base",
  files: readonly WorkflowFileSnapshot[],
  targets: readonly EventTarget[],
  starts: (event: string) => boolean,
  runsOnBranches: (event: string) => readonly string[],
  out: JobList,
): CodeHostUnknownFactReason | null {
  for (const file of files) {
    if (!WORKFLOW_FILE.test(file.path)) continue;
    // What GitHub makes of such a name is not known here.
    if (file.path.includes("\\")) return "workflow_parse_error";
    const root = parseWorkflowYaml(file.content);
    if (root === null) return "workflow_parse_error";

    const matching = matchingTriggerEvents(root.on, targets);
    if (matching === "unknown") return "workflow_parse_error";
    const events = matching.filter(starts);
    if (events.length === 0) continue;

    out.started.push({ name: nameOf(root) ?? file.path, branches: events.flatMap(runsOnBranches) });
    const err = addJobs({ source, workflowPath: file.path }, root, events, out);
    if (err !== null) return err;
  }
  return null;
}

/** GitHub starts no run by `workflow_run` beyond this many in a row. */
const MAX_CHAIN = 3;

/**
 * Whether the end of one of these runs can start a workflow with this `on`. What can't be told counts as yes: a name
 * with a pattern's signs, and a filter that can't be read.
 */
function listens(onField: unknown, runs: readonly Started[]): boolean {
  if (typeof onField === "string") return onField === "workflow_run" && runs.length > 0;
  if (Array.isArray(onField)) return onField.includes("workflow_run") && runs.length > 0;
  if (!record(onField) || !Object.hasOwn(onField, "workflow_run")) return false;
  const config = onField.workflow_run;
  if (!record(config)) return runs.length > 0;
  const { workflows, types: _, ...filters } = config;
  const names = stringList(workflows);
  return runs.some(
    ({ name, branches }) =>
      (names === "invalid" ||
        names.some((each) => /[*?+![\]]/.test(each) || each.toLowerCase() === name.toLowerCase())) &&
      branches.some((branch) => eventMatchesConfig(filters, branch) !== false),
  );
}

/**
 * Adds the jobs that start when one of the runs found so far ends, and those that their ends start. Only files on the
 * default branch listen.
 */
function followRuns(
  files: readonly (readonly [TriggeredWorkflowJob["source"], WorkflowFileSnapshot])[],
  defaultBranch: string,
  out: JobList,
): CodeHostUnknownFactReason | null {
  const found = new Set<WorkflowFileSnapshot>();
  let runs: readonly Started[] = out.started;
  for (let level = 0; level < MAX_CHAIN && runs.length > 0; level++) {
    const next: Started[] = [];
    for (const [source, file] of files) {
      if (found.has(file) || !WORKFLOW_FILE.test(file.path)) continue;
      const from = { source, workflowPath: file.path };
      const root = parseWorkflowYaml(file.content);
      if (root === null) {
        // Nobody can tell whether it listens, so it is named without its jobs.
        found.add(file);
        out.jobs.push({ ...from, jobId: "*", event: "workflow_run", runsOn: [], unresolved: "workflow_parse_error" });
        continue;
      }
      if (!listens(root.on, runs)) continue;
      found.add(file);
      next.push({ name: nameOf(root) ?? file.path, branches: [defaultBranch] });
      const err = addJobs(from, root, ["workflow_run"], out, true);
      if (err !== null) return err;
    }
    runs = next;
  }
  return null;
}

/** Evaluates workflow triggers across pushed and base workflow snapshots, failing closed on any undecidable pattern or error. */
export function analyzeWorkflowTriggers(input: WorkflowAnalysisInput): WorkflowAnalysisOutcome {
  const { effectClass, branch, baseBranch, defaultBranch, prBases } = input;
  const found: JobList = { jobs: [], started: [], length: 0 };
  // The branch that the run of an event is on, which is what a `workflow_run` filter looks at.
  const own = effectClass === "merge" ? baseBranch : branch;
  const runsOnBranches = (event: string) => (event === "pull_request_target" ? [own, ...prBases] : [own]);
  // Without `types`, which is unknown, a pull request event is one of opening it or of new commits.
  const edits = effectClass === "merge" || effectClass === "update_pr";
  const starts = (event: string) => !edits || event === "push";
  const push: EventTarget[] = [];
  if (effectClass === "git_push") push.push({ event: "push", refBranch: branch });
  if (effectClass === "merge") push.push({ event: "push", refBranch: baseBranch });

  const targets = [...push];
  if (effectClass === "git_push" && input.creating) targets.push({ event: "create", refBranch: branch });
  for (const refBranch of prBases) targets.push({ event: "pull_request", refBranch });
  const pushedErr = analyzeWorkflowSet("pushed", input.pushedFiles, targets, starts, runsOnBranches, found);
  if (pushedErr !== null) return { status: "unknown", reason: pushedErr };

  for (const [source, files] of input.baseFiles) {
    const events = source === baseBranch ? [...push] : [];
    if (prBases.has(source)) events.push({ event: "pull_request", refBranch: source });
    if (source === defaultBranch) {
      for (const refBranch of prBases) events.push({ event: "pull_request_target", refBranch });
    }
    // The default branch is also read for its listeners alone. A file that nobody can read then ends nothing here.
    if (events.length === 0) continue;
    const err = analyzeWorkflowSet("base", files, events, starts, runsOnBranches, found);
    if (err !== null) return { status: "unknown", reason: err };
  }
  if (defaultBranch !== undefined) {
    const current = input.baseFiles.get(defaultBranch) ?? [];
    const listeners: (readonly ["pushed" | "base", WorkflowFileSnapshot])[] = current.map((file) => ["base", file]);
    // A merge into the default branch brings its own listeners, and they already hear the runs that it starts.
    if (effectClass === "merge" && baseBranch === defaultBranch) {
      const unchanged = (file: WorkflowFileSnapshot) =>
        current.some((each) => each.path === file.path && each.content === file.content);
      for (const file of input.pushedFiles) if (!unchanged(file)) listeners.push(["pushed", file]);
    }
    const err = followRuns(listeners, defaultBranch, found);
    if (err !== null) return { status: "unknown", reason: err };
  }
  return { status: "known", triggeredJobs: found.jobs };
}
