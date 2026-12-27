import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { PROGRAM } from "./program.ts";

/** What is done with whole projects. Each further action is a case here, once the server offers it. */
export function projectVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "project",
    summary:
      "List the projects that this login opens, or ask for one more: project list, project add <owner>/<repository> --team <Linear team> [--name <name>].",
    options: { team: { type: "string" }, name: { type: "string" } },
    async run({ args, options: { team, name } }) {
      const [action, ...rest] = args;
      if (action === "list" && !rest.length && team === undefined && name === undefined) return commands.projects();
      const [repository] = rest;
      if (action === "add" && repository && rest.length === 1 && typeof team === "string")
        return commands.addProject({ repository, linearTeam: team, ...(typeof name === "string" && { name }) });
      return {
        status: "usage",
        message: `use ${PROGRAM} project list, or project add <owner>/<repository> --team <Linear team>`,
      };
    },
  };
}
