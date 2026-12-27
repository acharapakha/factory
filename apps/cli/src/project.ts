import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { PROGRAM } from "./program.ts";

/** What is done with whole projects. Each further action is a case here, once the server offers it. */
export function projectVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "project",
    summary: "List the projects that this login opens: project list.",
    async run({ args }) {
      const [action, ...rest] = args;
      if (action === "list" && !rest.length) return commands.projects();
      return { status: "usage", message: `use ${PROGRAM} project list` };
    },
  };
}
