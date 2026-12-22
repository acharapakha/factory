// Step-scope matching: which entry of an approval, if any, authorizes one proposed step, and whether
// that entry still has an invocation to give. The invocation rows are the broker's; they are passed in.

import type { ApprovalScope, ApprovalStepScope, Digest, StepTarget } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

/** What one proposed step does: the fields a step scope is matched on. */
export interface StepFacts {
  readonly operationId: string;
  readonly operationKey: string;
  readonly stepId: string;
  readonly action: string;
  readonly targetRef: StepTarget;
  /** The digest of exactly what this step transmits. */
  readonly finalRepresentationDigest: Digest;
}

/** One invocation record, keyed by (approvalId, stepScopeDigest); written by the broker. */
export interface InvocationRow {
  readonly approvalId: string;
  readonly stepScopeDigest: Digest;
  readonly state: "reserved" | "consumed" | "released";
}

/** `scope_mismatch`: no entry is this step, target and digest. `at_limit`: the entry's invocations are used. */
export type StepScopeRefusal = "scope_mismatch" | "at_limit";

const sameTarget = (a: StepTarget, b: StepTarget): boolean =>
  a.system === b.system && a.object === b.object && a.revision === b.revision;

/** True when `entry` is the scope of exactly this step: operation, step, action, target and digest. */
export function isScopeOf(entry: ApprovalStepScope, step: StepFacts): boolean {
  return (
    entry.operationKey === step.operationKey &&
    entry.stepId === step.stepId &&
    entry.action === step.action &&
    sameTarget(entry.targetRef, step.targetRef) &&
    entry.finalRepresentationDigest === step.finalRepresentationDigest
  );
}

/**
 * The one entry of `scope` that authorizes `step`, if it still has an invocation to give. Usage is
 * the entry's rows under this approval that are `reserved` or `consumed`; rows of other approvals and
 * `released` rows do not count. Anything but exactly one matching entry is a mismatch.
 */
export function matchStepScope(
  scope: ApprovalScope,
  step: StepFacts,
  rows: readonly InvocationRow[],
): Result<ApprovalStepScope, StepScopeRefusal> {
  const matches = scope.steps.filter((entry) => isScopeOf(entry, step));
  const entry = matches[0];
  if (entry === undefined || matches.length > 1) return err("scope_mismatch");
  const used = rows.filter(
    (r) => r.approvalId === scope.approvalId && r.stepScopeDigest === entry.stepScopeDigest && r.state !== "released",
  ).length;
  return used >= entry.maximumInvocations ? err("at_limit") : ok(entry);
}
