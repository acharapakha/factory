import { StartError } from "./database.ts";
import { startHttp } from "./http.ts";
import { openItems } from "./items.ts";
import { clientAuth } from "./logins.ts";
import { startMcp } from "./mcp.ts";
import { projectReadiness } from "./readiness.ts";
import { startRunnerAnswers } from "./runner.ts";
import { approvalNeedsCode, criticalPathsNow, programsMayApprove } from "./switches.ts";
import { loadTrackers, type TrackerEntry } from "./trackers.ts";

/** The outside world of the service. A test on this machine brings its own tickets. */
export interface Outside {
  readonly trackers: readonly TrackerEntry[];
}

/** Runs the service until a shutdown signal. */
export async function serve(env: NodeJS.ProcessEnv, outside?: Outside) {
  const host = env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = env.FACTORY_API_PORT ?? "8080";
  if (!host.trim()) throw new StartError("FACTORY_API_HOST must name a host");
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new StartError("FACTORY_API_PORT is not a port");

  const approvalCode = await approvalNeedsCode(env, host);
  const passthrough = programsMayApprove(env, approvalCode);
  const criticalPaths = criticalPathsNow(env);
  const readiness = projectReadiness(env, passthrough);
  const trackers = outside
    ? outside.trackers
    : await loadTrackers(env).then((list) => {
        if (list.scanProblem) process.stderr.write(`${list.scanProblem}\n`);
        for (const problem of list.problems?.values() ?? []) process.stderr.write(`${problem}\n`);
        return list;
      });
  const items = await openItems(env, trackers, { approvalCode, passthrough, criticalPaths }, readiness);
  const server = await startHttp(
    {
      host,
      port: Number(port),
      clientAuth,
      ...(items && { visibleProjects: items.visibleProjects, archived: items.archived, checks: items.checks }),
    },
    items?.bindings ?? [],
  );
  // Agents and the runner get an answer only once everything before works.
  const tools = await startMcp(env, items?.checks);
  const answers = await startRunnerAnswers(env, readiness, items?.checked, items?.runner);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  const boundHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const settled = Promise.all([items?.delivery.stop(), items?.auto.stop()]);
    items?.stopReads();
    server.close(async () => {
      await settled;
      await items?.close().catch(() => {});
    });
    tools?.close().catch(() => {});
    answers?.close().catch(() => {});
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 500).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  items?.delivery.start();
  items?.auto.start();
  if (!items && env.FACTORY_PROJECTS === undefined && passthrough === undefined)
    process.stderr.write("FACTORY_PROJECTS is unset. The API accepts no starts.\n");
  process.stdout.write(`Listening on http://${boundHost}:${address.port}\n`);
}
