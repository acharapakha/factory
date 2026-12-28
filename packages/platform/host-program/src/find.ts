import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** Whether the file can be started and nobody but this user and the system can change it. */
function trusted(path: string): boolean {
  const info = statSync(path, { throwIfNoEntry: false });
  return (
    !!info?.isFile() &&
    (info.uid === 0 || info.uid === process.getuid?.()) &&
    (info.mode & 0o022) === 0 &&
    (info.mode & 0o111) !== 0
  );
}

/** The path that the user set for a program, or else the first one in PATH that others can't change. */
export function findProgram(name: string, env: Readonly<Record<string, string | undefined>>): string | undefined {
  const chosen = env[`FACTORY_${name.toUpperCase()}_PROGRAM`]?.trim();
  if (chosen) return isAbsolute(chosen) ? chosen : undefined;
  const paths = (env.PATH ?? "").split(":").map((folder) => join(folder, name));
  return paths.find((path) => isAbsolute(path) && trusted(path));
}
