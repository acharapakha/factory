import { on } from "node:events";
import { parentPort } from "node:worker_threads";
import { PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { initTelemetry, registerExactRedactionToken, withGenAiSpan } from "@acharapakha/factory-platform/otel";
import { openScanner } from "@acharapakha/factory-platform/scan";
import type { TraceMessage } from "./tracing.ts";

function protect(id: number, values: string[]) {
  using held = new DisposableStack();
  for (const [index, value] of values.entries()) {
    held.defer(registerExactRedactionToken(`value-${id}-${index}`, Buffer.from(value)));
  }
  return held.move();
}

// Process messages in order, including during scanner startup. Only this worker ever waits for a span.
async function serve(port: NonNullable<typeof parentPort>) {
  const messages = on(port, "message");
  const options: TraceMessage | undefined = (await messages.next()).value?.[0];
  if (options?.kind !== "open") return;
  // A worker has a copy of the environment, so this changes nothing for the runner.
  process.env.TMPDIR = options.folder;
  const scanner = await openScanner({ binaryPath: options.scanner, limits: { timeoutMs: 4_000 } });
  if (!scanner.ok) return;
  using permanent = protect(0, [options.key]);
  for (const [index, address] of options.accounts.entries()) {
    permanent.defer(registerExactRedactionToken(`account-${index}`, { asciiCaseInsensitive: address }));
  }
  const telemetry = initTelemetry({
    serviceName: "runner",
    servingBuild: options.build,
    deploymentEnv: "local",
    captureContent: false,
    traceProviderNames: PROVIDERS.flatMap(({ trace }) => (trace ? [trace.providerName] : [])),
    traces: { mode: "otlp_http", url: options.url },
    metrics: { mode: "disabled" },
    logs: { mode: "disabled" },
    scanner: scanner.value,
    // The full scan also verifies the executable before starting it.
    scanTimeoutMs: 5_000,
  });
  if (!telemetry.ok) return;
  const tokens = new Map<number, DisposableStack>();
  const spans = new Map<number, (failed: boolean) => Promise<void>>();
  try {
    port.postMessage("ready");
    for await (const [message] of messages) {
      const event: TraceMessage = message;
      if (event.kind === "lost") break;
      if (event.kind === "close") {
        for (const end of spans.values()) await end(true);
        break;
      }
      if (event.kind === "protect") tokens.set(event.id, protect(event.id, event.values));
      if (event.kind === "release") {
        tokens.get(event.id)?.dispose();
        tokens.delete(event.id);
      }
      if (event.kind === "start") {
        const done = Promise.withResolvers<boolean>();
        const span = withGenAiSpan("session.turn", event.attrs, async () => {
          if (await done.promise) throw new Error("turn failed");
        }).catch(() => {});
        spans.set(event.id, (failed) => {
          done.resolve(failed);
          return span;
        });
      }
      if (event.kind === "end") {
        await spans.get(event.id)?.(event.failed);
        spans.delete(event.id);
      }
      port.postMessage("received");
    }
  } finally {
    for (const held of tokens.values()) held.dispose();
    await telemetry.value.shutdown();
  }
}

if (parentPort) {
  try {
    await serve(parentPort);
  } finally {
    parentPort.close();
  }
}
