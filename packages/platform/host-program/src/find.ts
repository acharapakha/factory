import { accessSync, constants, existsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** Whether this user can start the file and nobody but this user and the system can change it. */
function trusted(path: string): boolean {
  const info = statSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || (info.uid !== 0 && info.uid !== process.getuid?.()) || (info.mode & 0o022) !== 0) return false;
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Finds a program on PATH for a local prerequisite check. */
export const installed = (env: NodeJS.ProcessEnv, name: string) =>
  (env.PATH ?? "")
    .split(":")
    .map((folder) => join(folder, name))
    .find((path) => isAbsolute(path) && existsSync(path));

/** The path that the user set for a program, or else the first one in PATH that others can't change. */
export function findProgram(name: string, env: Readonly<Record<string, string | undefined>>): string | undefined {
  const chosen = env[`FACTORY_${name.toUpperCase()}_PROGRAM`]?.trim();
  if (chosen) return isAbsolute(chosen) ? chosen : undefined;
  const paths = (env.PATH ?? "").split(":").map((folder) => join(folder, name));
  return paths.find((path) => isAbsolute(path) && trusted(path));
}
