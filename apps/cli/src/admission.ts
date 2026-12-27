import { randomUUID } from "node:crypto";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";

export function admissionVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "admission",
    summary: "Show open items (status), close new starts (drain) or reopen them (abort). Existing work continues.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project, show }) {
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
      // A replay's receipt describes the original command, so read the gate again.
      const current = await commands.read(outcome.project, ["GetAdmission"], async ({ client }, call) => {
        const data = await client.getAdmission(call);
        const text = data.draining ? "New starts are closed now." : "Admission is open now.";
        return { status: "ok", data, text };
      });
      const result = draining ? "This command applied a drain." : "This command set admission to open.";
      const state =
        current.status === "ok"
          ? current.text
          : `Current admission state is unavailable. Check it with ${commandLine(outcome.project, "admission", "status")}.`;
      if (options.json === true) show([result, state]);
      return { ...outcome, note: `${result} ${state}` };
    },
  };
}
