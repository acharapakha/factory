import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { PROVIDERS } from "@acharapakha/factory-connectors/providers";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";
import type { GenAiSpanAttrs } from "@acharapakha/factory-platform/otel";
import type { HostSettings } from "./runner.ts";

type Tracing = NonNullable<SessionHostOptions["tracing"]>;
export type TraceMessage =
  | {
      kind: "open";
      build: string;
      url: string;
      scanner: string;
      key: string;
      accounts: readonly string[];
      /** Where the worker keeps its temporary files. */
      folder: string;
    }
  | { kind: "protect"; id: number; values: string[] }
  | { kind: "release"; id: number }
  | { kind: "start"; id: number; attrs: GenAiSpanAttrs }
  | { kind: "end"; id: number; failed: boolean }
  | { kind: "close" }
  /** A message was lost: export what has ended and nothing else. */
  | { kind: "lost" };

/** How long the worker may take to export its last turns and to remove its files. */
const CLOSE_MS = 10_000;

export interface TraceWorker {
  once(event: "exit", listener: () => void): void;
  on(event: "error" | "message", listener: () => void): void;
  postMessage(message: TraceMessage): void;
  unref(): void;
  terminate(): Promise<number>;
}

function startTraceWorker(): TraceWorker {
  return new Worker(new URL("./telemetry.ts", import.meta.url));
}

function remove(folder: string) {
  try {
    // The scanner makes the folder of its program read-only.
    for (const name of readdirSync(folder)) chmodSync(join(folder, name), 0o700);
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // The runner goes on, even if a file stays.
  }
}

function connect(
  lifetime: AsyncDisposableStack,
  options: Omit<Extract<TraceMessage, { kind: "open" }>, "folder">,
  start: () => TraceWorker,
): Tracing {
  // A terminated worker can't remove its temporary files. They are in a folder of their own, which is removed here.
  const folder = mkdtempSync(join(tmpdir(), "factory-tracing-"));
  const worker = start();
  let pending = 0;
  let closed = false;
  const exited = new Promise<void>((resolve) => {
    worker.once("exit", () => {
      closed = true;
      remove(folder);
      resolve();
    });
  });
  worker.on("error", () => {
    closed = true;
  });
  worker.on("message", () => pending--);
  worker.unref();

  // Never skip a redaction and then continue tracing. Stop the channel on the first lost message.
  function send(message: TraceMessage) {
    if (closed) return;
    try {
      if (pending < 512) {
        worker.postMessage(message);
        pending++;
        return;
      }
    } catch {
      // The runner goes on without tracing.
    }
    closed = true;
    try {
      worker.postMessage({ kind: "lost" } satisfies TraceMessage);
    } catch {
      // The limit below ends the worker.
    }
    limit().unref();
  }
  function limit() {
    return setTimeout(() => void worker.terminate().catch(() => {}), CLOSE_MS);
  }
  lifetime.defer(async () => {
    send({ kind: "close" });
    closed = true;
    const timer = limit();
    await exited;
    clearTimeout(timer);
  });
  send({ ...options, folder });
  let next = 0;
  return {
    protect(...values) {
      const id = ++next;
      send({ kind: "protect", id, values });
      return () => send({ kind: "release", id });
    },
    start({ logicalTurn, fence }, provider, model) {
      const connector = PROVIDERS.find(({ id }) => id === provider);
      if (!connector) return () => {};
      const { trace } = connector;
      const id = ++next;
      send({
        kind: "start",
        id,
        attrs: {
          projectId: logicalTurn.projectId,
          runId: fence.runId,
          attemptId: fence.attemptId,
          attemptGeneration: fence.generation,
          logicalTurnSeq: logicalTurn.logicalTurnSeq,
          operationName: "invoke_agent",
          ...(trace && { providerName: trace.providerName }),
          requestModel: trace?.models.includes(model) ? model : "unknown",
        },
      });
      return (failed) => send({ kind: "end", id, failed });
    },
  };
}

/** All projects use the same runner key and account file. Register those values once per runner. */
export function runnerTracing(settings: HostSettings, lifetime?: AsyncDisposableStack, start = startTraceWorker) {
  const config = settings.traces;
  let tracing: Tracing | undefined;
  let registered: { key: string; accounts: readonly string[] } | undefined;
  return (key: string, accounts: readonly string[]): Pick<SessionHostOptions, "tracing"> => {
    if (!config || !lifetime) return {};
    try {
      // The files can change between opening two hosts. Only trace hosts covered by the original registrations.
      if (registered && (key !== registered.key || accounts.some((value) => !registered?.accounts.includes(value))))
        return {};
      tracing ??= connect(lifetime, { kind: "open", ...config, scanner: settings.scanner, key, accounts }, start);
      registered ??= { key, accounts: [...accounts] };
      return { tracing };
    } catch {
      return {};
    }
  };
}
