import type { ContainerRuntimeHealth } from "@acharapakha/factory-ports/container-runtime";
import { healthCheck } from "./health.ts";
import { type ExecStreamOptions, execStreams } from "./stream.ts";
import { connect, type DockerEngineOptions, type Outcome } from "./transport.ts";

export type { ExecStreamOptions } from "./stream.ts";
export { type DockerProfileOptions, dockerProfile } from "./translate.ts";
export {
  type DockerEngineOptions,
  daemonAnswer,
  type EngineRequest,
  type EngineResponse,
  type EngineTransport,
} from "./transport.ts";

/** Low-level engine operations for the container runtime connector. */
export function dockerEngine(options: DockerEngineOptions = {}) {
  const check = healthCheck(options);
  const stream = execStreams(options.sensitiveValues ?? []);
  async function health(): Promise<ContainerRuntimeHealth> {
    const connection = await connect(options);
    const result = connection.ok ? await check(connection.value) : connection;
    if (result.ok) return result.value;
    const { error } = result;
    const reason =
      error.kind === "unsupported"
        ? error.capability
        : error.kind === "io"
          ? error.message
          : error.kind === "unavailable"
            ? error.reason
            : error.kind;
    return { status: "unavailable", reason };
  }
  async function execStream(exec: ExecStreamOptions): Promise<Outcome<number>> {
    return stream(() => connect(options), exec);
  }
  return { health, execStream };
}
