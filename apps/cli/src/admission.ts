import { randomUUID } from "node:crypto";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import type { createCommands } from "./commands.ts";
import { versionLine } from "./commands.ts";
import type { Verb } from "./index.ts";

const MAX_OPEN = 2_147_483_647;

export function admissionVerb(commands: ReturnType<typeof createCommands>): Verb {
  const usage = {
    status: "usage",
    message: `use ${PROGRAM} admission [status], admission drain|abort [--command-id <id>], admission auto --max-open <number> [--command-id <id>] or admission manual [--max-open <number>] [--command-id <id>]`,
  } as const;

  const unavailable = (project: string) =>
    `Current admission state is unavailable. Check it with ${commandLine(project, "admission", "status")}.`;

  const setMode = async (
    project: string | undefined,
    commandId: string,
    input: { mode: "auto" | "manual"; maxOpen: number },
    json: boolean,
    show: (lines: readonly string[]) => void,
  ) => {
    const outcome = await commands.submit({
      commandId,
      project,
      operation: "SetAdmission",
      input,
      send: (client, commandId, payload, call) =>
        client.setAdmission({ commandId, schemaId: "urn:factory:intake:SetAdmission:1", payload }, call),
    });
    if (outcome.status !== "applied") return outcome;
    // A replay's receipt describes the original command, so read the state again.
    const current = await commands.read(outcome.project, ["GetAdmission"], async ({ client }, call) => {
      const data = await client.getAdmission(call);
      const { draining, mode, maxOpen, activeItemIds } = data;
      const abort = commandLine(outcome.project, "admission", "abort");
      let gate = "Admission is open.";
      if (draining)
        gate =
          input.mode === "auto"
            ? `New starts are closed by a drain: nothing starts until you run ${abort}`
            : "New starts are closed.";
      const text = `Mode: ${mode}. Open items: ${activeItemIds.length} of ${maxOpen}. ${gate}`;
      return { status: "ok", data, text };
    });
    const result = `This command set the mode to ${input.mode} with a limit of ${input.maxOpen}.`;
    const state = current.status === "ok" ? current.text : unavailable(outcome.project);
    if (json) show([result, state]);
    return { ...outcome, note: `${result} ${state}` };
  };

  return {
    name: "admission",
    summary:
      "Show open items (status), start ready tickets automatically (auto) or not (manual), close new starts (drain) or reopen them (abort). In both modes --max-open counts tickets in delivery too. All projects share the agent places of the machine. Existing work continues.",
    options: { "command-id": { type: "string" }, "max-open": { type: "string" } },
    async run({ args, options, project, show }) {
      const [action = "status"] = args;
      const id = options["command-id"];
      const limit = options["max-open"];
      const json = options.json === true;
      if (args.length > 1 || (id !== undefined && typeof id !== "string")) return usage;

      if (action === "auto" || (action === "manual" && limit !== undefined)) {
        // Digits only: Number() would also take 1.5, 1e3 and an empty value.
        if (typeof limit !== "string" || !/^[0-9]+$/.test(limit)) return usage;
        const maxOpen = Number(limit);
        if (maxOpen < 1 || maxOpen > MAX_OPEN) return usage;
        return setMode(project, id ?? randomUUID(), { mode: action, maxOpen }, json, show);
      }
      if (limit !== undefined) return usage;

      // The command always carries the limit, so send back the one that the server has.
      if (action === "manual")
        return commands.read(project, ["GetAdmission", "SetAdmission"], async (scope, call) => {
          const { maxOpen } = await scope.client.getAdmission(call);
          return setMode(scope.project, id ?? randomUUID(), { mode: "manual", maxOpen }, json, show);
        });

      if (action === "status" && id === undefined)
        return commands.read(project, ["GetAdmission"], async ({ client, version }, call) => {
          const notice = await version();
          const data = { ...(await client.getAdmission(call)), ...(notice?.choice && { newVersion: notice }) };
          const { draining, mode, maxOpen, activeItemIds } = data;
          const state = draining
            ? "Draining. New starts are closed."
            : notice?.choice === "once-idle"
              ? ""
              : "Admission is open.";
          const text = [state, `Mode: ${mode}. Open items: ${activeItemIds.length} of ${maxOpen}.`, ...activeItemIds];
          if (notice?.choice) text.push(versionLine(notice));
          return { status: "ok", data, text: text.filter(Boolean).join("\n") };
        });
      if (action !== "drain" && action !== "abort") return usage;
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
      const state = current.status === "ok" ? current.text : unavailable(outcome.project);
      if (json) show([result, state]);
      return { ...outcome, note: `${result} ${state}` };
    },
  };
}
