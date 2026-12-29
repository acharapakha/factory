import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { places } from "../deploy/local/factory.ts";
import { freePorts } from "../deploy/local/test/free-ports.ts";

/** An empty home, and variables that keep the local stack apart from every other one. */
export async function emptyHome(
  register: (clean: () => void) => void = (clean) => {
    process.once("exit", clean);
  },
  portsFor = freePorts,
) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "first-ticket-")));
  // At the end of the process, because a hook would come before the ones that stop the stack and the programs.
  register(() => rmSync(user, { recursive: true, force: true }));
  const names = ["POSTGRES", "TEMPORAL", "TEMPORAL_UI", "NATS", "OTLP_GRPC", "OTLP_HTTP", "JAEGER_UI"];
  // The factory uses four ports from its first one on.
  const first = await portsFor(names.length + 4);
  const ports = Object.fromEntries(names.map((name, index) => [`${name}_PORT`, String(first + index)]));
  const env = {
    ...process.env,
    ...ports,
    HOME: user,
    FACTORY_HOME: join(user, ".factory"),
    // The stand-ins are found first, so no part can start the real programs.
    PATH: `${user}:${process.env.PATH}`,
    COMPOSE_PROJECT_NAME: `first-ticket-${randomBytes(4).toString("hex")}`,
    COMPOSE_ENV_FILES: "/dev/null",
    FACTORY_PORT: String(first + names.length),
    // No board is installed in an empty home, so the live runs would do without one.
    FACTORY_BOARD_APP: join(import.meta.dirname, "stand-in-board"),
  };
  const outside = join(user, "outside");
  mkdirSync(outside);
  return { user, env, outside, at: places(env.FACTORY_HOME) };
}
