import {
  type HandoffSearch,
  validateHandoffSearch,
  validateItemId,
  validateRemoveHandoff,
} from "@acharapakha/factory-contracts";
import { findHandoffs } from "@acharapakha/factory-features/session/api";
import { removeHandoff } from "@acharapakha/factory-platform-db";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { runPrices } from "./spend.ts";

/** Handoffs are private text of agents, so only the verified owner reads, searches and removes them. */
export function handoffBindings(db: Repositories, servingBuild = "api"): readonly Binding[] {
  return [
    [
      "ListHandoffs",
      async (caller, input, { projectId }) => {
        const search: HandoffSearch | undefined = validateHandoffSearch(input) ? input : undefined;
        if (!search) throw new OperationProblem("invalid_request");
        const context = await openForOwner(db, caller, projectId);
        return context && findHandoffs(context, search, runPrices.models);
      },
    ],
    [
      "RemoveHandoff",
      async (caller, input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        const command = readCommand(input);
        const { payload, expectedRevision } = command;
        if (!validateRemoveHandoff(payload) || expectedRevision !== undefined)
          throw new OperationProblem("invalid_request");
        return storeCommand(
          removeHandoff(context, commandRequest("RemoveHandoff", id, command, { ...payload }, servingBuild)),
        );
      },
    ],
  ];
}
