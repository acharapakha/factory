import type { ContainerRuntime, ContainerScope } from "@acharapakha/factory-ports/container-runtime";
import { watchActivity } from "./activity.ts";

export interface Sandbox {
  readonly runtime: Pick<ContainerRuntime, "exec" | "stop"> & {
    /** Required outside a container. Ends only this run's processes. */
    endAll?(): Promise<boolean>;
    /** Run CPU in hundredths of a second including reaped children, and bytes written, if measurable. */
    usage?(): Promise<{ ticks: number; writes: number } | undefined>;
  };
  /** Absolute path as seen by commands in this sandbox. */
  readonly workspaceRoot?: string;
  readonly containerId: string;
  readonly scope: Extract<ContainerScope, { kind: "sandbox" }>;
}

export const defaultWorkspaceRoot = "/workspace";
export const workspaceRoot = (box: Sandbox) => box.workspaceRoot ?? defaultWorkspaceRoot;

export type WatchCommand = (
  command: string,
  output: { readonly size: number; readonly idleMs: number | undefined; recent(limit: number): Buffer },
) => ((end?: CommandEnd) => void) | undefined;

export interface Command {
  readonly live?: { command: string; watch: WatchCommand | undefined };
  readonly argv: readonly string[];
  readonly stdin?: Uint8Array;
  readonly workdir?: string;
  readonly limitMs: number | null;
  /** Bytes kept from the start and from the end of the output. What is between them is counted and dropped. */
  readonly keep: { readonly head: number; readonly tail: number };
  /** Takes what the command writes to its error stream. That is then no part of the output or its limit. */
  readonly errors?: ReturnType<typeof collector>;
  /**
   * Only for the factory's own program, which leaves no process behind: whether this output is its complete answer.
   * Without a complete answer, the program is treated as an agent's command is.
   */
  readonly isWhole?: (output: Uint8Array) => boolean;
}

export interface Output {
  readonly head: Buffer;
  /** Follows the head directly when nothing was dropped. */
  readonly tail: Uint8Array;
  readonly dropped: number;
}

type Early = "time_limit" | "idle" | "output_limit" | "cancelled";
export type CommandEnd =
  | { readonly kind: "exited"; readonly exitCode: number; readonly outOfMemory: boolean; readonly output: Output }
  | { readonly kind: Early; readonly output: Output }
  /** The container is stopped or can't be reached. No later command can run. */
  | { readonly kind: "container_lost" };

/** More than this ends the command. Nobody reads it, and passing it on would keep the host busy. */
const maxOutputBytes = 64 * 1024 * 1024;
export const keepAll = { head: maxOutputBytes, tail: 0 };
const sweepLimitMs = 10_000;
/** How long the output of an ended command may take to end, before each next sweep and at last the container's stop. */
const outputEndLimitsMs = [1000, 2000, 4000];

/** The promise's value, or nothing if it takes longer. */
async function within<T>(promise: Promise<T>, limitMs: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), limitMs);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

// Ends every process in the container but the first one and this shell. The kernel signals them all in one step,
// so a process can't escape by leaving its group or by starting others meanwhile. The user check keeps this from
// ever doing the same to a host.
const sweep = `[ "$EUID" = 10001 ] || exit 1
for _ in {1..20}; do
  kill -KILL -- -1 2>/dev/null
  left=0
  for entry in /proc/[0-9]*; do
    case \${entry#/proc/} in 1 | $$) ;; *) left=1 ;; esac
  done
  [ $left = 0 ] && exit 0
  sleep 0.1
done
exit 1`;

export function collector({ head, tail }: Command["keep"]) {
  const first: Uint8Array[] = [];
  let firstBytes = 0;
  let last = Buffer.alloc(0);
  let total = 0;
  return {
    idleMs: undefined as number | undefined,
    get size() {
      return total;
    },
    // Copy only the scan window, even for a review that keeps the whole diff.
    recent(limit: number) {
      const parts: Uint8Array[] = [last.subarray(-limit)];
      let left = limit - last.length;
      for (let i = first.length - 1; i >= 0 && left > 0; i--) {
        const part = first[i];
        if (!part) break;
        parts.push(part.subarray(-left));
        left -= part.length;
      }
      return Buffer.concat(parts.reverse());
    },
    /** True while the output may go on. */
    add(chunk: Uint8Array): boolean {
      if (chunk.length) this.idleMs = 0;
      total += chunk.length;
      const taken = chunk.subarray(0, head - firstBytes);
      if (taken.length > 0) first.push(taken);
      firstBytes += taken.length;
      const rest = chunk.subarray(taken.length);
      if (rest.length > 0 && tail > 0) last = Buffer.concat([last, rest]).subarray(-tail);
      return total <= maxOutputBytes;
    },
    output: (): Output => ({
      head: Buffer.concat(first),
      tail: last,
      dropped: total - firstBytes - last.length,
    }),
  };
}

/**
 * Runs commands in one sandbox, one at a time. No process of a command outlives it, so no command can change
 * a file while a later tool call works on it.
 */
export function commandRunner(box: Sandbox) {
  const { runtime, containerId, scope } = box;
  const endProcesses = runtime.endAll?.bind(runtime);
  // Outside a container the monitor must also start inside the run's workspace.
  const monitorRuntime: Sandbox["runtime"] =
    endProcesses && !runtime.usage
      ? {
          exec: (id, target, spec) => runtime.exec(id, target, { ...spec, workdir: workspaceRoot(box) }),
          stop: runtime.stop.bind(runtime),
          endAll: endProcesses,
        }
      : runtime;
  let last: Promise<unknown> = Promise.resolve();
  let lost = false;
  let stopped = true;

  // A command that can't be ended or followed must not go on, so the container ends with it.
  async function lose(): Promise<CommandEnd> {
    lost = true;
    const stop = await runtime.stop(containerId, scope, { timeoutMs: 0 });
    stopped = stop.ok || stop.error.kind === "not_found";
    return { kind: "container_lost" };
  }

  // The engine can be slow to start a command. A sweep before that finds nothing to end, so only the end of the
  // command's own output shows that it is gone. A sweep that isn't seen to end can still come later and kill the next
  // command, so no other follows it.
  async function endAll(outputEnd: Promise<unknown>): Promise<boolean> {
    for (const limitMs of outputEndLimitsMs) {
      if (endProcesses) {
        const ended = await within(Promise.resolve().then(endProcesses), sweepLimitMs).catch(() => false);
        if (!ended) return false;
      } else {
        const swept = await runtime.exec(containerId, scope, { argv: ["bash", "-c", sweep], workdir: "/" });
        const end = swept.ok ? await within(swept.value.wait(), sweepLimitMs) : undefined;
        if (!end?.ok) return false;
        if (end.value.exitCode !== 0) continue;
      }
      if ((await within(outputEnd, limitMs)) !== undefined) return true;
    }
    return false;
  }

  async function execute(
    command: Command,
    cancel: AbortSignal,
    kept: ReturnType<typeof collector>,
  ): Promise<CommandEnd> {
    const { argv, stdin, workdir = workspaceRoot(box), limitMs, isWhole, errors } = command;
    const started = await runtime.exec(containerId, scope, { argv, workdir, ...(stdin && { stdin }) });
    // Whatever the reason, the command may have started.
    if (!started.ok) return lose();
    const { stdout, stderr, wait } = started.value;
    let early: Early | undefined;
    const stopping = Promise.withResolvers<void>();
    function stop(why: Early) {
      early ??= why;
      stopping.resolve();
    }
    const timer = limitMs === null ? undefined : setTimeout(() => stop("time_limit"), limitMs);
    const monitor =
      command.live && watchActivity({ runtime: monitorRuntime, containerId, scope }, kept, () => stop("idle"));
    void monitor?.ended.then((ok) => {
      if (!ok) stopping.resolve();
    });
    const onCancel = () => stop("cancelled");
    cancel.addEventListener("abort", onCancel);
    if (cancel.aborted) onCancel();
    const drain = async (stream: AsyncIterable<Uint8Array>, to = kept) => {
      for await (const chunk of stream) if (!early && !to.add(chunk) && to === kept) stop("output_limit");
    };
    // False if the output broke off. Then nobody can tell how the command goes on.
    const drained = Promise.all([drain(stdout), drain(stderr, errors)]).then(
      () => true,
      () => false,
    );
    await Promise.race([drained, stopping.promise]);
    monitor?.close();
    // A monitor's exit inspection can still stop the container after its last byte.
    const followed = Promise.all([drained, monitor?.ended]);
    clearTimeout(timer);
    cancel.removeEventListener("abort", onCancel);
    // Only the container can skip cleanup and exit inspection for a complete file reply.
    const whole = !endProcesses && !monitor && !early && isWhole?.(kept.output().head) === true;
    if (!whole && !(await endAll(followed))) return lose();
    if ((await followed).includes(false)) return lose();
    const output = kept.output();
    if (early) return { kind: early, output };
    // Asking for the exit code takes half a second, and here it would add nothing.
    if (whole) return { kind: "exited", exitCode: 0, outOfMemory: false, output };
    // The output also ends without an error when the engine's connection breaks. Only this tells the two apart.
    const end = await wait();
    if (!end.ok) return lose();
    const { exitCode, oomKilledDuringExec } = end.value;
    return { kind: "exited", exitCode, outOfMemory: oomKilledDuringExec === true, output };
  }

  return {
    run(command: Command, cancel: AbortSignal): Promise<CommandEnd> {
      const next = last.then(async (): Promise<CommandEnd> => {
        const kept = collector(command.keep);
        if (cancel.aborted) return { kind: "cancelled", output: kept.output() };
        if (lost) return { kind: "container_lost" };
        const finish = command.live?.watch?.(command.live.command, kept);
        let end: CommandEnd | undefined;
        try {
          end = await execute(command, cancel, kept);
          return end;
        } finally {
          finish?.(end);
        }
      });
      last = next.catch(() => undefined);
      return next;
    },
    /** Resolves when no call is left. False if a command may still run, because the container could not be stopped. */
    idle: async (): Promise<boolean> => {
      await last;
      return stopped;
    },
  };
}
