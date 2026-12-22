import type { ContainerRuntime, ContainerScope } from "@acharapakha/factory-ports/container-runtime";

export interface Sandbox {
  readonly runtime: Pick<ContainerRuntime, "exec" | "stop">;
  readonly containerId: string;
  readonly scope: Extract<ContainerScope, { kind: "sandbox" }>;
}

export interface Command {
  readonly argv: readonly string[];
  readonly stdin?: Uint8Array;
  readonly workdir: string;
  readonly limitMs: number;
  /** Bytes kept from the start and from the end of the output. What is between them is counted and dropped. */
  readonly keep: { readonly head: number; readonly tail: number };
}

export interface Output {
  readonly head: Uint8Array;
  /** Follows the head directly when nothing was dropped. */
  readonly tail: Uint8Array;
  readonly dropped: number;
}

export type CommandEnd =
  | { readonly kind: "exited"; readonly exitCode: number; readonly outOfMemory: boolean; readonly output: Output }
  | { readonly kind: "time_limit" | "output_limit" | "cancelled"; readonly output: Output }
  /** The container is stopped or can't be reached. No later command can run. */
  | { readonly kind: "container_lost" };

/** The factory's own program starts nothing that could stay. The agent's command can leave processes behind. */
type Program = "own" | "agent";

/** More than this ends the command. Nobody reads it, and passing it on would keep the host busy. */
const maxOutputBytes = 64 * 1024 * 1024;
const sweepLimitMs = 10_000;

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

function collector({ head, tail }: Command["keep"]) {
  const first: Uint8Array[] = [];
  let firstBytes = 0;
  let last = Buffer.alloc(0);
  let total = 0;
  return {
    /** True while the output may go on. */
    add(chunk: Uint8Array): boolean {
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
 * Runs commands in one container, one at a time. No process of a command outlives it, so no command can change
 * a file while a later tool call works on it.
 */
export function commandRunner({ runtime, containerId, scope }: Sandbox) {
  let last: Promise<unknown> = Promise.resolve();
  let lost = false;

  async function endAll(): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const signal = AbortSignal.timeout(sweepLimitMs);
      const swept = await runtime.exec(containerId, scope, { argv: ["bash", "-c", sweep], workdir: "/" });
      if (!swept.ok) continue;
      const end = await Promise.race([
        swept.value.wait(),
        new Promise<undefined>((resolve) => signal.addEventListener("abort", () => resolve(undefined))),
      ]);
      if (end?.ok && end.value.exitCode === 0) return true;
    }
    // A command that can't be ended must not go on, so the container ends with it.
    await runtime.stop(containerId, scope, { timeoutMs: 0 });
    return false;
  }

  async function execute(command: Command, cancel: AbortSignal, program: Program): Promise<CommandEnd> {
    const kept = collector(command.keep);
    if (cancel.aborted) return { kind: "cancelled", output: kept.output() };
    if (lost) return { kind: "container_lost" };
    const { argv, stdin, workdir, limitMs } = command;
    const started = await runtime.exec(containerId, scope, { argv, workdir, ...(stdin && { stdin }) });
    if (!started.ok) {
      lost = true;
      // Whatever the reason, the command may have started.
      await endAll();
      return { kind: "container_lost" };
    }
    const { stdout, stderr, wait } = started.value;
    type Early = "time_limit" | "output_limit" | "cancelled";
    let early: Early | undefined;
    let stop = (_: Early) => {};
    const stopped = new Promise<void>((resolve) => {
      stop = (why) => {
        early ??= why;
        resolve();
      };
    });
    const timer = setTimeout(() => stop("time_limit"), limitMs);
    const onCancel = () => stop("cancelled");
    cancel.addEventListener("abort", onCancel);
    if (cancel.aborted) onCancel();
    const drain = async (stream: AsyncIterable<Uint8Array>) => {
      for await (const chunk of stream) if (!early && !kept.add(chunk)) stop("output_limit");
    };
    // If the engine's stream breaks, nobody can tell how the command goes on.
    const drained = Promise.all([drain(stdout), drain(stderr)]).then(
      () => true,
      () => false,
    );
    const broken = (await Promise.race([drained, stopped])) === false;
    clearTimeout(timer);
    cancel.removeEventListener("abort", onCancel);
    if ((broken || early || program === "agent") && !(await endAll())) lost = true;
    if (lost || !(await drained)) {
      lost = true;
      return { kind: "container_lost" };
    }
    const output = kept.output();
    if (early) return { kind: early, output };
    // The factory's own program says in its output how it went. Its exit code adds half a second and nothing else.
    if (program === "own" && output.head.length > 0) return { kind: "exited", exitCode: 0, outOfMemory: false, output };
    const end = await wait();
    // The connector stops the container when it can't follow a command to its end.
    if (!end.ok) {
      lost = true;
      return { kind: "container_lost" };
    }
    const { exitCode, oomKilledDuringExec } = end.value;
    return { kind: "exited", exitCode, outOfMemory: oomKilledDuringExec === true, output };
  }

  return {
    run(command: Command, cancel: AbortSignal, program: Program): Promise<CommandEnd> {
      const next = last.then(() => execute(command, cancel, program));
      last = next.catch(() => undefined);
      return next;
    },
    /** Resolves when no command is running. */
    idle: async () => {
      await last;
    },
  };
}
