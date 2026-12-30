import { jest, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { Server } from "node:http";
import { Duplex, Readable } from "node:stream";
import { httpHandler, startHttp } from "../../src/bindings/http.ts";
import { fixtureCleanups } from "./folder.ts";

export const baseUrl = "http://127.0.0.1:8080";

export async function inMemoryListener(
  options: Omit<Parameters<typeof startHttp>[0], "host" | "port">,
  bindings: Parameters<typeof startHttp>[1],
) {
  const listen = spyOn(Server.prototype, "listen").mockImplementation(function (this: Server) {
    queueMicrotask(() => this.emit("listening"));
    return this;
  });
  try {
    const server = await startHttp({ host: "127.0.0.1", port: 8080, ...options }, bindings);
    fixtureCleanups.push(() => server.close());
    return server;
  } finally {
    listen.mockRestore();
  }
}

export function exchange(server: Server, input: string) {
  let response = "";
  const continued = Promise.withResolvers<void>();
  const socket = Object.assign(
    new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        response += chunk.toString();
        if (response.startsWith("HTTP/1.1 100 Continue\r\n\r\n")) continued.resolve();
        done();
      },
    }),
    {
      localAddress: "127.0.0.1",
      localPort: 8080,
      setTimeout() {},
      destroySoon(this: Duplex) {
        this.once("finish", () => this.destroy());
        this.end();
      },
    },
  );
  fixtureCleanups.push(() => socket.destroy());
  const closed = Promise.withResolvers<string>();
  socket.once("close", () => closed.resolve(response));
  server.emit("connection", socket);
  socket.emit("data", Buffer.from(input));
  return { socket, reply: closed.promise, continued: continued.promise };
}

// Keep requests in memory, including duplicate header lines that fetch would combine.
export function service(...args: Parameters<typeof httpHandler>) {
  jest.useFakeTimers({ doNotFake: ["performance"] });
  fixtureCleanups.push(() => {
    jest.useRealTimers();
  });
  const handle = httpHandler(...args);
  function begin(path: string, init: RequestInit = {}, duplicate: Record<string, string[]> = {}) {
    const url = new URL(path, baseUrl);
    const body = typeof init.body === "string" ? init.body : "";
    const headers = new Headers(init.headers);
    if (!headers.has("host")) headers.set("host", url.host);
    if (body && !headers.has("transfer-encoding") && !headers.has("content-length"))
      headers.set("content-length", String(Buffer.byteLength(body)));
    const request = Object.assign(new Readable({ read() {} }), {
      method: init.method ?? "GET",
      url: url.pathname + url.search,
      socket: { localAddress: "127.0.0.1", remoteAddress: "127.0.0.1", localPort: 8080 },
      headers: Object.fromEntries(headers),
      headersDistinct: { ...Object.fromEntries(Array.from(headers, ([key, value]) => [key, [value]])), ...duplicate },
      trailers: {},
    });
    fixtureCleanups.push(() => request.destroy());

    const output = new Headers();
    let answer: Response | undefined;
    const continued = Promise.withResolvers<void>();
    const response = Object.assign(new EventEmitter(), {
      destroyed: false,
      headersSent: false,
      destroy() {
        this.destroyed = true;
      },
      writeContinue: continued.resolve,
      setHeader(name: string, value: string) {
        output.set(name, value);
      },
      writeHead(status: number, fields: Record<string, string>) {
        this.headersSent = true;
        for (const [key, value] of Object.entries(fields)) output.set(key, value);
        return {
          end(text: string, done?: () => void) {
            answer = new Response(text, { status, headers: output });
            done?.();
          },
        };
      },
    });
    const reply = handle(request, response).then(() => {
      if (!answer) throw new Error("Connection closed");
      return answer;
    });
    function finish() {
      if (body) request.push(Buffer.from(body));
      request.push(null);
    }
    return { reply, continued: continued.promise, request, finish };
  }

  function send(path: string, init?: RequestInit, duplicate?: Record<string, string[]>) {
    const { reply, finish } = begin(path, init, duplicate);
    finish();
    return reply;
  }
  return Object.assign(send, { begin });
}

export function serveSdk(...args: Parameters<typeof httpHandler>) {
  const send = service(...args);
  const stub = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      (input: URL | RequestInfo, init?: RequestInit) =>
        send(input instanceof Request ? input.url : String(input), init),
      { preconnect: fetch.preconnect },
    ),
  );
  fixtureCleanups.push(() => {
    stub.mockRestore();
  });
  return send;
}
