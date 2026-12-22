import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { finished } from "node:stream/promises";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { type GatewayOptions, problem, toolsFor } from "./tools.ts";

export type { Admission, GatewayOptions } from "./tools.ts";

const address = "127.0.0.1";
const path = "/mcp/v1";
const maxRequestBytes = 1024 * 1024;

function refuse(response: ServerResponse, code: Parameters<typeof problem>[0]) {
  const body = problem(code);
  if (body.status === 401) response.setHeader("www-authenticate", "Bearer");
  response.writeHead(body.status, { "content-type": "application/problem+json" });
  response.end(JSON.stringify(body));
}

async function bodyOf(request: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk)) return undefined;
    size += chunk.length;
    if (size > maxRequestBytes) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function handle(request: IncomingMessage, response: ServerResponse, options: GatewayOptions) {
  const host = `${address}:${request.socket.localPort}`;
  response.setHeader("cache-control", "no-store");
  if (
    request.headers.origin !== undefined ||
    request.headers.host !== host ||
    request.headersDistinct.host?.length !== 1
  ) {
    response.writeHead(403).end();
    return;
  }
  if (request.url !== path) {
    if (request.url === "/mcp/v0") return refuse(response, "client_too_old");
    if (/^\/mcp\/v\d+$/.test(request.url ?? "")) return refuse(response, "unsupported_version");
    response.writeHead(404).end();
    return;
  }
  const token = /^Bearer ([A-Za-z0-9_-]{43,512})$/i.exec(request.headers.authorization ?? "")?.[1];
  if (!token || request.headersDistinct.authorization?.length !== 1) return refuse(response, "unauthenticated");

  // Finish reading before asking for the live fence, so a slow upload cannot hold an earlier grant.
  const body = await bodyOf(request);
  if (!body) {
    response.writeHead(413, { connection: "close" }).end();
    return;
  }
  const admitted = await options.admit(digestBytes(Buffer.from(token)));
  if (!admitted.ok) return refuse(response, admitted.error);
  const run = admitted.value;
  if (request.method !== "POST") {
    response.writeHead(405, { allow: "POST" }).end();
    return;
  }
  let message: unknown;
  try {
    message = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return refuse(response, "invalid_request");
  }
  if (!message || typeof message !== "object" || !("method" in message) || message.method === "subscriptions/listen")
    return refuse(response, "invalid_request");
  const tools = toolsFor(run, options, token, message);
  if (!tools.ok) return refuse(response, tools.error);
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === "string" && (key === "accept" || key === "content-type" || key.startsWith("mcp-")))
      headers.set(key, value);
  }
  const handler = createMcpHandler(() => tools.value.server);
  const controller = new AbortController();
  response.on("close", () => controller.abort());
  try {
    const reply = await handler.fetch(
      new Request(`http://${host}${path}`, { method: "POST", headers, signal: controller.signal }),
      { parsedBody: message },
    );
    const bytes = Buffer.from(await reply.arrayBuffer());
    response.writeHead(reply.status, Object.fromEntries(reply.headers)).end(bytes);
    if (tools.value.listed && reply.status === 200 && options.discovered) {
      await finished(response);
      await options.discovered(run.fence);
    }
  } finally {
    await handler.close();
  }
}

/** Bind only on IPv4 loopback. A zero port lets the OS allocate a free address. */
export async function serveGateway(options: GatewayOptions, port = 0) {
  const server = createServer((request, response) => {
    handle(request, response, options).catch(() => {
      if (response.headersSent) response.destroy();
      else refuse(response, "POLICY_STORE_UNAVAILABLE");
    });
  });
  const url = await new Promise<string>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, address, () => {
      const bound = server.address();
      if (!bound || typeof bound === "string") return reject(new Error("No gateway address"));
      resolve(`http://${address}:${bound.port}${path}`);
    });
  });
  return {
    url,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
