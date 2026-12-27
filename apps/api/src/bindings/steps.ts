import {
  validateHumanReportRequest,
  validateHumanStepListInput,
  validateId,
  validateStepReportPageInput,
} from "@acharapakha/factory-contracts";
import { getHumanStep, listHumanSteps, reportHumanStep } from "@acharapakha/factory-features/human-desk/api";
import { StorageRefusal } from "@acharapakha/factory-platform-db";
import { openForOwner, openForOwnerOrChat, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export function stepBindings(db: Repositories, servingBuild: string): readonly Binding[] {
  return [
    [
      "ListHumanSteps",
      async (caller, input, { projectId }) => {
        const context = await openForOwnerOrChat(db, caller, projectId);
        if (!context || !validateHumanStepListInput(input)) return undefined;
        if (input.cursor) throw new OperationProblem("cursor_expired");
        return listHumanSteps(context, input);
      },
    ],
    [
      "GetHumanStep",
      async (caller, input, { projectId, id }) => {
        const context = await openForOwnerOrChat(db, caller, projectId);
        return context && validateId(id) && validateStepReportPageInput(input)
          ? (await getHumanStep(context, id, input))?.view
          : undefined;
      },
    ],
    [
      "GetHumanStepDetails",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwnerOrChat(db, caller, projectId);
        return context && validateId(id) ? getHumanStep(context, id) : undefined;
      },
    ],
    [
      "HumanReport",
      async (caller, input, { projectId, id }, _stepUp, check) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateId(id)) return undefined;
        const { payload, expectedRevision } = readCommand(input);
        if (!expectedRevision || !validateHumanReportRequest(payload)) throw new OperationProblem("invalid_request");
        await check?.();
        try {
          return (
            (await storeCommand(reportHumanStep(context, id, expectedRevision, payload, servingBuild))) ?? undefined
          );
        } catch (error) {
          if (error instanceof StorageRefusal && error.code === "stale_revision")
            throw new OperationProblem("stale_revision");
          throw error;
        }
      },
    ],
  ];
}
