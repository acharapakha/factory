import { acceptMissingReason } from "./reason-text.ts";

/** How the program is started from the repository's folder. Every text that names a command takes it from here. */
export const PROGRAM = "node apps/cli/src/main.ts";

/** A command that works as printed. The project is named when the caller had to name it. */
export const commandLine = (project: string | undefined, ...words: readonly string[]): string =>
  [PROGRAM, ...(project === undefined ? [] : ["--project", project]), ...words].join(" ");

export const missingWorkflowCommand = (project: string, item: string, revision: string) =>
  commandLine(project, "cancel", item, `"${acceptMissingReason(item)}"`, "--revision", revision);
