import { randomUUID } from "node:crypto";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { commandLine, PROGRAM } from "./program.ts";

export function admissionVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "admission",
    summary: "Show open items (status), close new starts (drain) or reopen them (abort). Existing work continues.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project }) {
      const [action = "status"] = args;
      const id = options["command-id"];
      if (args.length <= 1 && action === "status" && id === undefined)
        return commands.read(project, ["GetAdmission"], async ({ client }, call) => {
          const data = await client.getAdmission(call);
          const { draining, mode, maxOpen, activeItemIds } = data;
          const state = draining ? "Draining. New starts are closed." : "Admission is open.";
          const text = [state, `Mode: ${mode}. Open items: ${activeItemIds.length} of ${maxOpen}.`, ...activeItemIds];
          return { status: "ok", data, text: text.join("\n") };
        });
      if (
        args.length !== 1 ||
        (action !== "drain" && action !== "abort") ||
        (id !== undefined && typeof id !== "string")
      )
        return {
          status: "usage",
          message: `use ${PROGRAM} admission [status] or admission drain|abort [--command-id <id>]`,
        };
      const draining = action === "drain";
      const outcome = await commands.submit({
        commandId: id ?? randomUUID(),
        project,
        operation: "DrainAdmission",
        input: { draining },
        send: (client, commandId, payload, call) =>
          client.drainAdmission({ commandId, schemaId: "urn:factory:intake:DrainAdmission:1", payload }, call),
      });
      if (outcome.status !== "applied") return outcome;
      const result = draining ? "Closed new starts." : "Reopened admission.";
      return {
        ...outcome,
        note: `${result} Check the current state with ${commandLine(project, "admission", "status")}.`,
      };
    },
  };
}
