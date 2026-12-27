import { validateAdmission, validateDrainAdmission, validateSetAdmission } from "@acharapakha/factory-contracts";
import { changeAdmission, readAdmission } from "@acharapakha/factory-platform-db";
import { commandRequest, open, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export function admissionBindings(db: Repositories, servingBuild: string): readonly Binding[] {
  const change = (operation: string, valid: (payload: unknown) => payload is object): Binding => [
    operation,
    async (caller, input, { projectId }, _stepUp, check, _cleanResult, checkLogin) => {
      const context = await openForOwner(db, caller, projectId);
      if (!context) return undefined;
      const command = readCommand(input);
      // The store makes the change unconditionally. Never silently ignore a caller's precondition.
      if (command.expectedRevision !== undefined) throw new OperationProblem("invalid_request");
      await check?.();
      const { payload } = command;
      if (!valid(payload)) throw new Error("Invalid command");
      // The scan takes a moment. A login that ended meanwhile changes nothing.
      await checkLogin?.();
      const request = commandRequest(operation, context.projectId, command, { ...payload }, servingBuild);
      return storeCommand(
        changeAdmission(context, request, {
          projectId: context.projectId,
          kind: "admission",
          id: context.projectId,
          schemaId: "urn:factory:intake:Admission:1",
          labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
          provenanceRef: command.commandId,
        }),
      );
    },
  ];
  return [
    [
      "GetAdmission",
      async (caller, _input, { projectId }) => {
        const context = await open(db, caller, projectId);
        if (!context) return undefined;
        const admission = { projectId: context.projectId, ...(await readAdmission(context)) };
        if (!validateAdmission(admission)) throw new Error("Invalid admission");
        return admission;
      },
    ],
    change("DrainAdmission", validateDrainAdmission),
    change("SetAdmission", validateSetAdmission),
  ];
}
