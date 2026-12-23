import type { ChangedFile } from "./critical.ts";
import { isWorkflow, workflowOf } from "./workflows.ts";

/**
 * A default of its own: a change to what decides which changes need the owner. It can be taken back, so it is no
 * one-way door. To drop the rule, delete this file and its entry in the list of rules.
 */
export const MODE_GUARD_REASON =
  "It changes the rules that decide which changes need you. It can be taken back, but until then those rules could let anything through.";

/** What works the mark out, reads it and refuses by it. */
const GUARDED = [
  "packages/domain/policy/src/critical.ts",
  "packages/domain/policy/src/mode-guard.ts",
  "packages/domain/policy/src/workflows.ts",
  "packages/domain/policy/src/approval.ts",
  "packages/domain/decisions/src/**",
  "packages/features/ship/src/activities/assess.ts",
  "packages/features/ship/src/activities/bind.ts",
  "packages/features/ship/src/activities/store.ts",
  "packages/features/broker/src/activities/store.ts",
  "packages/features/human-desk/src/api/mark.ts",
  "apps/worker/src/bindings/shipping.ts",
  "apps/cli/src/terminal-commands.ts",
  "packages/connectors/github/src/changed-files.ts",
  "packages/packs/pack-core/roles/validator.yaml",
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
