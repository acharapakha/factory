import { StartError } from "./database.ts";
import { startHttp } from "./http.ts";
import { openItems } from "./items.ts";
import { clientAuth } from "./logins.ts";
import { mcpSettings, startMcp } from "./mcp.ts";
import { linearTracker, type OpenTracker } from "./project-source.ts";
import { startRunnerAnswers } from "./runner.ts";
import { openChecks } from "./scan.ts";
import { approvalNeedsCode, programsMayApprove } from "./switches.ts";

/** The outside world of the service. A test on this machine brings its own tickets. */
export interface Outside {
  readonly tracker: OpenTracker;
}

/** Runs the service until a shutdown signal. */
export async function serve(env: NodeJS.ProcessEnv, outside: Outside = { tracker: linearTracker(env) }) {
  const host = env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = env.FACTORY_API_PORT ?? "8080";
  if (!host.trim()) throw new StartError("FACTORY_API_HOST must name a host");
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new StartError("FACTORY_API_PORT is not a port");

  const approvalCode = await approvalNeedsCode(env, host);
  const passthrough = programsMayApprove(env, approvalCode);
  const items = await openItems(env, outside.tracker, { approvalCode, passthrough });
  const checks = items && (await openChecks(env));
  const server = await startHttp(
    {
      host,
      port: Number(port),
      clientAuth,
      ...(items && { visibleProjects: items.visibleProjects }),
      ...(checks && { checks }),
    },
    items?.bindings ?? [],
  );
  // Agents and the runner get an answer only once everything before works.
  const mcp = await mcpSettings(env);
  const mcpChecks = mcp && (items ? checks : await openChecks(env));
  const tools = mcp && mcpChecks ? await startMcp(mcp, mcpChecks) : undefined;
  const answers = await startRunnerAnswers(env);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  const boundHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => items?.close().catch(() => {}));
    tools?.close().catch(() => {});
    answers?.close().catch(() => {});
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 500).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdout.write(`Listening on http://${boundHost}:${address.port}\n`);
}
