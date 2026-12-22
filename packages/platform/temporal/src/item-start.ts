import {
  type BoundIntakeSignal,
  validateAssignmentId,
  validateContract,
  validateId,
  validateItemId,
  validateWorkDefinition,
} from "@acharapakha/factory-contracts";

function record(value: unknown, keys?: string[]): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (!keys || Object.keys(value).every((key) => keys.includes(key)))
  );
}
function count(value: unknown, min = 0) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min;
}

function task(value: unknown, projectId: string) {
  return (
    record(value, ["taskId", "provider", "profileId", "roleMode", "dependsOn", "humanSetup"]) &&
    validateAssignmentId(value.taskId) &&
    typeof value.provider === "string" &&
    /^[a-z][a-z0-9_-]{0,63}$/.test(value.provider) &&
    validateId(value.profileId) &&
    (value.roleMode === "default" || value.roleMode === "code" || value.roleMode === "web") &&
    (value.dependsOn === undefined ||
      (Array.isArray(value.dependsOn) && value.dependsOn.every((id) => validateAssignmentId(id)))) &&
    (value.humanSetup === undefined ||
      validateContract(
        "urn:factory:human-desk:HumanStepRequest:1",
        {
          scope: { projectId },
          assignmentId: value.taskId,
          commandId: value.taskId,
          origin: value.humanSetup,
        },
        { projectId },
      ).ok)
  );
}

function stage(value: unknown, projectId: string) {
  if (
    !record(value, ["gates", "tasks", "fanOut", "ship"]) ||
    !Array.isArray(value.tasks) ||
    !value.tasks.every((t: unknown) => task(t, projectId)) ||
    (value.fanOut !== undefined && typeof value.fanOut !== "boolean") ||
    !Array.isArray(value.gates) ||
    value.gates.length > 1 ||
    !value.gates.every((gate) => gate === "ship_gate")
  )
    return false;
  if (value.ship === undefined) return value.gates.length === 0 && value.tasks.length > 0;
  if (value.gates.length !== 1 || !record(value.ship) || "scope" in value.ship || "commandId" in value.ship)
    return false;
  const { mergeStepId, ...proposal } = value.ship;
  return (
    validateId(mergeStepId) &&
    validateContract(
      "urn:factory:effects:EffectProposal:1",
      {
        ...proposal,
        scope: { projectId },
        commandId: mergeStepId,
      },
      { projectId },
    ).ok
  );
}

// The root workflow has no child-start schema. Check its initial envelope here. Graph and
// admission decisions still belong to the workflow. A continuation is never an external start.
export function validItemStart(input: unknown, signal: BoundIntakeSignal) {
  if (
    !record(input, [
      "kind",
      "projectId",
      "itemId",
      "correlationId",
      "workDefinition",
      "stagePlans",
      "lineageDepth",
      "riskRef",
      "typeConfidence",
      "observeWindowMs",
      "historySoftLimit",
      "intake",
      "waiters",
    ])
  )
    return false;
  const { intake, workDefinition, stagePlans, typeConfidence } = input;
  return (
    input.kind === "start" &&
    input.projectId === signal.projectId &&
    validateItemId(input.itemId) &&
    validateId(input.correlationId) &&
    validateId(input.riskRef) &&
    count(input.lineageDepth) &&
    count(input.observeWindowMs) &&
    count(input.historySoftLimit, 1) &&
    record(intake, ["projectId", "sourceConnectorId", "sourceObjectId"]) &&
    intake.projectId === signal.projectId &&
    intake.sourceConnectorId === signal.sourceEvent.connectorInstanceId &&
    validateId(intake.sourceObjectId) &&
    Array.isArray(input.waiters) &&
    input.waiters.every((id) => validateItemId(id)) &&
    record(typeConfidence, ["value", "threshold"]) &&
    [typeConfidence.value, typeConfidence.threshold].every((n) => typeof n === "number" && n >= 0 && n <= 1) &&
    validateWorkDefinition(workDefinition) &&
    validateContract("urn:factory:work:WorkDefinition:1", workDefinition).ok &&
    record(
      stagePlans,
      workDefinition.stages.map((s) => s.stageId),
    ) &&
    workDefinition.stages.every(
      (s) => Object.hasOwn(stagePlans, s.stageId) && stage(stagePlans[s.stageId], signal.projectId),
    )
  );
}
