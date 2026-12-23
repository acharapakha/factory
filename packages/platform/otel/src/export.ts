import type { ExportResult } from "@opentelemetry/core";
import { EXPORTING, type ExportEvent, type ExportState, exportTransition } from "./breaker.ts";
import type { TelemetryConfig } from "./config.ts";
import type { DroppedReason, MetricProject, TelemetrySignal } from "./names.ts";
import { holdsToken } from "./tokens.ts";

const MAX_BYTES = 256 * 1024;
const MAX_RECORDS = 1024;
const TIMEOUT = 5000;
/** The collector is reached directly. By itself the SDK follows HTTP_PROXY, for this machine's own collector too. */
export const TRANSPORT = { timeoutMillis: TIMEOUT, keepAlive: true, httpAgentOptions: { proxyEnv: {} } };
export interface Sink<T> {
  export(data: T, done: (result: ExportResult) => void): void;
  shutdown(): Promise<void>;
}
type Count = (project: MetricProject, signal: TelemetrySignal, reason: DroppedReason) => void;
interface Entry<T> {
  item: T;
  project: MetricProject;
  line: string;
  size: number;
}

async function bounded<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

// Scan the snapshot we actually export, including the context accessor and resource attributes.
function encode(item: unknown): string {
  return JSON.stringify(item, (key, value: unknown) => {
    if (key === "spanContext" && typeof value === "function") return value();
    if (key === "resource" && value && typeof value === "object" && "attributes" in value) return value.attributes;
    return value;
  });
}

export function pipeline(config: Required<TelemetryConfig>, count: Count) {
  const step = exportTransition({
    threshold: config.failureThreshold,
    probeBaseMs: config.probeBaseMs,
    probeMaxMs: config.probeMaxMs,
  });
  return function channel<T, B>(signal: TelemetrySignal, sink: Sink<B> | undefined, pack: (items: T[]) => B) {
    let scans = 0;
    async function scan(lines: string) {
      // A timed-out process still occupies its slot until the scanner actually finishes.
      if (scans >= 2) return;
      scans++;
      const work = Promise.resolve()
        .then(() => config.scanner.scan(Buffer.from(lines)))
        .finally(() => {
          scans--;
        });
      const result = await bounded(work, config.scanTimeoutMs);
      if (result?.ok === true && Array.isArray(result.value)) return result.value;
    }

    const queue: Entry<T>[] = [];
    let state: ExportState = EXPORTING;
    let pending: Promise<void> | undefined;
    let scheduled: NodeJS.Immediate | undefined;
    let timer: NodeJS.Timeout | undefined;
    let lastDiagnostic = -Infinity;
    function transition(type: ExportEvent["type"]) {
      const next = step(state, { type });
      if (!next.ok) return;
      state = next.value.state;
      for (const effect of next.value.effects) {
        if (effect.kind === "arm_probe") {
          timer = setTimeout(() => {
            transition("probe_due");
            void forceFlush();
          }, effect.delayMs);
          timer.unref();
        } else if (Date.now() - lastDiagnostic >= 5000) {
          lastDiagnostic = Date.now();
          console.error(`telemetry.${effect.kind} ${signal}`);
        }
      }
    }

    async function send(batch: Entry<T>[]) {
      if (!sink) return;
      const sent = await bounded(
        new Promise<boolean>((resolve) => sink.export(pack(batch.map((e) => e.item)), (r) => resolve(r.code === 0))),
        TIMEOUT,
      );
      transition(sent ? "export_succeeded" : "export_failed");
      if (!sent) for (const e of batch) count(e.project, signal, "export_failed");
    }

    function push(item: T, project: MetricProject) {
      if (!sink || state.tag === "closed") return;
      if (state.tag !== "exporting") return count(project, signal, "collector_degraded");
      if (queue.length >= MAX_RECORDS) return count(project, signal, "scan_error_drop");
      const line = encode(item);
      const size = Buffer.byteLength(line) + 1;
      if (size > MAX_BYTES || holdsToken(line)) return count(project, signal, "scan_error_drop");
      queue.push({ item, project, line, size });
      if (!scheduled && !pending) scheduled = setImmediate(() => void forceFlush());
    }

    async function drain() {
      // Probe with an empty request, then drain records accepted as soon as the collector recovers.
      if (state.tag === "probing") await send([]);
      while (queue.length) {
        if (state.tag !== "exporting") {
          for (const e of queue.splice(0)) count(e.project, signal, "collector_degraded");
          return;
        }
        let size = 0;
        let n = 0;
        for (const entry of queue) {
          if (size + entry.size > MAX_BYTES) break;
          size += entry.size;
          n++;
        }
        const batch = queue.splice(0, n);
        const findings = await scan(batch.map((e) => e.line).join("\n"));
        if (!findings) {
          for (const e of batch) count(e.project, signal, "scan_error_drop");
          continue;
        }
        const safe = batch.filter((e, i) => {
          if (
            findings.some(
              (f) =>
                !Number.isInteger(f?.startLine) ||
                !Number.isInteger(f.endLine) ||
                f.startLine < 1 ||
                f.endLine > n ||
                f.startLine > f.endLine ||
                (f.startLine <= i + 1 && f.endLine >= i + 1),
            )
          ) {
            count(e.project, signal, "scan_finding");
            return false;
          }
          if (holdsToken(e.line)) {
            count(e.project, signal, "scan_error_drop");
            return false;
          }
          return true;
        });
        if (safe.length) await send(safe);
      }
    }

    async function forceFlush() {
      clearImmediate(scheduled);
      scheduled = undefined;
      do {
        pending ??= drain().finally(() => {
          pending = undefined;
        });
        await pending;
        // A push can race with the end of a drain, before pending is cleared.
      } while (pending || queue.length);
    }
    async function shutdown() {
      await forceFlush();
      clearTimeout(timer);
      transition("shutdown");
      if (sink) await bounded(sink.shutdown(), TIMEOUT);
    }
    return { push, forceFlush, shutdown, exporting: () => state.tag === "exporting" };
  };
}
