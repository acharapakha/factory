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
  readonly pushedFiles: readonly WorkflowFileSnapshot[];
  readonly baseFiles: readonly WorkflowFileSnapshot[];
}

export type WorkflowAnalysisOutcome =
  | { readonly status: "known"; readonly triggeredJobs: readonly TriggeredWorkflowJob[] }
  | { readonly status: "unknown"; readonly reason: CodeHostUnknownFactReason };

const WORKFLOW_FILE = /^\.github\/workflows\/[^/\\]+\.ya?ml$/i;

interface EventTarget {
  readonly event: string;
  readonly refBranch: string;
}

function relevantEvents(effectClass: CodeHostEffectClass, branch: string, baseBranch: string): readonly EventTarget[] {
  switch (effectClass) {
    case "git_push":
      return [{ event: "push", refBranch: branch }];
    case "open_pr":
    case "update_pr":
      return [
        { event: "pull_request", refBranch: baseBranch },
        { event: "pull_request_target", refBranch: baseBranch },
      ];
    case "merge":
      return [
        { event: "push", refBranch: baseBranch },
        { event: "pull_request", refBranch: baseBranch },
        { event: "pull_request_target", refBranch: baseBranch },
      ];
  }
}

function globToRegex(pattern: string): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? "";
    if (ch === "*" && pattern[i + 1] === "*") {
      out += ".*";
      i++;
    } else if (ch === "*") {
      out += "[^/]*";
    } else if (ch === "?") {
      out += "[^/]";
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  out += "$";
  return new RegExp(out);
}

function matchesBranchFilters(branch: string, patterns: readonly string[]): boolean {
  let matched = false;
  for (const raw of patterns) {
    if (raw.startsWith("!")) {
      if (globToRegex(raw.slice(1)).test(branch)) matched = false;
    } else if (globToRegex(raw).test(branch)) {
      matched = true;
    }
  }
  return matched;
}

function stringList(value: unknown): readonly string[] | "invalid" {
  if (typeof value === "string") {
    if (value.includes("${{")) return "invalid";
    return [value];
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const item of value) {
      if (typeof item !== "string" || item.includes("${{")) return "invalid";
      items.push(item);
    }
    return items;
  }
  return "invalid";
}

function eventMatchesConfig(config: unknown, branch: string): boolean | "parse_error" {
  if (config === null || config === undefined) return true;
  if (!record(config)) return "parse_error";
  if (config.branches !== undefined) {
    const list = stringList(config.branches);
    if (list === "invalid") return "parse_error";
    if (!matchesBranchFilters(branch, list)) return false;
  }
  if (config["branches-ignore"] !== undefined) {
    const list = stringList(config["branches-ignore"]);
    if (list === "invalid") return "parse_error";
    if (matchesBranchFilters(branch, list)) return false;
  }
  return true;
}

function matchingTriggerEvents(onField: unknown, targets: readonly EventTarget[]): readonly string[] | "parse_error" {
  const matched: string[] = [];
  if (typeof onField === "string") {
    for (const t of targets) {
      if (t.event === onField && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  if (Array.isArray(onField)) {
    for (const entry of onField) {
      if (typeof entry !== "string") return "parse_error";
    }
    for (const t of targets) {
      if (onField.includes(t.event) && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  if (record(onField)) {
    for (const t of targets) {
      if (!Object.hasOwn(onField, t.event)) continue;
      const ok = eventMatchesConfig(onField[t.event], t.refBranch);
      if (ok === "parse_error") return "parse_error";
      if (ok && !matched.includes(t.event)) matched.push(t.event);
    }
    return matched;
  }
  return "parse_error";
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

function analyzeWorkflowSet(
  source: "pushed" | "base",
  files: readonly WorkflowFileSnapshot[],
  targets: readonly EventTarget[],
  out: TriggeredWorkflowJob[],
): CodeHostUnknownFactReason | null {
  for (const file of files) {
    if (!WORKFLOW_FILE.test(file.path)) continue;
    const doc = parseDocument(file.content, { strict: true });
    if (doc.errors.length > 0) return "workflow_parse_error";
    const root: unknown = doc.toJS();
    if (!record(root) || !Object.hasOwn(root, "on")) return "workflow_parse_error";

    const events = matchingTriggerEvents(root.on, targets);
    if (events === "parse_error") return "workflow_parse_error";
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

/** Evaluates workflow triggers across both pushed and base workflow snapshots, failing closed on any ambiguity. */
export function analyzeWorkflowTriggers(input: WorkflowAnalysisInput): WorkflowAnalysisOutcome {
  const targets = relevantEvents(input.effectClass, input.branch, input.baseBranch);
  const triggeredJobs: TriggeredWorkflowJob[] = [];

  const pushedErr = analyzeWorkflowSet("pushed", input.pushedFiles, targets, triggeredJobs);
  if (pushedErr !== null) return { status: "unknown", reason: pushedErr };

  const baseErr = analyzeWorkflowSet("base", input.baseFiles, targets, triggeredJobs);
  if (baseErr !== null) return { status: "unknown", reason: baseErr };

  return { status: "known", triggeredJobs };
}
