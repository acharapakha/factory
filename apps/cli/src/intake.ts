import { randomUUID } from "node:crypto";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { PROGRAM } from "./program.ts";
import { ID } from "./receipt-store.ts";

export function startVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "start",
    summary: "Start work on <ticket>.",
    options: { "work-type": { type: "string" }, "command-id": { type: "string" } },
    async run({ args, options, project }) {
      const [ticketRef] = args;
      const commandId = options["command-id"] ?? randomUUID();
      const workType = options["work-type"];
      if (args.length !== 1 || !ticketRef?.trim() || typeof commandId !== "string" || !ID.test(commandId)) {
        return {
          status: "usage",
          message: `use ${PROGRAM} start <ticket> [--work-type <type>] [--command-id <id>]`,
        };
      }
      const outcome = await commands.submit({
        commandId,
        project,
        operation: "SubmitIntake",
        input: { ticketRef, ...(typeof workType === "string" && { workType }) },
        send: (client, id, payload, call) =>
          client.submitIntake({ commandId: id, schemaId: "urn:factory:intake:SubmitIntake:1", payload }, call),
      });
      if (outcome.status !== "applied" || outcome.result.kind !== "running_item") return outcome;
      return {
        ...outcome,
        note: `This ticket is already at work as item ${outcome.result.id}. Nothing new was started.`,
      };
    },
  };
}
