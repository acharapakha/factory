import { isDeepStrictEqual } from "node:util";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import type { CommandSnapshot, OutputUpdate } from "../../samples.ts";
import { check } from "./live-output.ts";
import type { Prepared } from "./prepare.ts";
import type { WatchCommand } from "./workspace-tools/container.ts";
import { lastBytes } from "./workspace-tools/tools.ts";

const limit = 8192;
// This covers two rounds of base64 with a line break after every character. Only deep indentation can exceed it.
const scanMargin = 16 * EXACT_LIMITS.maxValueBytes;

function line(text: string) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ");
}

function display(command: string, bytes: Buffer, end: CommandSnapshot["end"]) {
  // A broken stream or an output limit can leave only the start of a protected value.
  const complete = end?.reason === "exited";
  let partial = !complete && bytes.length > 0 && bytes.at(-1) !== 10;
  const cut = bytes.length > limit;
  const lines = lastBytes(bytes, limit).split("\n");
  if (partial || lines.at(-1) === "") lines.pop();
  // Prefer whole lines. A single oversized final line can still show its tail after exit.
  if (cut && bytes.at(-limit - 1) !== 10 && (!complete || lines.length > 1)) lines.shift();
  // A long token may wrap onto the next line, even after a newline has arrived.
  while (!complete && /\S{16}$/u.test(lines.at(-1)?.trimEnd() ?? "")) {
    lines.pop();
    partial = true;
  }
  const name = Array.from(line(command));
  return {
    variant: "visible" as const,
    command: name.length > 512 ? `${name.slice(0, 511).join("")}…` : name.join(""),
    lines: lines.slice(-20).map(line),
    cut: cut || lines.length > 20 || (!!end && partial),
    partial: !end && partial,
  };
}

async function checkedView(
  host: Prepared["output"],
  command: string,
  bytes: Buffer,
  end: CommandSnapshot["end"],
  signal: AbortSignal,
): Promise<CommandSnapshot["view"]> {
  const found = (await check(host, command, signal)) ?? (bytes.length ? await check(host, bytes, signal) : undefined);
  if (found) return { variant: found };
  const view = display(command, bytes, end);
  // Clipping and replacing controls can create a match of their own.
  const shown = [view.command, ...view.lines].join("\n");
  const failure = shown !== command && (await check(host, shown, signal));
  return failure ? { variant: failure } : view;
}

/** Only the latest command can publish. Neither the command nor its answer waits for a scan. */
export function liveCommands(host: Prepared["output"]) {
  let send: ((update: OutputUpdate) => void) | undefined;
  let timer: NodeJS.Timeout | undefined;
  let active: AbortController | undefined;
  let due = 0;

  function stop() {
    clearTimeout(timer);
    active?.abort();
    active = undefined;
  }

  const watch: WatchCommand = (command, output) => {
    if (!send) return;
    stop();
    const controller = new AbortController();
    active = controller;
    const start = performance.now();
    const startedAt = new Date().toISOString();
    let end: CommandSnapshot["end"] = null;
    let previous: CommandSnapshot | undefined;
    let size = -1;

    async function read(observedEnd: CommandSnapshot["end"]): Promise<CommandSnapshot["view"]> {
      if (previous && previous.view.variant !== "visible") return previous.view;
      try {
        const bytes = output.recent(scanMargin + limit);
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
        const expired = new Promise<never>((_, reject) => signal.addEventListener("abort", reject, { once: true }));
        return await Promise.race([checkedView(host, command, bytes, observedEnd, signal), expired]);
      } catch {
        return { variant: "unavailable" };
      }
    }

    async function sample() {
      if (controller.signal.aborted) return;
      let delay = 1000;
      const { idleMs } = output;
      if (size !== output.size || previous?.idleMs !== idleMs || end) {
        size = output.size;
        const observedEnd = end;
        const before = performance.now();
        const view = await read(observedEnd);
        if (controller.signal.aborted) return;
        const finished = performance.now();
        const elapsed = finished - before;
        const snapshot: CommandSnapshot = {
          startedAt,
          ...(idleMs !== undefined && { idleMs }),
          view: elapsed >= 5000 ? { variant: "unavailable" } : view,
          end: observedEnd,
        };
        // The scans share the command's event loop. Leave at least ten times their cost between observations.
        delay = Math.max(delay, Math.ceil(elapsed * 10));
        due = finished + delay;
        if (!isDeepStrictEqual(previous, snapshot)) {
          send?.({ state: "command", snapshot });
          previous = snapshot;
        }
        if (observedEnd) return;
      }
      timer = setTimeout(sample, delay).unref();
    }

    timer = setTimeout(sample, Math.max(0, Math.ceil(due - start))).unref();
    return (result) => {
      end = {
        reason: result?.kind === "exited" && result.outOfMemory ? "memory_limit" : (result?.kind ?? "unknown"),
        exitCode: result?.kind === "exited" ? result.exitCode : null,
        durationMs: Math.round(performance.now() - start),
      };
    };
  };

  function listen(to: (update: OutputUpdate) => void) {
    send = to;
    return {
      [Symbol.dispose]() {
        send = undefined;
        stop();
      },
    };
  }
  return { listen, watch };
}
