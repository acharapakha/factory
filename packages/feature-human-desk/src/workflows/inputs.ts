// The workflow zone can import the contract root only for types. Check the closed start
// and signal shapes here before a value can enter the queue or select a stored record.
import type {
  HumanReportRef,
  HumanStepCancelledSignal,
  HumanStepStart,
  HumanStepWithdrawnSignal,
} from "@acharapakha/factory-contracts";

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function id(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/.test(value);
}

const scopeKeys = ["projectId", "itemId", "traversalId", "assignmentId", "runId", "sessionId"];
export function validStart(value: unknown): value is HumanStepStart {
  return (
    object(value) &&
    Object.keys(value).length === 2 &&
    id(value.stepId) &&
    object(value.scope) &&
    id(value.scope.projectId) &&
    Object.entries(value.scope).every(([key, v]) => scopeKeys.includes(key) && id(v))
  );
}

export type Signal = HumanReportRef | HumanStepCancelledSignal | HumanStepWithdrawnSignal;
type Scoped = Record<string, unknown> & Pick<HumanReportRef, "stepId" | "projectId">;

export function scoped(start: HumanStepStart, args: unknown[]): args is [Scoped] {
  const [value] = args;
  return (
    args.length === 1 && object(value) && value.projectId === start.scope.projectId && value.stepId === start.stepId
  );
}

export function report(value: Scoped): value is Scoped & HumanReportRef {
  return (
    Object.keys(value).length === 7 &&
    id(value.reportId) &&
    id(value.intentRef) &&
    id(value.messageId) &&
    (value.outcome === "done" || value.outcome === "failed" || value.outcome === "unsure") &&
    typeof value.commandKey === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value.commandKey)
  );
}

export function decline(value: Scoped): value is Scoped & HumanStepCancelledSignal {
  return Object.keys(value).length === 3 && value.reason === "owner_cancelled";
}

export function withdrawal(value: Scoped): value is Scoped & HumanStepWithdrawnSignal {
  return Object.keys(value).length === 3 && id(value.assignmentId);
}
