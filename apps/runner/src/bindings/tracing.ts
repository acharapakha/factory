import { Worker } from "node:worker_threads";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";
import type { GenAiSpanAttrs } from "@acharapakha/factory-platform/otel";
import type { HostSettings } from "./runner.ts";

type Tracing = NonNullable<SessionHostOptions["tracing"]>;
export type TraceMessage =
  | { kind: "open"; build: string; url: string; scanner: string; key: string; accounts: readonly string[] }
  | { kind: "protect"; id: number; values: string[] }
  | { kind: "release"; id: number }
  | { kind: "start"; id: number; attrs: GenAiSpanAttrs }
  | { kind: "end"; id: number; failed: boolean }
  | { kind: "close" };

const claude = ["haiku", "sonnet", "opus", "claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const codex = ["gpt-6-luna", "gpt-6-sol"];

function connect(lifetime: AsyncDisposableStack, options: Extract<TraceMessage, { kind: "open" }>): Tracing {
  const worker = new Worker(new URL("./telemetry.ts", import.meta.url));
  let pending = 0;
  let closed = false;
  const exited = new Promise<void>((resolve) => {
    worker.once("exit", () => {
      closed = true;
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
    void worker.terminate().catch(() => {});
  }
  lifetime.defer(async () => {
    send({ kind: "close" });
    closed = true;
    const timer = setTimeout(() => void worker.terminate().catch(() => {}), 10_000);
    await exited;
    clearTimeout(timer);
  });
  send(options);
  let next = 0;
  return {
    protect(...values) {
      const id = ++next;
      send({ kind: "protect", id, values });
      return () => send({ kind: "release", id });
    },
    start({ logicalTurn, fence }, provider, model) {
      const id = ++next;
      const models = provider === "codex" ? codex : claude;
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
          providerName: provider === "codex" ? "openai" : "anthropic",
          requestModel: models.includes(model) ? model : "unknown",
        },
      });
      return (failed) => send({ kind: "end", id, failed });
    },
  };
}

/** All projects use the same runner key and account file. Register those values once per runner. */
export function runnerTracing(settings: HostSettings, lifetime?: AsyncDisposableStack) {
  const config = settings.traces;
  let tracing: Tracing | undefined;
  let registered: { key: string; accounts: readonly string[] } | undefined;
  return (key: string, accounts: readonly string[]): Pick<SessionHostOptions, "tracing"> => {
    if (!config || !lifetime) return {};
    try {
      // The files can change between opening two hosts. Only trace hosts covered by the original registrations.
      if (registered && (key !== registered.key || accounts.some((value) => !registered?.accounts.includes(value))))
        return {};
      tracing ??= connect(lifetime, { kind: "open", ...config, scanner: settings.scanner, key, accounts });
      registered ??= { key, accounts: [...accounts] };
      return { tracing };
    } catch {
      return {};
    }
  };
}
