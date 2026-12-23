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

const WORKFLOW_FILE = /^\.github\/workflows\/[^/\\]+\.ya?ml$/i;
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

function extractRunsOn(value: unknown): readonly string[] | "dynamic_runs_on" | "workflow_parse_error" {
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
  if (record(value)) {
    const labels: string[] = [];
    if (value.group !== undefined) {
      if (typeof value.group !== "string") return "workflow_parse_error";
      if (value.group.includes("${{")) return "dynamic_runs_on";
      if (value.group.trim()) labels.push(value.group.trim());
    }
    if (value.labels !== undefined) {
      const inner = extractRunsOn(value.labels);
      if (typeof inner === "string") return inner;
      labels.push(...inner);
    }
    return labels.length > 0 ? labels : "workflow_parse_error";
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

function analyzeWorkflowSet(
  source: "pushed" | "base",
  files: readonly WorkflowFileSnapshot[],
  targets: readonly EventTarget[],
  out: TriggeredWorkflowJob[],
): CodeHostUnknownFactReason | null {
  for (const file of files) {
    if (!WORKFLOW_FILE.test(file.path)) continue;
    const root = parseWorkflowYaml(file.content);
    if (root === null) return "workflow_parse_error";

    const events = matchingTriggerEvents(root.on, targets);
    if (events === "unknown") return "workflow_parse_error";
    if (events.length === 0) continue;

    if (!record(root.jobs)) return "workflow_parse_error";
    const workflowName = typeof root.name === "string" && root.name.trim().length > 0 ? root.name.trim() : undefined;

    for (const [jobId, rawJob] of Object.entries(root.jobs)) {
      if (!record(rawJob)) return "workflow_parse_error";
      if (rawJob.uses !== undefined) return "reusable_workflow_unresolved";
      const runsOn = extractRunsOn(rawJob["runs-on"]);
      if (typeof runsOn === "string") return runsOn;
      for (const event of events) {
        out.push({
          source,
          workflowPath: file.path,
          ...(workflowName === undefined ? {} : { workflowName }),
          jobId,
          event,
          runsOn,
        });
      }
    }
  }
  return null;
}

/** Evaluates workflow triggers across pushed and base workflow snapshots, failing closed on any undecidable pattern or error. */
export function analyzeWorkflowTriggers(input: WorkflowAnalysisInput): WorkflowAnalysisOutcome {
  const { effectClass, branch, baseBranch, defaultBranch, prBases } = input;
  const triggeredJobs: TriggeredWorkflowJob[] = [];
  const push: EventTarget[] = [];
  if (effectClass === "git_push") push.push({ event: "push", refBranch: branch });
  if (effectClass === "merge") push.push({ event: "push", refBranch: baseBranch });

  const targets = [...push];
  if (effectClass === "git_push" && input.creating) targets.push({ event: "create", refBranch: branch });
  for (const refBranch of prBases) targets.push({ event: "pull_request", refBranch });
  const pushedErr = analyzeWorkflowSet("pushed", input.pushedFiles, targets, triggeredJobs);
  if (pushedErr !== null) return { status: "unknown", reason: pushedErr };

  for (const [source, files] of input.baseFiles) {
    const events = source === baseBranch ? [...push] : [];
    if (prBases.has(source)) events.push({ event: "pull_request", refBranch: source });
    if (source === defaultBranch) {
      for (const refBranch of prBases) events.push({ event: "pull_request_target", refBranch });
    }
    const err = analyzeWorkflowSet("base", files, events, triggeredJobs);
    if (err !== null) return { status: "unknown", reason: err };
  }
  // Without `types`, which is unknown above, a pull request event is one of opening it or of new commits.
  const edits = effectClass === "merge" || effectClass === "update_pr";
  return {
    status: "known",
    triggeredJobs: edits ? triggeredJobs.filter((job) => job.event === "push") : triggeredJobs,
  };
}
