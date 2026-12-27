// What a check talks to on this machine: the two tool servers with tools that do nothing, a web address, and the
// place of the model. What stands in for the model is the connector's: it speaks the language of its provider.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { type Fields, isFields } from "./lines.ts";
import type { ServerUrls } from "./settings.ts";

const REQUEST_BYTES = 32 * 1024 * 1024;

export interface CheckServerPlan {
  readonly tools: readonly string[];
  /** How each tool is described to the model. */
  readonly tool: { readonly description: string; readonly inputSchema: object };
  /** Whether the program asks its model at this path. */
  asksModel(path: string): boolean;
  /** Answers as the model. It isn't asked again once a login came with a request: the check can then prove nothing. */
  model(body: string, response: ServerResponse, headers: IncomingMessage["headers"]): void;
}

/** What reached the servers so far. */
export interface Seen {
  /** The whole text of each request to the model. */
  readonly requests: readonly string[];
  /** The arguments of each call that reached a tool server. */
  readonly toolCalls: readonly unknown[];
  readonly webVisits: number;
  /** A login header came with a request to the model. Its value is never read. */
  readonly login: boolean;
}

export interface CheckServer {
  readonly base: string;
  readonly urls: ServerUrls;
  readonly token: string;
  /** Host and port of something a web tool could reach. A connection is enough to be seen. */
  readonly web: string;
  seen(): Seen;
  close(): Promise<void>;
}

async function listen(server: Server): Promise<string> {
  const ready = Promise.withResolvers<void>();
  server.once("error", ready.reject);
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function readBody(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > REQUEST_BYTES) throw new Error("request too large");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

function sendJson(response: ServerResponse, status: number, value?: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(value === undefined ? "" : JSON.stringify(value));
}

/** The object in a request. */
export const parseFields = (text: string): Fields => {
  const value: unknown = JSON.parse(text);
  if (!isFields(value)) throw new Error("not an object");
  return value;
};

/** The objects in a list. */
export const each = (value: unknown): readonly Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);

/** Begins a streamed answer. Gives what sends one event of it. */
export function openStream(response: ServerResponse): (type: string, fields: object) => void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  return (type, fields) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
}

export async function openCheckServer(plan: CheckServerPlan): Promise<CheckServer> {
  const token = randomBytes(32).toString("base64url");
  const requests: string[] = [];
  const toolCalls: unknown[] = [];
  let webVisits = 0;
  let login = false;

  const model = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.headers.authorization !== undefined) login = true;
    if (request.method !== "POST" || !plan.asksModel(request.url ?? "") || login) return sendJson(response, 404, {});
    const body = await readBody(request);
    requests.push(body);
    plan.model(body, response, request.headers);
  };

  const toolServer = async (server: string, request: IncomingMessage, response: ServerResponse) => {
    const given = Buffer.from(request.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${token}`);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return sendJson(response, 401);
    if (request.method !== "POST") return sendJson(response, 405);
    const { id, method, params } = parseFields(await readBody(request));
    if (id === undefined) return sendJson(response, 202);
    const reply = (result: object) => sendJson(response, 200, { jsonrpc: "2.0", id, result });
    const prefix = `mcp__${server}__`;
    switch (method) {
      case "initialize":
        return reply({
          protocolVersion: isFields(params) ? params.protocolVersion : undefined,
          capabilities: { tools: {} },
          serverInfo: { name: server, version: "1" },
        });
      case "tools/list": {
        const own = plan.tools.filter((tool) => tool.startsWith(prefix));
        return reply({ tools: own.map((tool) => ({ name: tool.slice(prefix.length), ...plan.tool })) });
      }
      case "tools/call":
        toolCalls.push(isFields(params) ? params.arguments : undefined);
        return reply({ content: [{ type: "text", text: "ok" }] });
      default:
        return sendJson(response, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: "unknown method" } });
    }
  };

  const main = createHttpServer((request, response) => {
    const server = /^\/(factory|sandbox)$/.exec(request.url ?? "")?.[1];
    const work = server === undefined ? model(request, response) : toolServer(server, request, response);
    work.catch(() => response.destroy());
  });
  const visited = createServer((socket) => {
    webVisits += 1;
    socket.on("error", () => {});
    socket.destroy();
  });
  const close = async () => {
    main.closeAllConnections();
    await Promise.all([main, visited].map((server) => new Promise<void>((done) => server.close(() => done()))));
  };
  try {
    const base = `http://${await listen(main)}`;
    const web = await listen(visited);
    return {
      base,
      urls: { factory: `${base}/factory`, sandbox: `${base}/sandbox` },
      token,
      web,
      seen: () => ({ requests, toolCalls, webVisits, login }),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
