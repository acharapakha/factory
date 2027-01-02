import { formats, validateProjectId } from "@acharapakha/factory-contracts";
import { type PlaceWish, readPlace } from "@acharapakha/factory-features/projects/api";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { changeOptions, runChange } from "./project-change.ts";
import { type Env, openProjectDatabase, ownerLogin, projectFileReader, SetupProblem } from "./project-operator.ts";

const macOptions = "[--readable <path>]... [--install|--build|--test <command>]...";
export const placeUsage = `project place <project UUID> [sandbox|mac ${macOptions}] [--command-id <id>] [--yes <digest>]`;
const words = { sandbox: "in the sandbox", machine: "directly on this Mac" } as const;

/** The folders and commands that the owner names. None named means those of the project file. */
function accessOptions(args: readonly string[]): Pick<PlaceWish, "readable" | "commands"> | undefined {
  const readable: string[] = [];
  const commands: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const [option, value] = [args[i], args[i + 1]];
    const name = /^--(install|build|test)$/.exec(option ?? "")?.[1];
    if (!value) return undefined;
    if (option === "--readable") readable.push(value);
    else if (name && !(name in commands)) commands[name] = value;
    else return undefined;
  }
  return { ...(readable.length && { readable }), ...(Object.keys(commands).length && { commands }) };
}

/**
 * Where the agents of a project's new tickets work, and the owner's way to move them. Without a place it only reads.
 * A move goes through the owner's confirmation of the project change.
 */
export async function placeCommand(input: readonly string[], env: Env, platform: NodeJS.Platform = process.platform) {
  const { args, commandId, yes } = changeOptions(input);
  const [projectId, choice, ...rest] = args;
  const place = choice === "mac" ? "machine" : choice === "sandbox" ? "sandbox" : undefined;
  const access = accessOptions(rest);
  if (!validateProjectId(projectId) || !formats.uuid(projectId) || (choice && !place) || !access)
    throw new SetupProblem(`Use ${placeUsage}.`);
  if (place) return runChange({ operation: "run_place", projectId, commandId, place, ...access }, env, yes, platform);

  const owner = await ownerLogin(env);
  await using closing = new AsyncDisposableStack();
  const { service } = await openProjectDatabase(env, closing);
  const db = openRepositories(service);
  closing.defer(() => db.close().catch(() => {}));
  const found = await readPlace(db, owner, projectId);
  const file = await projectFileReader(env)().catch(() => undefined);
  const environment = file?.project.projectId === projectId ? file.environment : undefined;
  const lines = [`New tickets of ${projectId} work ${words[found.place]}.`];
  if (found.chosen && found.file !== found.place)
    lines.push(`That is your last choice. The project file says ${words[found.file]}, and your choice holds.`);
  else if (found.chosen) lines.push("That is your last choice.");
  const own = found.chosen?.place === "machine" ? found.chosen : undefined;
  const { readable = [], commands = {} } = own ?? environment ?? {};
  const given = Object.entries(commands).map(([name, command]) => `${name}: ${JSON.stringify(command)}`);
  const folders = readable.map((path) => JSON.stringify(path)).join(", ") || "nothing else you named";
  lines.push(
    own ? "You confirmed this for work on this Mac:" : "The project file says this for work on this Mac:",
    `Commands may also read ${folders}.`,
    given.length ? `The project's commands are ${given.join("; ")}.` : "There are no project commands.",
    `Change it with ${placeUsage}.`,
  );
  return lines.join("\n");
}
