// An update runs this in the new version's checkout while the factory still runs. It fetches the images that are missing.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pick } from "./command.ts";
import { databaseEnv, PROXY_IMAGE, places, prerequisites, type StartSystem } from "./factory.ts";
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
    const { env: chosen } = selectedStack;
    for (const pull of [
      ["compose", "pull", "--quiet", "--policy", "missing"],
      ["pull", "--quiet", PROXY_IMAGE],
    ]) {
      const pulled = system.run
        ? (await system.run("docker", pull, pick(chosen, Object.keys(chosen)))) !== undefined
        : spawnSync("docker", pull, { cwd: import.meta.dirname, env: chosen, stdio: ["ignore", "ignore", "inherit"] })
            .status === 0;
      if (!pulled) throw new Error(`An image can't be fetched: docker ${pull.join(" ")}`);
    }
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
