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
const CHANGE = "[--team <team>]... [--model <model>] [--effort <effort>] [--work-type <type>]";

/** What is done with whole projects. Each further action is a case here, once the server offers it. */
export function projectVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "project",
    summary: `List or control projects with project list, project stop <name>, project start <name>, project change <name> ${CHANGE} or project add${ADD}. Use "Tracker: Team" to search one tracker, or "The folder of tickets: Notes" to use the Notes folder. Add --request-id <id> only to repeat a request to add a project whose outcome was pending or unknown.`,
    options: {
      team: { type: "string", multiple: true },
      provider: { type: "string", multiple: true },
      name: string,
      "request-id": string,
      model: string,
      effort: string,
      "work-type": string,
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
      if ((action === "start" || action === "stop") && target && only())
        return commands.controlProject(action, target, project);
      if (action === "change" && target && (options["allowed-host"] || options.passthrough !== undefined))
        return {
          status: "refused",
          code: "owner_file_only",
          sentence:
            "The owner changes allowedHosts or passthrough in the project's file on the factory's computer. Host changes apply to new sandboxes. Passthrough changes apply at the next factory start.",
        };
      if (action === "change" && target && given.length && only("team", "model", "effort", "work-type")) {
        const [model, effort, workType] = [text(options.model), text(options.effort), text(options["work-type"])];
        return commands.changeProject(target, project, {
          ...(teams.length && { linearTeams: teams }),
          ...(model !== undefined && { model }),
          ...(effort !== undefined && { effort }),
          ...(workType !== undefined && { workType }),
        });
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
        message: `use ${PROGRAM} project list, project stop|start <name>, project change <name> ${CHANGE}, or project add${ADD} [--request-id <id>]`,
      };
    },
  };
}
