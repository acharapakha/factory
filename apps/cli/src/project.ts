import { PROGRAM } from "@acharapakha/factory-contracts/words";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";

/** The ID of a request for a project, as this program makes it. */
export const REQUEST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (given: unknown): given is string | undefined =>
  given === undefined || (typeof given === "string" && REQUEST_ID.test(given));

/** What is done with whole projects. Each further action is a case here, once the server offers it. */
export function projectVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "project",
    summary:
      "List or control projects with project list, project stop <name>, project start <name> or project add <owner>/<repository> --team <Linear team> [--name <name>]. Add --request-id <id> only to repeat a request whose outcome was pending or unknown.",
    options: { team: { type: "string" }, name: { type: "string" }, "request-id": { type: "string" } },
    async run({ args, project, options: { team, name, "request-id": requestId } }) {
      const [action, ...rest] = args;
      if (action === "list" && !rest.length && [team, name, requestId].every((given) => given === undefined))
        return commands.projects();
      const [repository] = rest;
      if (
        (action === "start" || action === "stop") &&
        rest.length === 1 &&
        repository &&
        [team, name, requestId].every((given) => given === undefined)
      )
        return commands.controlProject(action, repository, project);
      if (action === "add" && repository && rest.length === 1 && typeof team === "string" && isId(requestId))
        return commands.addProject({
          repository,
          linearTeam: team,
          ...(typeof name === "string" && { name }),
          requestId,
        });
      return {
        status: "usage",
        message: `use ${PROGRAM} project list, project stop|start <name>, or project add <owner>/<repository> --team <Linear team> [--name <name>] [--request-id <id>]`,
      };
    },
  };
}
