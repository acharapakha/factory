// Run in the candidate checkout while the installed factory still runs.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { databaseEnv, places, prerequisites } from "./factory.ts";
import { selected } from "./maintenance.ts";

try {
  if (process.argv.length !== 2) throw new Error("Usage: node deploy/local/check.ts");
  const { at, env } = selected(places(), process.env);
  const { stack } = await prerequisites(at, env, "update");
  const migrate = join(import.meta.dirname, "../../apps/migrate/src/main.ts");
  const result = spawnSync(process.execPath, [migrate, "check"], {
    env: databaseEnv(at, stack),
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Update check stopped.");
  process.exitCode = 1;
}
