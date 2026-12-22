import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type BootstrapProblem, HTTP_STATUS, problemType, type VersionsResponse } from "@acharapakha/factory-contracts";
import { type HttpOperation, operations } from "@acharapakha/factory-contracts/operations";

type Binding = readonly [operationId: string, handler: () => unknown];
type ProblemCode = "invalid_request" | "unauthenticated";

function problemBody(code: ProblemCode): BootstrapProblem {
  return {
    type: problemType(code),
    title: code === "unauthenticated" ? "Unauthenticated" : "Invalid request",
    status: HTTP_STATUS[code],
    code,
    retryable: false,
    correlationId: randomUUID(),
  };
}

function problem(request: IncomingMessage, response: ServerResponse, code: ProblemCode) {
  const body = problemBody(code);
  response
    .writeHead(body.status, { "content-type": "application/problem+json", connection: "close" })
    .end(JSON.stringify(body), () => request.destroy());
}

function decodePath(path: string): string[] | undefined {
  if (!path.startsWith("/")) return;
  try {
    const segments = path.slice(1).split("/").map(decodeURIComponent);
    if (segments.every((part) => part && part !== "." && part !== ".." && !part.includes("/"))) return segments;
  } catch {
    return;
  }
}

export function createRouteMatcher<Route extends { readonly method: string; readonly path: string }>(
  routes: readonly Route[],
) {
  const patterns = routes
    .map((route) => ({
      route,
      segments: route.path
        .slice(1)
        .split("/")
        .map((part) => (part.startsWith("{") ? null : part)),
    }))
    .sort((a, b) => {
      if (a.segments.length !== b.segments.length) return a.segments.length - b.segments.length;
      for (const [index, part] of a.segments.entries()) {
        const order = Number(part === null) - Number(b.segments[index] === null);
        if (order !== 0) return order;
      }
      return 0;
    });
  return (method: string, path: string): Route | undefined => {
    const segments = decodePath(path);
    if (!segments) return;
    return patterns.find(
      (pattern) =>
        pattern.route.method === method &&
        pattern.segments.length === segments.length &&
        pattern.segments.every((part, index) => part === null || part === segments[index]),
    )?.route;
  };
}

function register(bindings: readonly Binding[]) {
  const byId = new Map<string, HttpOperation>(operations.map((operation) => [operation.operationId, operation]));
  const families = new Set<string>();
  const versions = (): VersionsResponse => ({
    bootstrap: 1,
    families: Array.from(families)
      .sort()
      .map((family) => ({ family, majors: [1], current: 1, deprecated: [] })),
  });
  const registered = new Set<string>();
  const routes = new Set<string>();
  return ([["GetVersions", versions], ...bindings] satisfies Binding[]).map(([name, handler]) => {
    if (registered.has(name)) throw new Error("Duplicate HTTP operation");
    const operation = byId.get(name);
    if (!operation || typeof handler !== "function") throw new Error("Unknown or invalid HTTP operation");
    const path = operation.path.split("/");
    const route = [operation.method, ...path.map((part) => (part.startsWith("{") ? "{}" : part))].join("/");
    if (routes.has(route)) throw new Error("Duplicate HTTP route");
    routes.add(route);
    registered.add(name);
    if (operation.scope !== "bootstrap") families.add(operation.scope === "instance" ? "instance" : "public");
    return { ...operation, handler };
  });
}

export async function startHttp(
  {
    host,
    port,
    headersTimeout = 5_000,
  }: { readonly host: string; readonly port: number; readonly headersTimeout?: number },
  bindings: readonly Binding[],
) {
  const match = createRouteMatcher(register(bindings));
  const server = createServer({
    headersTimeout,
    requestTimeout: 10_000,
    connectionsCheckingInterval: Math.min(headersTimeout, 1000),
  });

  function dispatch(request: IncomingMessage, response: ServerResponse) {
    const [path, query] = (request.url ?? "").split("?", 2);
    if (request.method !== "GET" || path !== "/versions") {
      problem(request, response, "unauthenticated");
      return;
    }

    const { expect, "transfer-encoding": transferEncoding, "content-length": length } = request.headers;
    if (query !== undefined || expect !== undefined || transferEncoding !== undefined || !/^0*$/.test(length ?? "")) {
      problem(request, response, "invalid_request");
      return;
    }

    try {
      const route = match(request.method, path);
      if (!route) throw new Error("Missing bootstrap route");
      const body = JSON.stringify(route.handler());
      response.writeHead(route.status, { "content-type": "application/json" }).end(body);
    } catch {
      response.destroy();
    }
  }

  server.on("request", dispatch);
  server.on("checkContinue", dispatch);
  server.on("checkExpectation", dispatch);
  // Node delivers CONNECT separately from ordinary HTTP requests.
  server.on("connect", (request, socket) => {
    const problem = problemBody("unauthenticated");
    const body = JSON.stringify(problem);
    socket.on("error", () => request.destroy());
    socket.end(
      `HTTP/1.1 ${problem.status} Unauthorized\r\nContent-Type: application/problem+json\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
      () => request.destroy(),
    );
  });

  server.listen({ host, port });
  await once(server, "listening");
  return server;
}
