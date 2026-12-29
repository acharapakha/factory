import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";

type Run = (file: string, args: readonly string[], env: NodeJS.ProcessEnv, quiet?: boolean) => Promise<number>;

export async function natsSmoke(args: readonly string[], inherited: NodeJS.ProcessEnv, here: string, run: Run) {
  const name = `nats-test-${randomBytes(8).toString("hex")}`;
  const env = { ...inherited, COMPOSE_PROJECT_NAME: name, NATS_PORT: "0" };
  const compose = ["compose", "-f", join(here, "compose.yaml")];
  const initial = await run(
    "docker",
    [
      ...compose,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "sh",
      "nats",
      "-ec",
      "mkdir -p /data/jetstream; touch /data/legacy",
    ],
    env,
  );
  if (initial === 0) return run("bash", [join(here, "test/nats-smoke.sh"), name, ...args], env);
  await run("docker", [...compose, "logs", "--no-color", "--tail", "100"], env);
  if (args[0] === "--stack") await run("pnpm", ["stack:reset"], env, true);
  else {
    rmSync(join(here, ".runtime", name), { recursive: true, force: true });
    await run("docker", [...compose, "down", "--volumes", "--remove-orphans"], env, true);
  }
  return initial;
}

if (import.meta.main) {
  const here = import.meta.dirname;
  const cwd = resolve(here, "../..");
  void natsSmoke(
    process.argv.slice(2),
    process.env,
    here,
    (file, args, env, quiet) =>
      new Promise((resolveStatus) => {
        const child = spawn(file, args, { cwd, env, stdio: quiet ? "ignore" : "inherit" });
        child.on("error", () => {});
        child.on("close", (status) => resolveStatus(status ?? 1));
      }),
  ).then((status) => {
    process.exitCode = status;
  });
}
