import type {
  HumanReportRequest,
  HumanStepList,
  HumanStepListInput,
  StepReportPageInput,
} from "@acharapakha/factory-contracts";
import { ownerStep, type ProjectContext, submitHumanReport } from "@acharapakha/factory-platform-db";

export const getHumanStep = (context: ProjectContext, stepId: string, input: StepReportPageInput = {}) =>
  ownerStep(context, { stepId, ...input });

export function reportHumanStep(
  context: ProjectContext,
  stepId: string,
  expectedRevision: string,
  { commandId, outcome }: Pick<HumanReportRequest, "commandId" | "outcome">,
  servingBuild: string,
) {
  return submitHumanReport(context, {
    operationName: "HumanReport",
    commandId,
    target: stepId,
    originalSchemaId: "urn:factory:human-desk:HumanReportRequest:1",
    preconditions: { expectedRevision },
    payload: { outcome },
    causation: { variant: "root", correlationId: commandId },
    servingBuild,
  });
}

/** Only one ticket can wait for access in a project, so this inbox never emits a cursor. */
export async function listHumanSteps(context: ProjectContext, input: HumanStepListInput): Promise<HumanStepList> {
  const step = (await ownerStep(context, input))?.view;
  const projectId = context.projectId;
  if (!step?.instructions) return { projectId, items: [] };
  const {
    stepId,
    state,
    recipe,
    instructions: { goal },
    createdAt,
    nextCheckAt,
  } = step;
  return {
    projectId,
    items: [
      { stepId, projectId, state, recipe, goal, waitingCount: 1, createdAt, ...(nextCheckAt && { nextCheckAt }) },
    ],
  };
}
