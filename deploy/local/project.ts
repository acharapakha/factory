import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  addresses,
  compose,
  databaseEnv,
  folderProblem,
  INSTANCE_ID,
  PLAIN,
  type Places,
  pick,
  readStack,
  sandboxImage,
} from "./factory.ts";

/** The operator needs the database even while the services are stopped or a project file is missing. */
export async function runProject(
  args: readonly string[],
  at: Places,
  env: NodeJS.ProcessEnv,
  program = join(import.meta.dirname, "../../apps/api/src/main.ts"),
) {
  if (args.length !== 1 || (args[0] !== "inventory" && args[0] !== "idle"))
    throw new Error("Use: factory.ts project inventory or factory.ts project idle");
  const problem = folderProblem(at.home);
  if (problem) throw new Error(problem);
  const { FACTORY_TOKEN, ...stackEnv } = env;
  if (!FACTORY_TOKEN) throw new Error("Set FACTORY_TOKEN to the owner's terminal login.");
  const config = await compose(stackEnv, "config", "--format", "json");
  if (!config) throw new Error("Could not read the local stack's settings.");
  const stack = readStack(config);
  const { image } = await sandboxImage(stackEnv);
  const result = spawnSync(process.execPath, [program, "project", ...args], {
    stdio: "inherit",
    env: {
      ...pick(env, PLAIN),
      ...databaseEnv(at, stack),
      TEMPORAL_ADDRESS: `127.0.0.1:${stack.temporalPort}`,
      FACTORY_INSTANCE_ID: INSTANCE_ID,
      FACTORY_HOST_ID: addresses(env).host,
      FACTORY_SANDBOX_IMAGE: image,
      FACTORY_DATA_ROOT: at.data,
      FACTORY_LOGIN_ROOT: at.logins,
      FACTORY_TOKEN,
    },
  });
  return result.status ?? 1;
}
