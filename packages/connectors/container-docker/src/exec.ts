import { PassThrough } from "node:stream";
import type {
  CancelResult,
  ContainerRuntimeResult,
  ExecHandle,
  ExecSpec,
  OutputScanner,
} from "@acharapakha/factory-ports/container-runtime";
import type { ExecStreamOptions } from "./stream.ts";
import { fail, type Outcome, ok } from "./transport.ts";

export interface ExecRun {
  readonly id: string;
  readonly containerId: string;
  readonly request: ExecSpec;
  readonly scanner: OutputScanner | undefined;
  /** Whether the daemon had already recorded a memory kill before this exec. */
  readonly oomBefore: boolean;
  readonly stream: (options: ExecStreamOptions) => Promise<Outcome<number>>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly oomKilled: () => Promise<Outcome<boolean>>;
  /** Whether the daemon confirms that this exec has ended. */
  readonly ended: () => Promise<boolean>;
  readonly stop: (timeoutMs: number) => Promise<Outcome<CancelResult>>;
  readonly sandbox: boolean;
}

// Output waits in memory up to this size, then the daemon is no longer read.
const bufferBytes = 1024 * 1024;
export const defaultStopMs = 5000;

function channel() {
  const pipe = new PassThrough({ readableHighWaterMark: bufferBytes });
  // A reader that stops early destroys the pipe. The exec still runs to its end.
  pipe.on("error", () => {});
  return {
    push(chunk: Uint8Array, signal: AbortSignal) {
      if (pipe.destroyed || pipe.write(chunk)) return;
      return new Promise<void>((resolve) => {
        const done = () => {
          pipe.off("drain", done).off("close", done);
          signal.removeEventListener("abort", done);
          resolve();
        };
        pipe.on("drain", done).on("close", done);
        signal.addEventListener("abort", done);
      });
    },
    end: () => pipe.end(),
    // Expose only iteration, so buffered output cannot be inspected through the handle.
    output: { [Symbol.asyncIterator]: (): AsyncIterator<Uint8Array> => pipe[Symbol.asyncIterator]() },
  };
}

/** Start an exec and stream it. Both outputs end when it does, and `wait` says how it ended. */
export function startExec(run: ExecRun): ExecHandle {
  const { request, sandbox } = run;
  const cancelled = new AbortController();
  const signal = request.signal ? AbortSignal.any([request.signal, cancelled.signal]) : cancelled.signal;
  const stdout = channel();
  const stderr = channel();
  let stopMs = request.stopTimeoutMs ?? defaultStopMs;
  let stopping: Promise<Outcome<CancelResult>> | undefined;

  // The Engine API cannot end one exec, so ending it means stopping its container.
  async function terminate(): Promise<Outcome<CancelResult>> {
    // A resource container may outlive an exec that has already ended. A sandbox never does.
    if (!sandbox && signal.aborted && request.cancelPolicy !== "stop_container") {
      if (await run.ended()) return ok({ terminated: true, method: "exited_naturally" });
      if (request.cancelPolicy === "confirm_only")
        return fail({ kind: "termination_unconfirmed", id: run.containerId, reason: "exec is still running" });
    }
    return run.stop(stopMs);
  }
  function terminateOnce() {
    stopping ??= terminate().then((result) => {
      // A failed attempt may be repeated.
      if (!result.ok) stopping = undefined;
      return result;
    });
    return stopping;
  }

  const streamed = run
    .stream({
      id: run.id,
      containerId: run.containerId,
      signal,
      ...(run.scanner && { scanner: run.scanner }),
      ...(request.stdin !== undefined && { stdin: request.stdin }),
      onOutput: ({ stream, chunk }) => (stream === "stdout" ? stdout : stderr).push(chunk, signal),
      terminate: terminateOnce,
    })
    .finally(() => {
      stdout.end();
      stderr.end();
    });

  async function result(): ReturnType<ExecHandle["wait"]> {
    const exit = await streamed;
    if (!exit.ok) return exit;
    if (run.oomBefore) return ok({ exitCode: exit.value, oomKilledDuringExec: null });
    let killed = await run.oomKilled();
    if (killed.ok && !killed.value) {
      // The daemon can record a memory kill shortly after the exec has ended.
      await run.sleep(500);
      killed = await run.oomKilled();
    }
    return killed.ok ? ok({ exitCode: exit.value, oomKilledDuringExec: killed.value }) : killed;
  }
  const finished = result();

  return {
    id: run.id,
    stdout: stdout.output,
    stderr: stderr.output,
    wait: () => finished,
    cancel: async (opts): Promise<ContainerRuntimeResult<CancelResult>> => {
      const timeoutMs = opts?.timeoutMs ?? stopMs;
      if (!(timeoutMs >= 0)) return fail({ kind: "invalid_spec", field: "timeoutMs", reason: "expected zero or more" });
      stopMs = timeoutMs;
      cancelled.abort();
      return terminateOnce();
    },
  };
}
