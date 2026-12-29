// Run in the candidate checkout while the installed factory still runs.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { databaseEnv, places, prerequisites, type StartSystem } from "./factory.ts";
import { selected } from "./maintenance.ts";

export async function checkCommand(
  args: string[],
  env: NodeJS.ProcessEnv,
  system: StartSystem = {},
  errorOutput = console.error,
) {
  try {
    if (args.length) throw new Error("Usage: node deploy/local/check.ts");
    const selectedStack = selected(places(undefined, env), env, undefined, system.docker);
    const { at } = selectedStack;
    const { stack } = await prerequisites(at, selectedStack.env, "update", undefined, system);
    const migrate = join(import.meta.dirname, "../../apps/migrate/src/main.ts");
    const settings = databaseEnv(at, stack);
    if (system.run) return (await system.run(process.execPath, [migrate, "check"], settings)) === undefined ? 1 : 0;
    const result = spawnSync(process.execPath, [migrate, "check"], {
      env: settings,
      stdio: "inherit",
    });
    return result.status ?? 1;
  } catch (error) {
    errorOutput(error instanceof Error ? error.message : "Update check stopped.");
    return 1;
  }
}
if (import.meta.main) process.exitCode = await checkCommand(process.argv.slice(2), process.env);
