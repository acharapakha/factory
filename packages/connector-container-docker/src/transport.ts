import { promises as fs } from "node:fs";
import { request } from "node:http";
import { userInfo } from "node:os";
import { isAbsolute, join } from "node:path";
import { addAbortSignal } from "node:stream";
import type { ContainerRuntimeError, ContainerRuntimeResult } from "@acharapakha/factory-ports/container-runtime";

export type Outcome<T> = ContainerRuntimeResult<T>;
export const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
export const fail = (error: ContainerRuntimeError): Outcome<never> => ({ ok: false, error });
export const io = (message: string, statusCode: number | null = null) => fail({ kind: "io", statusCode, message });
export const invalidState = (id: string) =>
  fail({ kind: "invalid_state", id, expected: "running container and available exec", actual: "unavailable" });

export interface EngineRequest {
  readonly socketPath: string;
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly upgrade?: boolean;
}

export interface EngineResponse {
  readonly statusCode: number;
  readonly contentType?: string;
  readonly body: AsyncIterable<Uint8Array>;
}

export type EngineTransport = (request: EngineRequest) => Promise<EngineResponse>;

interface HostFiles {
  isSocket(path: string): Promise<boolean>;
  readdir(path: string): Promise<string[]>;
  readFile(path: string): Promise<string>;
  readAcl?(path: string): Promise<string>;
}

export interface DockerEngineOptions {
  readonly socketPath?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Trusted local image containing /bin/true for hosts that cannot read AppArmor policy. */
  readonly probeImageId?: string;
  /** Deadline for each daemon reply, excluding successful exec output. Defaults to 10 seconds. */
  readonly timeoutMs?: number;
  readonly transport?: EngineTransport;
  readonly fs?: HostFiles;
  readonly sensitiveValues?: readonly string[];
}

export const hostFiles: HostFiles = {
  isSocket: async (path) => {
    try {
      return (await fs.stat(path)).isSocket();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
      throw error;
    }
  },
  readdir: (path) => fs.readdir(path),
  readFile: (path) => fs.readFile(path, "utf8"),
};

export async function resolveSocket(options: DockerEngineOptions): Promise<Outcome<string>> {
  const files = options.fs ?? hostFiles;
  const unsupported = () =>
    fail({
      kind: "unsupported",
      capability: "local-unix-socket-only",
      reason: "expected an absolute local Unix socket path",
    });
  let path = options.socketPath;
  if (path === undefined) {
    const host = options.env?.DOCKER_HOST;
    if (host !== undefined) {
      if (typeof host !== "string" || !host.startsWith("unix:///")) return unsupported();
      path = host.slice("unix://".length);
    } else {
      // userInfo reads the effective user's home from the OS, independently of HOME.
      const desktop = join(userInfo().homedir, ".orbstack/run/docker.sock");
      if (await files.isSocket(desktop)) return ok(desktop);
      path = "/var/run/docker.sock";
    }
  }
  if (typeof path !== "string" || !isAbsolute(path) || path.startsWith("//") || /[?#\0\r\n]/.test(path))
    return unsupported();
  if (!(await files.isSocket(path)))
    return fail({ kind: "unavailable", reason: "Docker socket missing or not a socket" });
  return ok(path);
}

export const httpTransport: EngineTransport = ({ socketPath, method, path, body, signal, upgrade }) =>
  new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      socketPath,
      method,
      path,
      signal,
      agent: false,
      headers: {
        ...(data !== undefined && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) }),
        ...(upgrade && { Connection: "Upgrade", Upgrade: "tcp" }),
      },
    });
    req.on("error", reject);
    req.on("response", (response) => resolve({ statusCode: response.statusCode ?? 0, body: response }));
    req.on("upgrade", (response, socket, head) => {
      if (!upgrade || response.statusCode !== 101) {
        socket.destroy();
        reject(new Error("unexpected upgrade"));
        return;
      }
      if (head.length) socket.unshift(head);
      if (signal) addAbortSignal(signal, socket);
      resolve({ statusCode: 101, body: socket });
    });
    req.end(data);
  });

const success = {
  version: [200],
  info: [200],
  inspectImage: [200],
  inspectContainer: [200],
  inspectNetwork: [200],
  createContainer: [201],
  createNetwork: [201],
  removeNetwork: [204],
  start: [204, 304],
  startProbe: [204],
  stop: [204, 304],
  kill: [204],
  remove: [204],
  createExec: [201],
  startExec: [101, 200],
  inspectExec: [200],
  logs: [200],
} satisfies Record<string, number[]>;
type Operation = keyof typeof success;

const lowerEscapes = (text: string) => text.replace(/%../g, (part) => part.toLowerCase());

export function redact(text: string, values: readonly string[]): string {
  let result = text.replace(/(https?:\/\/)[^\s/]*@/gi, "$1[redacted]@");
  const variants = new Map<string, string | RegExp>();
  for (const value of values) {
    if (!value) continue;
    const bytes = Buffer.from(value);
    const hex = bytes.toString("hex");
    const encoded = encodeURIComponent(value.toWellFormed());
    const form = new URLSearchParams({ v: value }).toString().slice(2);
    for (const variant of [
      value,
      bytes.toString("base64"),
      bytes.toString("base64").replace(/=+$/, ""),
      bytes.toString("base64url"),
      encoded,
      lowerEscapes(encoded),
      form,
      lowerEscapes(form),
    ]) {
      if (!variants.has(variant)) variants.set(variant, variant);
    }
    variants.set(hex, new RegExp(hex, "gi"));
  }
  for (const [, variant] of [...variants].sort(([a], [b]) => b.length - a.length))
    result = result.replaceAll(variant, "[redacted]");
  return result;
}

/** Interpret the status in the context of the operation. Only exec start can upgrade. */
export function daemonAnswer(
  operation: Operation,
  id: string,
  response: EngineResponse,
  values: readonly string[] = [],
): Promise<Outcome<EngineResponse>> {
  return bounded(operation, defaultTimeoutMs, undefined, () => interpret(operation, id, response, values));
}

async function interpret(
  operation: Operation,
  id: string,
  response: EngineResponse,
  values: readonly string[] = [],
): Promise<Outcome<EngineResponse>> {
  const status = response.statusCode;
  if (success[operation].includes(status)) return ok(response);
  if (status === 404) {
    if (operation === "inspectImage" || operation === "createContainer")
      return fail({ kind: "image_not_found", image: id });
    if (operation === "inspectExec" || operation === "startExec") return invalidState(id);
    if (operation !== "version" && operation !== "info")
      return fail({
        kind: "not_found",
        resource:
          operation === "inspectNetwork" || operation === "removeNetwork" || operation === "createNetwork"
            ? "network"
            : "container",
        id,
      });
  }
  if (status === 409) {
    if (operation === "createContainer" || operation === "createNetwork")
      return fail({ kind: "conflict", resource: operation === "createNetwork" ? "network" : "container", name: id });
    if (operation === "kill" || operation === "remove" || operation === "createExec" || operation === "startExec")
      return invalidState(id);
  }
  if (operation === "removeNetwork" && status === 403) return fail({ kind: "network_in_use", id });
  if (operation === "logs" && status === 501)
    return fail({ kind: "unsupported", capability: "logs", reason: "logging driver does not support reading" });
  const data = await readJson(response);
  const message =
    data.ok && record(data.value) && typeof data.value.message === "string"
      ? data.value.message
      : "Docker request failed";
  const safe = redact(message, values);
  if ((operation === "start" && (status === 400 || status === 500)) || (operation === "startProbe" && status === 400))
    return fail({ kind: "start_failed", id, exit: { exitCode: null, oomKillSeen: false, error: safe } });
  return io(safe, status);
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

async function readJson(response: EngineResponse): Promise<Outcome<unknown>> {
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) return io("invalid Docker response", response.statusCode);
      chunks.push(chunk);
    }
    return ok(size === 0 ? null : JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(chunks))));
  } catch (error) {
    if (isTimeout(error)) throw error;
    return io("invalid Docker response", response.statusCode);
  }
}

export function transportFailure(error: unknown): Outcome<never> {
  const code = error instanceof Error && "code" in error ? error.code : null;
  return fail({
    kind: "unavailable",
    reason: code === "EACCES" || code === "ECONNREFUSED" || code === "ENOENT" ? code : "Docker transport unavailable",
  });
}

const defaultTimeoutMs = 10_000;

async function bounded<T>(
  operation: Operation,
  timeoutMs: number,
  caller: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<Outcome<T>>,
): Promise<Outcome<T>> {
  const deadline = new AbortController();
  const signal = caller ? AbortSignal.any([caller, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const cancelled = Promise.withResolvers<never>();
  const abort = () => cancelled.reject(signal.reason);
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", abort);
    // Bound substituted transports too, even if they ignore the signal.
    const result = await Promise.race([cancelled.promise, run(signal)]);
    // Status-only errors can leave an unread HTTP body.
    if (!result.ok) deadline.abort();
    return result;
  } catch (error) {
    if (deadline.signal.aborted || isTimeout(error)) return fail({ kind: "timeout", operation, timeoutMs });
    return transportFailure(error);
  } finally {
    signal.removeEventListener("abort", abort);
    clearTimeout(timer);
  }
}

export function client(options: DockerEngineOptions, socketPath: string) {
  const transport = options.transport ?? httpTransport;
  function send<T>(
    operation: Operation,
    id: string,
    request: Omit<EngineRequest, "socketPath">,
    read: (response: EngineResponse) => Promise<Outcome<T>>,
  ): Promise<Outcome<T>> {
    return bounded(operation, options.timeoutMs ?? defaultTimeoutMs, request.signal, async (signal) => {
      const response = await transport({ ...request, socketPath, signal });
      const reply = await interpret(operation, id, response, options.sensitiveValues);
      return reply.ok ? read(reply.value) : reply;
    });
  }

  function call(
    operation: Operation,
    id: string,
    method: EngineRequest["method"],
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<Outcome<unknown>> {
    return send(operation, id, { method, path, body, ...(signal && { signal }) }, readJson);
  }

  function startExec(id: string, signal?: AbortSignal) {
    return send(
      "startExec",
      id,
      {
        method: "POST",
        path: `/exec/${id}/start`,
        body: { Detach: false, Tty: false },
        upgrade: true,
        ...(signal && { signal }),
      },
      async (response) => ok(response),
    );
  }
  return { call, startExec };
}
export type Client = ReturnType<typeof client>;

export async function connect(options: DockerEngineOptions): Promise<Outcome<Client>> {
  const socket = await resolveSocket(options).catch(transportFailure);
  return socket.ok ? ok(client(options, socket.value)) : socket;
}
