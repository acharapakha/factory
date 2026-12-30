import { isDeepStrictEqual } from "node:util";
import type { CommandSnapshot, OutputUpdate } from "../../samples.ts";
import { check } from "./live-output.ts";
import type { Prepared } from "./prepare.ts";
import type { WatchCommand } from "./workspace-tools/container.ts";
import { lastBytes, scanMargin } from "./workspace-tools/tools.ts";

const limit = 8192;

function line(text: string) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ");
}

function display(command: string, bytes: Buffer, end: CommandSnapshot["end"]) {
  // A broken stream or an output limit can leave only the start of a protected value.
  const complete = end?.reason === "exited" || end?.reason === "memory_limit";
  const partial = !complete && bytes.length > 0 && bytes.at(-1) !== 10;
  const cut = bytes.length > limit;
  const lines = lastBytes(bytes, limit).split("\n");
  if (partial || lines.at(-1) === "") lines.pop();
  // Prefer whole lines. A single oversized final line can still show its tail after exit.
  if (cut && bytes.at(-limit - 1) !== 10 && (!complete || lines.length > 1)) lines.shift();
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
      if (size !== output.size || end) {
        size = output.size;
        const observedEnd = end;
        const view = await read(observedEnd);
        if (controller.signal.aborted) return;
        const snapshot = { startedAt, view, end: observedEnd };
        if (!isDeepStrictEqual(previous, snapshot)) {
          send?.({ state: "command", snapshot });
          previous = snapshot;
          due = performance.now() + 1000;
        }
        if (observedEnd) return;
      }
      timer = setTimeout(sample, 1000).unref();
    }

    timer = setTimeout(sample, Math.max(0, due - start)).unref();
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
