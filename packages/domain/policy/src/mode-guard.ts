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
  "packages/domain/policy/src/approval.ts",
  "packages/domain/policy/src/compile.ts",
  "packages/domain/decisions/src/assess-gate.ts",
  "packages/features/ship/src/activities/mark.ts",
  "packages/features/broker/src/activities/ticket-named.ts",
  "packages/features/human-desk/src/api/mark.ts",
  "packages/features/human-desk/src/api/who-approves.ts",
  "packages/connectors/github/src/changed-files.ts",
  "apps/worker/src/bindings/critical.ts",
  "apps/api/src/bindings/program-reach.ts",
  "apps/cli/src/critical.ts",
  "scripts/critical-changes.ts",
];
/**
 * Where larger files hold a program to its limits. Whoever takes one of these out or rewrites it needs the owner. Other
 * work on these files doesn't.
 */
const ENFORCED = new Map([
  [
    "packages/features/human-desk/src/api/approvals.ts",
    [
      "if (!project.ok || (owner && !isOwner(project.value))) return null;",
      'if (!owner && (decision !== "approve" || note !== undefined || code)) return err("access_denied");',
      'if (!owner && !programMayWithdraw(principal, stored.approver)) return err("access_denied");',
      "await area.approveWithoutOwner(response, programMay)",
    ],
  ],
  [
    "packages/platform-db/src/repositories/approvals.ts",
    [
      "const nothingCritical = await mayApprove(read, now);",
      'if (now?.startedSteps.length !== 0) refuse("operation_already_started");',
    ],
  ],
  [
    "packages/platform-db/src/repositories/activity.ts",
    ['if (scope.ok && grantee !== actor && !store.isOwner(scope.value)) return err("not_found" as const);'],
  ],
  ["packages/features/broker/src/activities/authority.ts", ["approverConfigured: access.approverEligible,"]],
  ["apps/api/src/bindings/items.ts", ["const approving = programReach(db, owner, passthrough);"]],
  ["apps/api/src/bindings/step-up.ts", ["if (needsCode) throw new StartError("]],
  ["apps/worker/src/bindings/shipping.ts", ["approverEligible: approverStillCounts(given?.approver, passthrough),"]],
  ["apps/worker/src/bindings/worker.ts", ['if (named === own && code !== "false") throw new Error(']],
]);
/** Whether the text of this file says if a limit is still there. */
export const holdsLimits = (path: string): boolean => ENFORCED.has(path);
const oneLine = (text = "") => text.replace(/\s+/g, " ");
const limitsLost = ({ path, before, after }: ChangedFile) =>
  (ENFORCED.get(path) ?? [])
    .filter((limit) => oneLine(before).includes(limit) && !oneLine(after).includes(limit))
    .map((limit) => `${path}: no longer has ${limit}`);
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
  return [...matching(GUARDED), ...files.flatMap(limitsLost), ...loosened];
}
