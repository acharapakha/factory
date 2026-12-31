import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import type { RuntimeEvent, RuntimeValues } from "@acharapakha/factory-ports/worker-runtime";
import { type ScanHost, type ScanReason, scan, withhold } from "./scan.ts";

export type SessionOutput =
  | { readonly kind: "transcript"; readonly events: AsyncIterable<RuntimeEvent<RuntimeValues>> }
  | {
      readonly kind: "journal" | "artifact" | "log";
      readonly byteLength: number;
      readonly chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
    };

export type OutputReason = "incomplete" | "overflow" | ScanReason;

export interface OutputHost extends ScanHost<OutputReason> {
  /** Private content destinations bound to this run and its access controls. */
  release(kind: Exclude<SessionOutput["kind"], "log">, bytes: Uint8Array): Promise<void>;
}

type OutputSummary = { readonly kind: SessionOutput["kind"]; readonly byteLength: number };
type OutputError = { readonly kind: OutputReason | "quarantine_failed" | "containment_failed" | "release_failed" };

class Payload {
  private readonly limit: number;
  private buffer = Buffer.alloc(0);
  private length = 0;

  constructor(limit: number) {
    this.limit = limit;
  }

  get bytes(): Uint8Array {
    if (this.length === this.buffer.length) return this.buffer;
    const bytes = Buffer.alloc(this.length);
    this.buffer.copy(bytes, 0, 0, this.length);
    return bytes;
  }

  // Copy on arrival. The source can reuse its storage on the next write.
  append(chunk: Uint8Array | string): OutputReason | undefined {
    const end = this.length + Buffer.byteLength(chunk);
    if (end > EXACT_LIMITS.maxInputBytes) return "overflow";
    if (end > this.limit) return "incomplete";
    if (end > this.buffer.length) {
      const capacity = Math.min(this.limit, Math.max(end, this.buffer.length * 2));
      const buffer = Buffer.alloc(capacity);
      this.buffer.copy(buffer, 0, 0, this.length);
      this.buffer = buffer;
    }
    if (typeof chunk === "string") this.buffer.write(chunk, this.length);
    else this.buffer.set(chunk, this.length);
    this.length = end;
    return undefined;
  }

  async read(chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>): Promise<OutputReason | undefined> {
    for await (const chunk of chunks) {
      if (!(chunk instanceof Uint8Array)) return "incomplete";
      const failure = this.append(chunk);
      if (failure) return failure;
    }
    return this.length === this.limit ? undefined : "incomplete";
  }
}

// The runtime owns protocol validation. Only assistant text contributes bytes, with no frame separators.
async function transcript(
  events: AsyncIterable<RuntimeEvent<RuntimeValues>>,
  payload: Payload,
  visible: Payload,
): Promise<OutputReason | undefined> {
  let started = false;
  let ended = false;
  for await (const event of events) {
    if (ended) return "incomplete";
    switch (event.type) {
      case "session.started":
        if (started) return "incomplete";
        started = true;
        break;
      case "assistant.text": {
        const text = event.text;
        // A stop can come before the program named its session. What it still writes is searched too.
        if ((!started && !event.dropped) || typeof text !== "string" || !text.isWellFormed()) return "incomplete";
        const failure = payload.append(text) ?? (event.dropped ? undefined : visible.append(text));
        if (failure) return failure;
        break;
      }
      case "working":
      case "tool.requested":
      case "tool.completed":
      case "usage":
      case "rate_limit_observed":
        if (!started) return "incomplete";
        break;
      case "turn.completed":
        if (!started) return "incomplete";
        ended = true;
        break;
      case "turn.limit":
        ended = true;
        break;
      default:
        return "incomplete";
    }
  }
  return ended ? undefined : "incomplete";
}

/** One complete logical output. Only fixed fields and counters can leave the host in the result. */
export async function handleOutput(
  host: OutputHost,
  input: SessionOutput,
): Promise<Result<OutputSummary, OutputError>> {
  let payload: Payload | undefined;
  let visible: Payload | undefined;
  try {
    const kind = input.kind;
    if (kind === "transcript") {
      payload = new Payload(EXACT_LIMITS.maxInputBytes);
      visible = new Payload(EXACT_LIMITS.maxInputBytes);
      const failure = await transcript(input.events, payload, visible);
      // Dropped text can stand between two halves of a value, so the visible text is searched on its own too.
      const shown = visible.bytes;
      const found = shown.length < payload.bytes.length ? await scan(host, shown) : undefined;
      if (found) return withhold(host, shown, found);
      if (failure) return withhold(host, payload.bytes, failure);
    } else {
      const size = input.byteLength;
      if ((kind !== "journal" && kind !== "artifact" && kind !== "log") || !Number.isSafeInteger(size) || size < 0) {
        return withhold(host, Buffer.alloc(0), "incomplete");
      }
      if (size > EXACT_LIMITS.maxInputBytes) return withhold(host, Buffer.alloc(0), "overflow");
      payload = new Payload(size);
      const failure = await payload.read(input.chunks);
      if (failure) return withhold(host, payload.bytes, failure);
    }

    const failure = await scan(host, payload.bytes);
    if (failure) return withhold(host, payload.bytes, failure);
    // Dropped text ends here: only what the agent showed is stored.
    const { bytes } = visible ?? payload;
    if (kind !== "log") {
      try {
        await host.release(kind, bytes);
      } catch {
        return err({ kind: "release_failed" });
      }
    }
    return ok({ kind, byteLength: bytes.byteLength });
  } catch {
    return withhold(host, payload?.bytes ?? Buffer.alloc(0), "incomplete");
  }
}
