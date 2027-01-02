import { PROGRAM } from "@acharapakha/factory-contracts/words";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";

/** The ID of a request for a project, as this program makes it. */
export const REQUEST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (given: unknown): given is string | undefined =>
  given === undefined || (typeof given === "string" && REQUEST_ID.test(given));
const text = (given: unknown) => (typeof given === "string" ? given : undefined);
const string = { type: "string" } as const;
const ADD = " <owner>/<repository> --team <team> [--provider <id>]... [--name <name>] [--allowed-host <host>]...";
const fields = ["image", "dockerfile", "devcontainer", "instructions", "tools"];
const steps = ["install", "build", "test"];
const CHANGE =
  "[--team <team>]... [--model <model>] [--effort <effort>] [--pool-model <provider/model/effort>]... [--reset-model-pool] [--work-type <type>] [--image <image> | --dockerfile <path> | --devcontainer <path>] [--tools <description> | --approve-setup <digest>] [--instructions <text>] [--install <command>] [--build <command>] [--test <command>] [--environment <JSON> | --remove-environment]";

/** What is done with whole projects. Each further action is a case here, once the server offers it. */
export function projectVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "project",
    summary: `List or control projects with project list, project models <name>, project stop <name>, project start <name>, project change <name> ${CHANGE} or project add${ADD}. The runner checks a saved environment when it starts. --tools alone keeps the base, manual instructions and commands and requests a setup build. Review it in project list before --approve-setup. Other environment options replace the whole environment. Use "Tracker: Team" to search one tracker, or "The folder of tickets: Notes" to use the Notes folder. Add --request-id <id> only to repeat a request to add a project whose outcome was pending or unknown.`,
    options: {
      team: { type: "string", multiple: true },
      provider: { type: "string", multiple: true },
      name: string,
      "request-id": string,
      model: string,
      effort: string,
      "pool-model": { type: "string", multiple: true },
      "reset-model-pool": { type: "boolean" },
      "work-type": string,
      ...Object.fromEntries([...fields, ...steps, "environment"].map((key) => [key, string])),
      "approve-setup": string,
      "remove-environment": { type: "boolean" },
      "allowed-host": { type: "string", multiple: true },
      passthrough: { type: "boolean" },
    },
    async run({ args, project, options }) {
      const [action, target, ...rest] = args;
      const everywhere = ["json", "help", "project"];
      const given = Object.keys(options).filter((name) => !everywhere.includes(name));
      const only = (...names: string[]) => !rest.length && given.every((name) => names.includes(name));
      const teams = Array.isArray(options.team) ? options.team.map(String) : [];
      const requestId = options["request-id"];
      if (action === "list" && !target && only()) return commands.projects();
      if (action === "models" && target && only()) return commands.projectModels(target, project);
      if ((action === "start" || action === "stop") && target && only())
        return commands.controlProject(action, target, project);
      if (action === "change" && target && (options["allowed-host"] || options.passthrough !== undefined))
        return {
          status: "refused",
          code: "owner_file_only",
          sentence:
            "The owner changes allowedHosts or passthrough in the project's file on the factory's computer. A list of hosts counts only with `internet: listed` there. Host changes apply when the project is stopped and started again, and passthrough changes apply at the next factory start.",
        };
      if (
        action === "change" &&
        target &&
        given.length &&
        only(
          "team",
          "model",
          "effort",
          "pool-model",
          "reset-model-pool",
          "work-type",
          ...fields,
          ...steps,
          "environment",
          "remove-environment",
          "approve-setup",
        )
      ) {
        const supplied = (names: string[]) =>
          Object.fromEntries(names.filter((key) => given.includes(key)).map((key) => [key, options[key]]));
        const scripts = supplied(steps);
        const values = { ...supplied(fields), ...(Object.keys(scripts).length && { commands: scripts }) };
        const replacements = [
          ...(Object.keys(values).length ? [JSON.stringify(values)] : []),
          ...(options.environment !== undefined ? [String(options.environment)] : []),
          ...(options["remove-environment"] ? ["null"] : []),
        ];
        if (replacements.length + Number(options["approve-setup"] !== undefined) > 1)
          return {
            status: "usage",
            message: "Use environment options, --environment, --approve-setup or --remove-environment separately.",
          };
        const [environment] = replacements;
        const [model, effort, workType] = [text(options.model), text(options.effort), text(options["work-type"])];
        const pool = options["pool-model"];
        const reset = Boolean(options["reset-model-pool"]);
        if ((pool || reset) && given.length !== 1)
          return {
            status: "usage",
            message: "Use --pool-model or --reset-model-pool separately from other changes.",
          };
        const selection = Array.isArray(pool) ? pool.map((entry) => String(entry).split("/")) : [];
        if (selection.some((parts) => parts.length !== 3 || parts.some((part) => !part)))
          return { status: "usage", message: "Use --pool-model provider/model/effort for each model." };
        return commands.changeProject(
          target,
          project,
          {
            ...(environment !== undefined && { environment }),
            ...(teams.length && { linearTeams: teams }),
            ...(model !== undefined && { model }),
            ...(effort !== undefined && { effort }),
            ...(reset && { modelSelection: null }),
            ...(selection.length && {
              modelSelection: selection.map(([provider = "", model = "", effort = ""]) => ({
                provider,
                model,
                effort,
              })),
            }),
            ...(workType !== undefined && { workType }),
          },
          text(options["approve-setup"]),
        );
      }
      const [linearTeam] = teams;
      if (
        action === "add" &&
        target &&
        linearTeam &&
        teams.length === 1 &&
        isId(requestId) &&
        only("team", "provider", "name", "request-id", "allowed-host")
      ) {
        const name = text(options.name);
        const providers = Array.isArray(options.provider) ? options.provider.map(String) : undefined;
        const hosts = options["allowed-host"];
        return commands.addProject({
          ...(Array.isArray(hosts) && { allowedHosts: hosts.map(String) }),
          repository: target,
          linearTeam,
          ...(providers && { providers }),
          ...(name !== undefined && { name }),
          requestId,
        });
      }
      return {
        status: "usage",
        message: `use ${PROGRAM} project list, project models <name>, project stop|start <name>, project change <name> ${CHANGE}, or project add${ADD} [--request-id <id>]`,
      };
    },
  };
}
