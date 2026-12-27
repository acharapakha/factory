import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { finished } from "node:stream/promises";
import { validateContract, validateFence, validateItemId, validateProjectId } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { defaults, expired, within } from "./limits.ts";
import { clean, type GatewayConfig, type GatewayOptions, problem, toolsFor } from "./tools.ts";

export { type GatewayStoreOptions, gatewayStore } from "../store.ts";
export { type Admission, type GatewayOptions, type ScanFailure, scanJson, scanProblems } from "./tools.ts";

const address = "127.0.0.1";
const path = "/mcp/v1";
const maxRequestBytes = 1024 * 1024;

function refuse(response: ServerResponse, code: Parameters<typeof problem>[0]) {
  const body = problem(code);
  if (body.status === 401) response.setHeader("www-authenticate", "Bearer");
  response.writeHead(body.status, { "content-type": "application/problem+json" });
  response.end(JSON.stringify(body));
}

async function bodyOf(request: IncomingMessage, response: ServerResponse): Promise<Buffer | undefined> {
  if (Number(request.headers["content-length"]) > maxRequestBytes) return undefined;
  if (request.headers.expect?.toLowerCase() === "100-continue") response.writeContinue();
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

async function handle(request: IncomingMessage, response: ServerResponse, options: GatewayConfig) {
  const host = `${address}:${request.socket.localPort}`;
  response.setHeader("cache-control", "no-store");
  if (
    request.headers.origin !== undefined ||
    request.headers.host !== host ||
    request.headersDistinct.host?.length !== 1
  ) {
    response.writeHead(403, { connection: "close" }).end();
    return;
  }
  const token = /^Bearer ([A-Za-z0-9_-]{43,512})$/i.exec(request.headers.authorization ?? "")?.[1];
  if (!token || request.headersDistinct.authorization?.length !== 1) {
    response.setHeader("connection", "close");
    return refuse(response, "unauthenticated");
  }

  // Finish reading before asking for the live fence, so a slow upload cannot hold an earlier grant.
  const body = await within(options.timeouts.body, () => bodyOf(request, response));
  if (body === expired || !body) {
    response.setHeader("connection", "close");
    response.once("finish", () => request.destroy());
    if (body === expired) return refuse(response, "body_timeout");
    // Send the complete refusal immediately. Give in-flight writes a bounded drain before closing
    // so a reset during upload does not hide the 413 from the client.
    response.writeHead(413, { "content-length": 0 }).flushHeaders();
    const close = setTimeout(() => response.end(), 50);
    response.once("close", () => clearTimeout(close));
    request.once("end", () => {
      clearTimeout(close);
      if (!response.writableEnded) response.end();
    });
    request.resume();
    return;
  }
  const hash = digestBytes(Buffer.from(token));
  const admitted = await within(options.timeouts.admission, (signal) => options.admit(hash, signal));
  if (admitted === expired) return refuse(response, "admission_timeout");
  if (!admitted.ok) return refuse(response, admitted.error);
  const run = admitted.value;
  if (
    !validateProjectId(run?.assembly?.projectId) ||
    !validateItemId(run.assembly.itemId) ||
    !validateFence(run.fence) ||
    run.assembly.runId !== run.fence.runId ||
    run.assembly.attemptId !== run.fence.attemptId
  ) {
    return refuse(response, "access_denied");
  }
  if (request.url !== path) {
    if (request.url === "/mcp/v0") return refuse(response, "client_too_old");
    if (/^\/mcp\/v\d+$/.test(request.url ?? "")) return refuse(response, "unsupported_version");
    response.writeHead(404).end();
    return;
  }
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
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === "string" && (key === "accept" || key === "content-type" || key.startsWith("mcp-")))
      headers.set(key, value);
  }
  // A reply can repeat the ID and the protocol version.
  const repeated = ["id" in message ? message.id : null, ...headers.values()];
  if (!clean(repeated, token, options)) return refuse(response, "invalid_request");
  if (response.destroyed) return;
  const controller = new AbortController();
  response.once("close", () => controller.abort());
  const tools = toolsFor(run, options, token, message, controller.signal);
  if (!tools.ok) return refuse(response, tools.error);
  const handler = createMcpHandler(() => tools.value.server);
  try {
    const reply = await handler.fetch(
      new Request(`http://${host}${path}`, { method: "POST", headers, signal: controller.signal }),
      { parsedBody: message },
    );
    const bytes = Buffer.from(await reply.arrayBuffer());
    response.writeHead(reply.status, { ...Object.fromEntries(reply.headers), "cache-control": "no-store" }).end(bytes);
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
  const limits = { ...defaults, ...options.timeouts };
  for (const ms of Object.values(limits)) {
    if (!Number.isSafeInteger(ms) || ms <= 0 || ms > 2_147_483_647) throw new RangeError("Invalid gateway timeout");
  }
  const catalogue = structuredClone(options.catalogue);
  for (const entry of catalogue) {
    for (const id of [entry.inputSchemaId, entry.outputSchemaId]) {
      // The public contracts API exposes lookup through validation. Registered validators report paths.
      if (typeof id !== "string") throw new Error("Unknown schema ID");
      const probe = validateContract(id, undefined);
      if (!probe.ok && !probe.schemaErrors[0]?.startsWith("/")) throw new Error(`Unknown schema ${id}`);
    }
  }
  const config: GatewayConfig = {
    catalogue,
    timeouts: limits,
    handlers: options.handlers,
    scanner: options.scanner,
    protectedValues: [...options.protectedValues],
    admit: (hash, signal) => options.admit(hash, signal),
    ...(options.discovered && { discovered: options.discovered.bind(options) }),
  };
  const connectionsCheckingInterval = Math.min(limits.headers, 100);
  const server = createServer({
    headersTimeout: limits.headers,
    // Leave room for Node's header polling so the body timer can return its own error first.
    requestTimeout: limits.headers + connectionsCheckingInterval + limits.body,
    connectionsCheckingInterval,
  });
  function receive(request: IncomingMessage, response: ServerResponse) {
    handle(request, response, config).catch(() => {
      if (response.headersSent) response.destroy();
      else refuse(response, "POLICY_STORE_UNAVAILABLE");
    });
  }
  server.on("request", receive);
  server.on("checkContinue", receive);
  server.on("checkExpectation", receive);
  // A header deadline can expire before Node has created a ServerResponse.
  server.on("clientError", (error, socket) => {
    if (!socket.writable || socket.writableEnded) return socket.destroy();
    const code = "code" in error && error.code === "ERR_HTTP_REQUEST_TIMEOUT" ? "headers_timeout" : "invalid_request";
    const body = problem(code);
    socket.once("finish", () => socket.destroy());
    socket.end(
      `HTTP/1.1 ${body.status} ${code}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: application/problem+json\r\n\r\n${JSON.stringify(body)}`,
    );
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
