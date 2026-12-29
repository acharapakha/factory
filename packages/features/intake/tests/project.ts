import { expect } from "bun:test";
import { validateProjectId, type WorkTypePackEntry } from "@acharapakha/factory-contracts";

const projectId = "demo";
if (!validateProjectId(projectId)) expect.unreachable();
export const project = {
  projectId,
  connectorInstanceId: "tracker",
  allowedTeamIds: ["team"],
  workType: "change",
  provider: "claude" as const,
  profileId: "default",
  riskRef: "risk",
  confidenceThreshold: 1,
  observeWindowMs: 1000,
  values: { "item.history_soft_limit": 10000 },
};

export const entry: WorkTypePackEntry = {
  schemaVersion: 1,
  description: "Implement",
  verificationLevel: "minimal",
  humanInteraction: "gated",
  mergePolicy: "ship_gate",
  defaultBudget: { softTokenBudget: 100, warnPercent: [80], maxDurationMs: 5000 },
  workTypeSkills: [],
  workTypeTools: [],
  definition: {
    schemaVersion: 1,
    typeId: "change",
    version: "1",
    initialStage: "implement",
    stages: [{ stageId: "implement" }, { stageId: "ship" }],
    edges: [
      { edgeId: "ready", from: "implement", onOutcome: "passed", to: { variant: "stage", stageId: "ship" } },
      { edgeId: "done", from: "ship", onOutcome: "passed", to: { variant: "terminate", outcomeId: "done" } },
    ],
    terminationOutcomes: [{ outcomeId: "done", successful: true }],
    requiredOutputs: [],
    completionPredicates: [],
    humanCheckpoints: [],
    permittedEffectClasses: ["merge"],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 3 },
    lineageRules: { maximumDepth: 1 },
  },
  stageBindings: [
    {
      stageId: "implement",
      primaryRole: "lead",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: [],
      hostedCiPolicy: "none",
      skills: [],
      tools: [],
      permittedEffectClasses: [],
    },
    {
      stageId: "ship",
      primaryRole: "lead",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: ["ship_gate"],
      hostedCiPolicy: "none",
      skills: [],
      tools: [],
      permittedEffectClasses: ["merge"],
    },
  ],
};

export const ticketProject = { ...project, workType: "ticket_without_validation" };
export const ticketEntry = { ...entry, definition: { ...entry.definition, typeId: ticketProject.workType } };
