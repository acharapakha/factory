import { validateHumanStepListInput, validateId } from "@acharapakha/factory-contracts";
import { getHumanStep, listHumanSteps } from "@acharapakha/factory-features/human-desk/api";
import { openForOwner, type Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export function stepBindings(db: Repositories): readonly Binding[] {
  return [
    [
      "ListHumanSteps",
      async (caller, input, { projectId }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateHumanStepListInput(input)) return undefined;
        if (input.cursor) throw new OperationProblem("cursor_expired");
        return listHumanSteps(context, input);
      },
    ],
    [
      "GetHumanStep",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        return context && validateId(id) ? (await getHumanStep(context, id))?.view : undefined;
      },
    ],
    [
      "GetHumanStepDetails",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        return context && validateId(id) ? getHumanStep(context, id) : undefined;
      },
    ],
  ];
}
