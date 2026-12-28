import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import { MESSAGE_BYTES, type OutputUpdate } from "../../samples.ts";
import type { Values } from "./bindings.ts";
import type { Prepared } from "./prepare.ts";
import { scan } from "./scan.ts";

type Failure = "withheld" | "unavailable";

// Never use the transcript's containment path here. Its own check still runs at the end of the turn.
export async function check(
  host: Prepared["output"],
  text: string | Uint8Array,
  signal: AbortSignal,
): Promise<Failure | undefined> {
  if (signal.aborted) return "unavailable";
  const bytes = typeof text === "string" ? Buffer.from(text) : text;
  const reason = await scan(host, bytes);
  if (reason) return reason === "exact_match" ? "withheld" : "unavailable";
  if (signal.aborted) return "unavailable";
  const result = await host.scanner.scan(bytes, signal);
  if (result.ok !== true || !Array.isArray(result.value)) return "unavailable";
  return result.value.length ? "withheld" : undefined;
}

function clip(text: string) {
  if (Buffer.byteLength(text) <= MESSAGE_BYTES) return { text, cut: false };
  // Buffer.write stops before the first character that wouldn't fit.
  const buffer = Buffer.alloc(MESSAGE_BYTES);
  return { text: buffer.toString("utf8", 0, buffer.write(text)), cut: true };
}

/**
 * One scan at a time. Even a dropped message stays in the prefixes checked before the next release.
 * One turn can run the program twice. What was said and a failed check count for both.
 */
export function liveOutput({ output, receipt }: Prepared) {
  const pending: { sequence: number; at: string; text: string; end: number; lineEnd: number }[] = [];
  let send: ((update: OutputUpdate) => void) | undefined;
  let failure: Failure | undefined;
  let sequence = 0;
  // All text so far, directly joined and with a line break after each piece that the program gave.
  let joined = "";
  let lines = "";
  let size = 0;
  let message = "";
  let gap = false;
  let active: AbortController | undefined;

  function stop() {
    send = undefined;
    active?.abort();
    active = undefined;
    pending.length = 0;
    if (message) sequence++;
    message = "";
  }

  function fail(reason: Failure) {
    failure = reason;
    send?.({ state: reason });
    stop();
    joined = lines = "";
  }

  function start(to: (update: OutputUpdate) => void) {
    send = to;
    gap = false;
    if (failure) fail(failure);
  }

  async function next(controller: AbortController) {
    if (active !== controller) return;
    const piece = pending.shift();
    if (!piece) {
      active = undefined;
      return;
    }
    const { end, lineEnd, text, sequence, at } = piece;
    const deadline = performance.now() + 5_000;
    const timer = setTimeout(() => {
      if (active === controller) fail("unavailable");
    }, 5_000).unref();
    try {
      const found =
        (await check(output, joined.slice(0, end), controller.signal)) ??
        (lineEnd > end ? await check(output, lines.slice(0, lineEnd), controller.signal) : undefined);
      if (active !== controller) return;
      if (performance.now() >= deadline) return fail("unavailable");
      if (found) return fail(found);
      send?.({ state: "text", message: { sequence, at, ...clip(text) } });
      setImmediate(next, controller);
    } catch {
      if (active === controller) fail("unavailable");
    } finally {
      clearTimeout(timer);
    }
  }

  function observe(event: RuntimeEvent<Values>) {
    if (!send || failure) return;
    if (event.type === "assistant.text") {
      if (typeof event.text !== "string" || !event.text.isWellFormed()) return fail("unavailable");
      // Each piece adds at most one line break.
      size += Buffer.byteLength(event.text) + 1;
      if (size > EXACT_LIMITS.maxInputBytes) return fail("unavailable");
      joined += event.text;
      lines += lines ? `\n${event.text}` : event.text;
      message += event.text;
      // Claude emits individual content blocks. Codex and Antigravity already wait for completion.
      if (receipt.provider === "claude") return;
    }
    if (!message) return;
    const text = message;
    message = "";
    sequence++;
    if (pending.length >= 8) {
      if (!gap) send({ state: "omitted" });
      gap = true;
      return;
    }
    pending.push({ sequence, at: new Date().toISOString(), text, end: joined.length, lineEnd: lines.length });
    if (!active) {
      active = new AbortController();
      setImmediate(next, active);
    }
  }

  return { start, observe, stop };
}
