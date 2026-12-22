import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { EXACT_LIMITS, scanExact } from "@acharapakha/factory-platform-scan";
import { SECRET_NAME, type SecretStore } from "@acharapakha/factory-ports/secret-store";
import type { RuntimeEvent, RuntimeValues } from "@acharapakha/factory-ports/worker-runtime";

export type SessionOutput =
  | { readonly kind: "transcript"; readonly events: AsyncIterable<RuntimeEvent<RuntimeValues>> }
  | {
      readonly kind: "journal" | "artifact" | "log";
      readonly byteLength: number;
      readonly chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
    };

export type OutputReason = "incomplete" | "overflow" | "values_unavailable" | "scan_failed" | "exact_match";

export interface OutputHost {
  readonly projectId: string;
  readonly store: Pick<SecretStore, "list" | "get">;
  /** Trusted snapshot at release, including every value replaced during this output interval. */
  activeValues(): {
    readonly provider: readonly Uint8Array[];
    readonly rotated: readonly Uint8Array[];
    readonly runToken: Uint8Array;
  };
  /** Private content destinations bound to this run and its access controls. */
  release(kind: Exclude<SessionOutput["kind"], "log">, bytes: Uint8Array): Promise<void>;
  quarantine(bytes: Uint8Array): Promise<void>;
  contain(reason: OutputReason): Promise<void>;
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
        if (!started || typeof text !== "string" || !text.isWellFormed()) return "incomplete";
        const failure = payload.append(text);
        if (failure) return failure;
        break;
      }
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

function check(bytes: Uint8Array, values: readonly Uint8Array[]): OutputReason | undefined {
  try {
    const result = scanExact(bytes, values);
    if (!result.ok) return result.error.kind === "too-many-findings" ? "exact_match" : "scan_failed";
    return result.value.length === 0 ? undefined : "exact_match";
  } catch {
    return "scan_failed";
  }
}

async function scan(host: OutputHost, bytes: Uint8Array): Promise<OutputReason | undefined> {
  try {
    const { projectId, store } = host;
    if (typeof projectId !== "string" || projectId.includes("/") || !SECRET_NAME.test(projectId))
      return "values_unavailable";
    const prefix = `contained/${projectId}/`;
    const names = await store.list();
    if (names.ok !== true || !Array.isArray(names.value)) return "values_unavailable";
    const batch: Uint8Array[] = [];
    function add(value: Uint8Array): OutputReason | undefined {
      if (!(value instanceof Uint8Array) || value.byteLength === 0) return "values_unavailable";
      batch.push(value);
      if (batch.length < EXACT_LIMITS.maxValues) return undefined;
      const failure = check(bytes, batch);
      batch.length = 0;
      return failure;
    }
    for (const name of names.value) {
      if (typeof name !== "string" || !SECRET_NAME.test(name)) return "values_unavailable";
      if (!name.startsWith(prefix)) continue;
      const secret = await store.get(name);
      if (secret.ok !== true) return "values_unavailable";
      const failure = add(secret.value.reveal());
      if (failure) return failure;
    }

    const { provider, rotated, runToken } = host.activeValues();
    if (!Array.isArray(provider) || provider.length === 0 || !Array.isArray(rotated)) return "values_unavailable";
    for (const values of [provider, rotated, [runToken]]) {
      for (const value of values) {
        const failure = add(value);
        if (failure) return failure;
      }
    }
    return batch.length === 0 ? undefined : check(bytes, batch);
  } catch {
    return "values_unavailable";
  }
}

async function withhold(
  host: OutputHost,
  bytes: Uint8Array,
  reason: OutputReason,
): Promise<Result<never, OutputError>> {
  let kind: OutputError["kind"] = reason;
  try {
    await host.quarantine(bytes);
  } catch {
    kind = "quarantine_failed";
  }
  try {
    await host.contain(reason);
  } catch {
    kind = "containment_failed";
  }
  return err({ kind });
}

/** One complete logical output. Only fixed fields and counters can leave the host in the result. */
export async function handleOutput(
  host: OutputHost,
  input: SessionOutput,
): Promise<Result<OutputSummary, OutputError>> {
  let payload: Payload | undefined;
  try {
    const kind = input.kind;
    if (kind === "transcript") {
      payload = new Payload(EXACT_LIMITS.maxInputBytes);
      const failure = await transcript(input.events, payload);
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

    const bytes = payload.bytes;
    const failure = await scan(host, bytes);
    if (failure) return withhold(host, bytes, failure);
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
