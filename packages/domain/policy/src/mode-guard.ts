import type { ChangedFile } from "./critical.ts";
import { isWorkflow, workflowOf } from "./workflows.ts";

/**
 * A default of its own: a change to what decides which changes need the owner. It can be taken back, so it is no
 * one-way door. To drop the rule, delete this file and its entry in the list of rules.
 */
export const MODE_GUARD_REASON =
  "It changes the rules that decide which changes need you. It can be taken back, but until then those rules could let anything through.";

/**
 * What works the mark out, passes it on and refuses by it. Each of these files holds that and little else, so that
 * ordinary work on the features around them doesn't ask the owner. New rules of this kind belong into one of them.
 */
const GUARDED = [
  "packages/domain/policy/src/critical.ts",
  "packages/domain/policy/src/mode-guard.ts",
  "packages/domain/policy/src/workflows.ts",
  "packages/domain/decisions/src/assess-gate.ts",
  "packages/features/ship/src/activities/mark.ts",
  "packages/features/broker/src/activities/ticket-named.ts",
  "packages/features/human-desk/src/api/mark.ts",
  "packages/features/human-desk/src/api/who-approves.ts",
  "packages/connectors/github/src/changed-files.ts",
  "apps/worker/src/bindings/critical.ts",
  "apps/cli/src/critical.ts",
  "scripts/critical-changes.ts",
];
const GATE = "ci-ok";

function gate(text: string | undefined) {
  const { jobs = {} } = workflowOf(text ?? "") ?? {};
  return jobs[GATE];
}

/** The jobs that the job `ci-ok` waits for. Null when the file has no such job or its list can't be read. */
function gateNeeds(text: string | undefined): string[] | null {
  const needs = gate(text)?.needs;
  const list: unknown[] = typeof needs === "string" ? [needs] : Array.isArray(needs) ? needs : [];
  const names = list.filter((name) => typeof name === "string");
  return names.length > 0 && names.length === list.length ? names : null;
}

export function modeGuard(files: readonly ChangedFile[], matching: (globs: readonly string[]) => string[]): string[] {
  const loosened = files.flatMap(({ path, before, after }) => {
    if (!isWorkflow(path) || !gate(before)) return [];
    const needed = gateNeeds(before);
    const now = gateNeeds(after);
    if (!needed || !now) return [`${path}: the list of ${GATE} can't be read`];
    return needed.filter((name) => !now.includes(name)).map((name) => `${path}: ${GATE} no longer needs ${name}`);
  });
  return [...matching(GUARDED), ...loosened];
}
