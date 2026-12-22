import {
  type CancelResult,
  type LogChunk,
  type OutputScanner,
  SAFE_ID,
  SCAN_UNAVAILABLE_REASON,
} from "@acharapakha/factory-ports/container-runtime";
import { type Client, fail, invalidState, io, type Outcome, ok, record } from "./transport.ts";

export interface ExecStreamOptions {
  readonly id: string;
  readonly containerId: string;
  readonly signal?: AbortSignal;
  readonly scanner?: OutputScanner;
  readonly stdin?: AsyncIterable<Uint8Array> | Uint8Array;
  onOutput(chunk: LogChunk): void | Promise<void>;
  /** Supplied by the owner of the scoped container. Resolves only after termination is confirmed. */
  terminate(): Promise<Outcome<CancelResult>>;
}

type Channel = LogChunk["stream"];
const unavailable = (id: string) => fail({ kind: "scan_unavailable", id, reason: SCAN_UNAVAILABLE_REASON });
const aborted = () => io("exec stream aborted");

// A scanner names the encoding it found. Any other text could hold what it matched.
const encodings = ["raw", "utf8", "base64", "base64url", "hex", "url"];

function output(options: ExecStreamOptions, overlap: number) {
  const tails: Record<Channel, Uint8Array> = { stdout: new Uint8Array(), stderr: new Uint8Array() };
  const { containerId: id, scanner } = options;
  const scan = scanner?.scan.bind(scanner);
  const onMatch = scanner?.onMatch?.bind(scanner);
  return async (stream: Channel, chunk?: Uint8Array): Promise<Outcome<void>> => {
    if (options.signal?.aborted) return aborted();
    if (!scan) {
      if (chunk) await options.onOutput({ stream, chunk: new Uint8Array(chunk) });
      return ok(undefined);
    }
    const window = chunk ? Buffer.concat([tails[stream], chunk]) : tails[stream];
    if (!window.length) return ok(undefined);
    try {
      const result = scan(new Uint8Array(window));
      if (result.kind === "blocked") {
        const encoding = encodings.includes(result.encoding) ? result.encoding : "unknown";
        try {
          onMatch?.({ stream, containerId: id, encoding });
        } catch {
          // A diagnostic callback cannot change the scan decision.
        }
        return fail({ kind: "output_secret_blocked", id, encoding });
      }
      if (result.kind !== "clean") return unavailable(id);
    } catch {
      return unavailable(id);
    }
    const count = chunk ? Math.max(0, window.length - overlap) : window.length;
    // A view would expose the retained bytes through its backing ArrayBuffer.
    tails[stream] = window.subarray(count);
    if (count && !options.signal?.aborted)
      await options.onOutput({ stream, chunk: new Uint8Array(window.subarray(0, count)) });
    return ok(undefined);
  };
}

/** Decode the wire incrementally. Never allocate from the daemon's declared frame length. */
export async function* frames(body: AsyncIterable<Uint8Array>): AsyncGenerator<LogChunk, void> {
  const header = Buffer.alloc(8);
  let filled = 0;
  let remaining = 0;
  let stream: Channel = "stdout";
  for await (const bytes of body) {
    let offset = 0;
    while (offset < bytes.length) {
      if (!remaining) {
        const n = Math.min(8 - filled, bytes.length - offset);
        header.set(bytes.subarray(offset, offset + n), filled);
        offset += n;
        filled += n;
        if (filled < 8) continue;
        if ((header[0] !== 1 && header[0] !== 2) || header.readUIntBE(1, 3) !== 0)
          throw new Error("invalid Docker stream header");
        stream = header[0] === 1 ? "stdout" : "stderr";
        remaining = header.readUInt32BE(4);
        filled = 0;
        continue;
      }
      const n = Math.min(remaining, bytes.length - offset);
      yield { stream, chunk: bytes.subarray(offset, offset + n) };
      offset += n;
      remaining -= n;
    }
  }
  if (filled || remaining) throw new Error("truncated Docker stream");
}

async function demux(body: AsyncIterable<Uint8Array>, emit: ReturnType<typeof output>): Promise<Outcome<void>> {
  for await (const { stream, chunk } of frames(body)) {
    const result = await emit(stream, chunk);
    if (!result.ok) return result;
  }
  const stdout = await emit("stdout");
  return stdout.ok ? emit("stderr") : stdout;
}

/** The exit code of an exec, only if it is this exec, it ran and it has ended. */
export async function execOutcome(
  client: Client,
  id: string,
  containerId: string,
  signal?: AbortSignal,
): Promise<Outcome<number>> {
  const inspected = await client.call("inspectExec", id, "GET", `/exec/${id}/json`, undefined, signal);
  if (!inspected.ok) return inspected;
  if (!record(inspected.value)) return io("invalid exec inspection");
  const { ID, ContainerID, Pid, Running, ExitCode } = inspected.value;
  if (ID !== id || ContainerID !== containerId) return io("the exec reads back as another one");
  if (Running === true) return invalidState(id);
  if (Running === false && Pid === 0)
    return fail({ kind: "exec_failed", id, reason: "daemon did not start the process" });
  if (
    Running !== false ||
    typeof Pid !== "number" ||
    !Number.isSafeInteger(Pid) ||
    Pid < 1 ||
    typeof ExitCode !== "number" ||
    !Number.isSafeInteger(ExitCode) ||
    ExitCode < 0
  )
    return io("invalid exec inspection");
  return ok(ExitCode);
}

export function execStreams() {
  const started = new Set<string>();
  return async (connect: () => Promise<Outcome<Client>>, options: ExecStreamOptions): Promise<Outcome<number>> => {
    const { id, containerId, scanner, signal, stdin } = options;
    if (typeof id !== "string" || typeof containerId !== "string" || !SAFE_ID.test(id) || !SAFE_ID.test(containerId))
      return fail({ kind: "invalid_spec", field: "id", reason: "invalid exec or container identifier" });
    if (signal?.aborted) return aborted();
    const overlap = scanner?.overlapBytes ?? 16384;
    if (
      scanner !== undefined &&
      (!scanner ||
        !Number.isSafeInteger(overlap) ||
        overlap <= 0 ||
        typeof scanner.scan !== "function" ||
        (scanner.onMatch !== undefined && typeof scanner.onMatch !== "function"))
    )
      return unavailable(containerId);
    const emit = output(options, overlap);
    const connection = await connect();
    if (!connection.ok) return connection;
    if (signal?.aborted) return aborted();
    if (started.has(id)) return invalidState(id);
    const client = connection.value;
    started.add(id);
    const response = await client.open("startExec", id, {
      method: "POST",
      path: `/exec/${id}/start`,
      body: { Detach: false, Tty: false },
      upgrade: true,
      ...(signal && { signal }),
      ...(stdin !== undefined && { stdin }),
    });
    const streamed = response.ok
      ? await demux(response.value.body, emit).catch(() => io("exec stream failed"))
      : response;
    const result = streamed.ok ? await execOutcome(client, id, containerId, signal) : streamed;
    const rejected = !response.ok && response.error.kind === "invalid_state";
    if (!signal?.aborted && (result.ok || result.error.kind === "exec_failed" || rejected)) return result;

    try {
      const stopped = await options.terminate();
      if (stopped.ok && stopped.value.terminated === true) return result.ok ? aborted() : result;
    } catch {
      // An exception cannot confirm a stop and may contain private diagnostic data.
    }
    return fail({
      kind: "termination_unconfirmed",
      id: containerId,
      reason: "could not confirm container termination",
    });
  };
}
