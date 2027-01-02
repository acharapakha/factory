import { formats, validateProjectId } from "@acharapakha/factory-contracts";
import { readPlace } from "@acharapakha/factory-features/projects/api";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { changeOptions, runChange } from "./project-change.ts";
import { type Env, openProjectDatabase, ownerLogin, projectFileReader, SetupProblem } from "./project-operator.ts";

export const placeUsage = "project place <project UUID> [sandbox|mac] [--command-id <id>] [--yes <digest>]";
const words = { sandbox: "in the sandbox", machine: "directly on this Mac" } as const;

/**
 * Where the agents of a project's new tickets work, and the owner's way to move them. Without a place it only reads.
 * A move goes through the owner's confirmation of the project change.
 */
export async function placeCommand(input: readonly string[], env: Env, platform: NodeJS.Platform = process.platform) {
  const { args, commandId, yes } = changeOptions(input);
  const [projectId, choice] = args;
  const place = choice === "mac" ? "machine" : choice === "sandbox" ? "sandbox" : undefined;
  if (!validateProjectId(projectId) || !formats.uuid(projectId) || args.length > 2 || (choice && !place))
    throw new SetupProblem(`Use ${placeUsage}.`);
  if (place) return runChange({ operation: "run_place", projectId, commandId, place }, env, yes, platform);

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
  const readable = environment?.readable?.join(", ");
  lines.push(`On this Mac their commands may also read ${readable || "nothing else you named"}.`);
  const commands = Object.entries(environment?.commands ?? {}).map(([name, command]) => `${name}: ${command}`);
  lines.push(
    commands.length
      ? `The project file gives these commands: ${commands.join("; ")}.`
      : "The project file gives no commands.",
  );
  lines.push(`Change it with ${placeUsage.replace("[sandbox|mac]", found.place === "machine" ? "sandbox" : "mac")}.`);
  return lines.join("\n");
}
