import { spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { createRegistry, environmentBinding } from "../src/index.ts";

const cleanups: (() => unknown)[] = [];

export function registerCliCleanup(cleanup: () => unknown) {
  cleanups.push(cleanup);
}

export async function closeCliFixtures() {
  const errors: unknown[] = [];
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
}

// A fixture sends plain strings. The SDK assigns identifier brands after reading the response.
export type Wire<T> = T extends string
  ? T extends object
    ? string
    : T
  : T extends object
    ? { [K in keyof T]: Wire<T[K]> }
    : T;

export function clock() {
  let time = 0;
  return {
    now: () => time,
    async pause(ms: number) {
      time += ms;
    },
  };
}

export async function factoryEnvironment(baseUrl: string) {
  const state = await mkdtemp(join(tmpdir(), "factory-cli-"));
  registerCliCleanup(() => rm(state, { recursive: true, force: true }));
  return { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: state, FACTORY_TOKEN: "synthetic-alice" };
}

export async function runRegistry(
  registry: Pick<ReturnType<typeof createRegistry>, "run">,
  args: readonly string[],
  answers?: string[],
  piped?: string,
  out = new PassThrough(),
) {
  const input = Object.assign(new PassThrough(), { isTTY: answers !== undefined });
  if (piped !== undefined) input.end(piped);
  const err = new PassThrough();
  let stdout = "";
  let stderr = "";
  out.on("data", (chunk) => {
    stdout += chunk;
  });
  err.on("data", (chunk) => {
    stderr += chunk;
    if (answers && /[?:] $/.test(String(chunk))) {
      const line = answers.shift();
      queueMicrotask(() => (line === undefined ? input.end() : input.write(`${line}\n`)));
    }
  });
  try {
    const status = await registry.run(args, { input, out, err });
    return { status, stdout, stderr };
  } finally {
    input.destroy();
    out.destroy();
    err.destroy();
  }
}

export function cli(env: NodeJS.ProcessEnv, args: readonly string[], answer?: string, timer = clock()) {
  return runRegistry(
    createRegistry(env, { binding: () => environmentBinding(env), clock: timer }),
    args,
    answer?.split("\n"),
  );
}

export class Reply extends EventEmitter {
  destroyed = false;
  headersSent = false;
  writeContinue() {}
  private status = 200;
  private headers = new Headers();
  private response?: Response;
  setHeader(key: string, value: string) {
    this.headers.set(key, value);
    return this;
  }
  writeHead(status: number, headers: Record<string, string> = {}) {
    this.headersSent = true;
    this.status = status;
    for (const [key, value] of Object.entries(headers)) this.setHeader(key, value);
    return this;
  }
  end(body?: string, done?: () => void) {
    this.response = new Response(body, { status: this.status, headers: this.headers });
    done?.();
  }
  destroy(): never {
    this.destroyed = true;
    throw new TypeError("Connection lost");
  }
  result() {
    if (!this.response) throw new Error("Missing response");
    return this.response;
  }
}
type RequestData = Readable & {
  url: string;
  method: string;
  headers: Record<string, string>;
  headersDistinct: Record<string, string[]>;
  socket: { localAddress: string; localPort: number };
  trailers: Record<string, string>;
  signal: AbortSignal;
};
type Handler = (request: RequestData, response: Reply) => unknown;
const routes = new Map<string, Handler>();
let nextPort = 8090;
// The generated SDK uses global fetch. Each fixture owns a distinct origin, including tests with two APIs.
export function api(handler: Handler) {
  const origin = `http://127.0.0.1:${nextPort++}`;
  if (!routes.size) {
    const network = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          const url = new URL(request.url);
          const handle = routes.get(url.origin);
          if (!handle) throw new Error(`Unexpected API ${url.origin}`);
          const body = await request.text();
          const headers = { ...Object.fromEntries(request.headers), host: url.host };
          const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
            url: url.pathname + url.search,
            method: request.method,
            headers,
            headersDistinct: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value]])),
            socket: { localAddress: url.hostname, localPort: Number(url.port) },
            trailers: {},
            signal: request.signal,
          });
          const response = new Reply();
          await handle(req, response);
          return response.result();
        },
        { preconnect: fetch.preconnect },
      ),
    );
    registerCliCleanup(() => {
      network.mockRestore();
    });
  }
  routes.set(origin, handler);
  registerCliCleanup(() => {
    routes.delete(origin);
  });
  return origin;
}
