import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type BootstrapProblem, HTTP_STATUS, problemType, type VersionsResponse } from "@acharapakha/factory-contracts";

const MAX_BODY_BYTES = 64 * 1024;
type Binding = readonly [operationId: string, handler: () => unknown];
interface Operation {
  readonly operationId: string;
  readonly method: "GET" | "POST" | "PATCH";
  readonly path: string;
  readonly scope: "bootstrap" | "discovery" | "project" | "instance";
  readonly status: number;
}

function isOperation(row: unknown): row is Operation {
  return (
    typeof row === "object" &&
    row !== null &&
    "operationId" in row &&
    typeof row.operationId === "string" &&
    "method" in row &&
    (row.method === "GET" || row.method === "POST" || row.method === "PATCH") &&
    "path" in row &&
    typeof row.path === "string" &&
    "scope" in row &&
    (row.scope === "bootstrap" || row.scope === "discovery" || row.scope === "project" || row.scope === "instance") &&
    "status" in row &&
    typeof row.status === "number" &&
    Number.isInteger(row.status) &&
    row.status >= 200 &&
    row.status < 300
  );
}

function catalogue(): Operation[] {
  const file = new URL("../../../../packages/contracts/documents/catalogue.json", import.meta.url);
  const data: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (
    typeof data !== "object" ||
    data === null ||
    !("version" in data) ||
    data.version !== 1 ||
    !("operations" in data) ||
    !Array.isArray(data.operations) ||
    !data.operations.every(isOperation)
  ) {
    throw new Error("Invalid HTTP catalogue");
  }
  return data.operations;
}

function problem(
  response: ServerResponse,
  code: "access_denied" | "invalid_request" | "unauthenticated",
  title: string,
) {
  const status = HTTP_STATUS[code];
  const body: BootstrapProblem = {
    type: problemType(code),
    title,
    status,
    code,
    retryable: false,
    correlationId: randomUUID(),
  };
  response
    .writeHead(status, { "content-type": "application/problem+json", connection: "close" })
    .end(JSON.stringify(body));
}

function register(bindings: readonly Binding[]) {
  const operations = new Map<string, Operation>();
  for (const operation of catalogue()) {
    if (operations.has(operation.operationId)) throw new Error("Duplicate HTTP operation");
    operations.set(operation.operationId, operation);
  }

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
    const operation = operations.get(name);
    if (!operation || typeof handler !== "function") throw new Error("Unknown or invalid HTTP operation");
    const path = operation.path.split("/");
    const route = [operation.method, ...path.map((part) => (part.startsWith("{") ? "{}" : part))].join("/");
    if (routes.has(route)) throw new Error("Duplicate HTTP route");
    routes.add(route);
    registered.add(name);
    if (operation.scope !== "bootstrap") families.add(operation.scope === "instance" ? "instance" : "public");
    return { operation, path, handler };
  });
}

export async function startHttp(
  options: { readonly host: string; readonly port: number },
  bindings: readonly Binding[],
) {
  const routes = register(bindings);
  const server = createServer((request, response) => {
    void dispatch(request, response).catch(() => response.destroy());
  });

  async function dispatch(request: IncomingMessage, response: ServerResponse) {
    const path = request.url?.split("?", 1)[0]?.split("/");
    const route =
      path &&
      routes.find(
        ({ operation, path: template }) =>
          request.method === operation.method &&
          path.length === template.length &&
          template.every((part, index) => (part.startsWith("{") ? Boolean(path[index]) : part === path[index])),
      );
    if (!route) {
      problem(response, "access_denied", "Access denied");
      return;
    }
    if (route.operation.operationId !== "GetVersions" || route.operation.scope !== "bootstrap") {
      problem(response, "unauthenticated", "Unauthenticated");
      return;
    }

    let bytes = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      if (!Buffer.isBuffer(chunk)) throw new Error("Invalid HTTP body stream");
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        response.writeHead(413, { connection: "close" }).end();
        return;
      }
    }
    if (bytes !== 0) {
      problem(response, "invalid_request", "Invalid request");
      return;
    }
    response
      .writeHead(route.operation.status, { "content-type": "application/json" })
      .end(JSON.stringify(route.handler()));
  }

  server.listen(options);
  await once(server, "listening");
  return server;
}
