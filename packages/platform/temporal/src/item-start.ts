import { type BoundIntakeSignal, validateId, validateItemId } from "@acharapakha/factory-contracts";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

// The workflow owns the plan. Only it can supply continuation state.
export function validItemStart(input: unknown, signal: BoundIntakeSignal) {
  if (!record(input) || input.kind !== "start" || "state" in input) return false;
  const { intake } = input;
  return (
    input.projectId === signal.projectId &&
    validateItemId(input.itemId) &&
    record(intake) &&
    intake.projectId === signal.projectId &&
    intake.sourceConnectorId === signal.sourceEvent.connectorInstanceId &&
    validateId(intake.sourceObjectId)
  );
}
