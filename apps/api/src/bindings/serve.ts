import { StartError } from "./database.ts";
import { startHttp } from "./http.ts";
import { openItems } from "./items.ts";
import { loginsFor } from "./logins.ts";
import { startMcp } from "./mcp.ts";
import { projectReadiness } from "./readiness.ts";
import { startRunnerAnswers } from "./runner.ts";
import { approvalNeedsCode, criticalPathsNow, programsMayApprove } from "./switches.ts";
import { loadTrackers, type TrackerEntry } from "./trackers.ts";

/** The outside world of the service. A test on this machine brings its own tickets. */
export interface Outside {
  readonly trackers?: readonly TrackerEntry[];
  readonly listen?: (...args: Parameters<typeof startHttp>) => Promise<Listener>;
}

type Listener = Pick<
  Awaited<ReturnType<typeof startHttp>>,
  "address" | "closeIdleConnections" | "closeAllConnections"
> & {
  close(done: () => void): void;
};

/** Runs the service until a shutdown signal. */
export async function serve(
  env: NodeJS.ProcessEnv,
  outside?: Outside,
  io = {
    out: (text: string) => {
      process.stdout.write(text);
    },
    err: (text: string) => {
      process.stderr.write(text);
    },
    onSignal: (signal: "SIGINT" | "SIGTERM", stop: () => void) => {
      process.on(signal, stop);
    },
  },
) {
  const host = env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = env.FACTORY_API_PORT ?? "8080";
  if (!host.trim()) throw new StartError("FACTORY_API_HOST must name a host");
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new StartError("FACTORY_API_PORT is not a port");

  const approvalCode = await approvalNeedsCode(env, host);
  const passthrough = programsMayApprove(env, approvalCode);
  const criticalPaths = criticalPathsNow(env);
  const readiness = projectReadiness(env, passthrough);
  let trackers = outside?.trackers;
  if (!trackers) {
    const list = await loadTrackers(env);
    if (list.scanProblem) io.err(`${list.scanProblem}\n`);
    for (const problem of list.problems?.values() ?? []) io.err(`${problem}\n`);
    trackers = list;
  }
  const items = await openItems(env, trackers, { approvalCode, passthrough, criticalPaths }, readiness);
  const server = await (outside?.listen ?? startHttp)(
    {
      host,
      port: Number(port),
      clientAuth: loginsFor(env).clientAuth,
      ...(items && { visibleProjects: items.visibleProjects, archived: items.archived, checks: items.checks }),
    },
    items?.bindings ?? [],
  );
  // Agents and the runner get an answer only once everything before works.
  const { tools, answers } = await (async () => {
    let tools: Awaited<ReturnType<typeof startMcp>>;
    try {
      tools = await startMcp(env, items?.checks);
      const answers = await startRunnerAnswers(
        env,
        readiness,
        items?.checked,
        items?.runner,
        items?.split,
        items?.roundScope,
        items?.ticket,
        items?.pendingSplit,
      );
      return { tools, answers };
    } catch (error) {
      items?.stopReads();
      await Promise.allSettled([
        new Promise<void>((done) => server.close(() => done())),
        tools?.close(),
        items?.close(),
      ]);
      throw error;
    }
  })();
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
  io.onSignal("SIGINT", stop);
  io.onSignal("SIGTERM", stop);
  items?.delivery.start();
  items?.auto.start();
  if (!items && env.FACTORY_PROJECTS === undefined && passthrough === undefined)
    io.err("FACTORY_PROJECTS is unset. The API accepts no starts.\n");
  io.out(`Listening on http://${boundHost}:${address.port}\n`);
}
