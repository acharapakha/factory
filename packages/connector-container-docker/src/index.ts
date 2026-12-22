import type { ContainerRuntimeHealth } from "@acharapakha/factory-ports/container-runtime";
import { healthCheck } from "./health.ts";
import { type ExecStreamOptions, execStreams } from "./stream.ts";
import { client, type DockerEngineOptions, type Outcome, resolveSocket, transportFailure } from "./transport.ts";

export type { ExecStreamOptions } from "./stream.ts";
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
  async function connect() {
    const socket = await resolveSocket(options).catch(transportFailure);
    if (!socket.ok) return socket;
    return { ok: true, value: client(options, socket.value) } as const;
  }
  async function health(): Promise<ContainerRuntimeHealth> {
    const connection = await connect();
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
    return stream(connect, exec);
  }
  return { health, execStream };
}
