import type { ProjectId } from "@acharapakha/factory-contracts";

export function intake(projectId: ProjectId) {
  const start = {
    kind: "start",
    projectId,
    itemId: "i1",
    correlationId: "corr",
    lineageDepth: 0,
    riskRef: "risk",
    typeConfidence: { value: 1, threshold: 0.5 },
    observeWindowMs: 1000,
    historySoftLimit: 10000,
    waiters: [],
    intake: { projectId, sourceConnectorId: "connector", sourceObjectId: "ticket" },
    stagePlans: {
      build: { gates: [], tasks: [{ taskId: "one", provider: "local", profileId: "default", roleMode: "default" }] },
    },
    workDefinition: {
      schemaVersion: 1,
      typeId: "feature",
      version: "1",
      initialStage: "build",
      stages: [{ stageId: "build" }],
      edges: [{ edgeId: "done", from: "build", onOutcome: "passed", to: { variant: "terminate", outcomeId: "done" } }],
      terminationOutcomes: [{ outcomeId: "done", successful: true }],
      requiredOutputs: [],
      humanCheckpoints: [],
      permittedEffectClasses: [],
      completionPredicates: [],
      linkedAdmissionRules: [],
      limits: { maxTransitions: 10 },
      lineageRules: { maximumDepth: 3 },
    },
  };
  return {
    id: "10000000-0000-4000-8000-000000000001",
    target: start.itemId,
    dedupeKey: "intake",
    contract: "urn:factory:pipeline:BoundIntakeSignal:1",
    preconditions: { start },
    payload: {
      projectId,
      intakeId: "intake",
      bindingRef: "binding",
      sourceEvent: {
        connectorInstanceId: "connector",
        sourceEventId: "one",
        observedAt: "2026-01-01T00:00:00.000Z",
        provenanceRef: "prov",
      },
    },
  };
}
