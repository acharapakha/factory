import {
  type CommandReceipt,
  type ProblemCode,
  validateId,
  validateSubmitIntake,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { buildWorkItemStart, chooseWorkType, readTicket } from "@acharapakha/factory-features/intake/api";
import { declineCommand, type ProjectContext, replayCommand, submitIntake } from "@acharapakha/factory-platform-db";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export interface IntakeSource {
  /** Reads this project's tracker, and no other. */
  readonly reader: Parameters<typeof readTicket>[0];
  readonly project: Parameters<typeof buildWorkItemStart>[0];
  /** The project's own work type. */
  readonly workType: WorkTypePackEntry;
  /** Every shipped work type. */
  readonly workTypes: readonly WorkTypePackEntry[];
  /** Of the setup that all this comes from. A start is refused if the project got another one meanwhile. */
  readonly setupDigest?: string;
}
interface Options {
  readonly db: Repositories;
  readonly servingBuild: string;
  /** What was set up for this project, or undefined while nothing is. */
  readonly source: (context: ProjectContext) => Promise<IntakeSource | undefined>;
}

/** The tracker gave no answer about the ticket. Storing that would refuse this command for good. */
const NO_ANSWER = ["rate_limited", "timeout", "unavailable", "ambiguous_uncertain"];

/** A refusal's reason may carry words after its code. The receipt has room for the code, or for the open item's ID. */
function refusal(reason: string, code: ProblemCode = "invalid_request"): NonNullable<CommandReceipt["decline"]> {
  const [short] = reason.split(":");
  const recoveryRef = [reason, short].find(validateId);
  return { code, recovery: recoveryRef === undefined ? { variant: "none" } : { variant: "ref", recoveryRef } };
}

/** Starts a ticket. The receipt is stored with the start, and the relay hands the start to the workflow. */
export function intakeBindings({ db, servingBuild, source }: Options): readonly Binding[] {
  return [
    [
      "SubmitIntake",
      async (caller, input, { projectId }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        const command = readCommand(input);
        const { payload } = command;
        if (!validateSubmitIntake(payload)) throw new Error("Invalid command");
        const { ticketRef, workType } = payload;
        const request = commandRequest("SubmitIntake", ticketRef, command, { ...payload }, servingBuild);
        const decline = (reason: string, code?: ProblemCode) =>
          storeCommand(declineCommand(context, request, refusal(reason, code)));

        // A repeat must not depend on the tracker, or on what the ticket says by now.
        const earlier = await storeCommand(replayCommand(context, request).then((receipt) => receipt ?? null));
        if (earlier) return earlier;
        const setup = await source(context);
        if (!setup) return decline("project_not_set_up", "unroutable");
        const { reader, project, setupDigest } = setup;
        const defaultId = typeof project.workType === "string" ? project.workType : project.workType.definition.typeId;
        if (defaultId !== setup.workType.definition.typeId) return decline("invalid_work_type");
        const chosen = chooseWorkType(setup.workType, setup.workTypes, workType);
        if (!chosen.ok) return decline(chosen.error);
        const ticket = await readTicket(reader, project, ticketRef);
        if (!ticket.ok) {
          if (NO_ANSWER.includes(ticket.error)) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
          return decline(ticket.error);
        }
        const { connectorInstanceId, id, identifier, objective, title } = ticket.value;
        const withProjectType = { ...project, workType: setup.workType };
        return storeCommand(
          submitIntake(
            context,
            request,
            {
              connectorInstanceId,
              sourceObjectId: id,
              ticket: { identifier, objective, ...(title !== undefined && { title }) },
              workType: chosen.value.definition.typeId,
              ...(setupDigest === undefined ? {} : { setupDigest }),
            },
            (tryNumber) => buildWorkItemStart(withProjectType, chosen.value, ticket.value, tryNumber),
            refusal,
          ),
        );
      },
    ],
  ];
}
