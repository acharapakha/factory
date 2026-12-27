import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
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

const claude = ["haiku", "sonnet", "opus", "claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const codex = ["gpt-6-luna", "gpt-6-sol"];
const agy = ["gemini-4-hydrogen-low", "gemini-4-neon-high"];
/** What a trace may name. Any other provider or model could be a private name. */
const providers: Readonly<Record<string, { providerName: GenAiSpanAttrs["providerName"]; models: readonly string[] }>> =
  {
    claude: { providerName: "anthropic", models: claude },
    codex: { providerName: "openai", models: codex },
    agy: { providerName: "google.gemini", models: agy },
  };
/** How long the worker may take to export its last turns and to remove its files. */
const CLOSE_MS = 10_000;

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
): Tracing {
  // A terminated worker can't remove its temporary files. They are in a folder of their own, which is removed here.
  const folder = mkdtempSync(join(tmpdir(), "factory-tracing-"));
  const worker = new Worker(new URL("./telemetry.ts", import.meta.url));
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
      const known = providers[provider];
      if (!known) return () => {};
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
          providerName: known.providerName,
          requestModel: known.models.includes(model) ? model : "unknown",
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
