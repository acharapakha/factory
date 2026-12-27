import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import { MESSAGE_BYTES, type OutputUpdate } from "../../samples.ts";
import type { Values } from "./bindings.ts";
import type { Prepared } from "./prepare.ts";
import { scan } from "./scan.ts";

type Failure = "withheld" | "unavailable";

// Never use the transcript's containment path here. Its own check still runs at the end of the turn.
async function check(host: Prepared["output"], text: string, signal: AbortSignal): Promise<Failure | undefined> {
  if (signal.aborted) return "unavailable";
  const bytes = Buffer.from(text);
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

/** One scan at a time. Even a dropped message stays in the prefixes checked before the next release. */
export function liveOutput({ output, receipt }: Prepared, send: (update: OutputUpdate) => void) {
  const pending: { sequence: number; at: string; text: string; end: number; lineEnd: number }[] = [];
  let sequence = 0;
  let joined = "";
  let lines = "";
  let bytes = 0;
  let blocks = "";
  let stopped = false;
  let gap = false;
  let scanning = false;
  let active: AbortController | undefined;
  let timer: NodeJS.Timeout | undefined;

  function stop(reason?: Failure) {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    active?.abort();
    pending.length = 0;
    blocks = joined = lines = "";
    if (reason) send({ state: reason });
  }

  async function next() {
    const piece = pending.shift();
    if (!piece) {
      scanning = false;
      return;
    }
    const { end, lineEnd, text, sequence, at } = piece;
    const controller = new AbortController();
    active = controller;
    const deadline = performance.now() + 5_000;
    timer = setTimeout(() => stop("unavailable"), 5_000).unref();
    try {
      const failure =
        (await check(output, joined.slice(0, end), controller.signal)) ??
        (sequence > 1 ? await check(output, lines.slice(0, lineEnd), controller.signal) : undefined);
      if (stopped) return;
      if (performance.now() >= deadline) return stop("unavailable");
      if (failure) return stop(failure);
      send({ state: "text", message: { sequence, at, ...clip(text) } });
      setImmediate(next);
    } catch {
      stop("unavailable");
    } finally {
      clearTimeout(timer);
      active = undefined;
    }
  }

  function observe(event: RuntimeEvent<Values>) {
    if (stopped) return;
    if (event.type === "assistant.text") {
      if (typeof event.text !== "string" || !event.text.isWellFormed()) return stop("unavailable");
      bytes += Buffer.byteLength(event.text);
      if (bytes + sequence > EXACT_LIMITS.maxInputBytes) return stop("unavailable");
      blocks += event.text;
      // Claude emits individual content blocks. Codex and Antigravity already wait for completion.
      if (receipt.provider === "claude") return;
    }
    if (!blocks) return;
    const text = blocks;
    blocks = "";
    joined += text;
    lines += sequence ? `\n${text}` : text;
    sequence++;
    if (pending.length >= 8) {
      if (!gap) send({ state: "omitted" });
      gap = true;
      return;
    }
    pending.push({ sequence, at: new Date().toISOString(), text, end: joined.length, lineEnd: lines.length });
    if (!scanning) {
      scanning = true;
      setImmediate(next);
    }
  }

  return { observe, stop };
}
