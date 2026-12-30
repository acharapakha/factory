import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { objectId } from "../git.ts";
import { definitions, type ToolOptions, workspaceTools } from "./tools.ts";

export { emptyRunFolders } from "./empty.ts";

/** The full list for the isolation check. A review uses a subset. */
export const WORKSPACE_TOOL_NAMES: readonly string[] = definitions.map(({ name }) => name);

export interface WorkspaceToolsOptions extends ToolOptions {
  /** This run's token: at least 256 random bits, in base64url or hex. Only its hash is kept. */
  readonly token: string;
}

export interface WorkspaceToolsServer {
  /** The names the CLI must report for this run. */
  readonly names: readonly string[];
  /** Consecutive failures of the same call with the same first line. */
  identicalFailures(): number;
  /** Whether a required file diff or stat still has a page to read. */
  reviewIncomplete(): boolean;
  /** Loopback only. */
  readonly url: string;
  /**
   * Ends every call and connection and waits until each request is done, with the scan of its output and what that
   * scan starts. For the end of a turn: its program is gone. Later calls are taken again.
   */
  endCalls(): Promise<void>;
  /**
   * Takes no more calls and ends the running command. On success none of its processes is left. Otherwise the
   * container could not be stopped and may still run them, so the caller must remove it by force.
   */
  close(): Promise<Result<void, { readonly kind: "container_not_stopped" }>>;
}

const maxBodyBytes = 8 * 1024 * 1024;
const heartbeatMs = 15_000;
const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

type Id = string | number;
interface Request {
  readonly id: Id | undefined;
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
}
const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is Id => typeof value === "string" || typeof value === "number";
const hash = (value: string) => createHash("sha256").update(value).digest();

async function readBody(request: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) return undefined;
    size += chunk.length;
    if (size > maxBodyBytes) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parse(body: Buffer): Request | undefined {
  try {
    const message: unknown = JSON.parse(body.toString());
    if (!record(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return undefined;
    if (message.id !== undefined && !isId(message.id)) return undefined;
    if (message.params !== undefined && !record(message.params)) return undefined;
    return { id: message.id, method: message.method, params: message.params ?? {} };
  } catch {
    return undefined;
  }
}

/**
 * Serve the workspace tools of one run over MCP (streamable HTTP, plain JSON answers, no session).
 * One server belongs to one container and one token, so another run's token opens nothing here.
 */
export async function serveWorkspaceTools(
  options: WorkspaceToolsOptions,
): Promise<Result<WorkspaceToolsServer, { readonly kind: "weak_token" | "invalid_review" | "listen_failed" }>> {
  const { token, ...rest } = options;
  if (!/^[A-Za-z0-9_-]{43,512}$/.test(token)) return err({ kind: "weak_token" });
  if (rest.review) {
    const { baseRevision, headRevision } = rest.review;
    if (!objectId(baseRevision, headRevision.length) || !objectId(headRevision, baseRevision.length))
      return err({ kind: "invalid_review" });
  }
  const expected = hash(`Bearer ${token}`);
  const tools = workspaceTools(rest);
  const running = new Map<Id, AbortController>();
  const requests = new Set<Promise<void>>();
  let host = "";
  let lastFailure: Buffer | undefined;
  let failures = 0;
  function answered(key?: Buffer) {
    failures = !key ? 0 : lastFailure?.equals(key) ? failures + 1 : 1;
    lastFailure = key;
  }

  function send(response: ServerResponse, status: number, body?: unknown) {
    response.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  }
  const failure = (id: Id | null, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

  async function callTool(id: Id, params: Request["params"], response: ServerResponse) {
    if (running.has(id)) return send(response, 200, failure(id, -32600, "this request ID is in use"));
    const controller = new AbortController();
    running.set(id, controller);
    // The CLI is gone or gave up. Nobody would read the answer, so the command ends too.
    response.on("close", () => controller.abort());
    if (response.destroyed) controller.abort();
    // Spaces may precede JSON. They keep a client from giving up on a long command.
    response.writeHead(200, { "content-type": "application/json" });
    response.write(" ");
    const heartbeat = setInterval(() => response.write(" "), heartbeatMs);
    const { name, arguments: input = {} } = params;
    function failed(message: string) {
      // Tool arguments are flat. Ignore key order and the random frame below the first line.
      const args = record(input)
        ? Object.fromEntries(
            Object.keys(input)
              .sort()
              .map((key) => [key, input[key]]),
          )
        : input;
      answered(hash(JSON.stringify([name, args, message.split("\n", 1)[0]])));
    }
    let answer: unknown;
    try {
      const result = typeof name === "string" ? await tools.call(name, input, controller.signal) : undefined;
      if (result?.isError) failed(result.text);
      else answered();
      answer = result
        ? { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: result.text }], isError: result.isError } }
        : failure(id, -32602, "unknown tool");
    } catch {
      failed("the tool failed");
      // The cause can quote a file or a command, so it stays here.
      answer = failure(id, -32603, "the tool failed");
    } finally {
      clearInterval(heartbeat);
      running.delete(id);
    }
    response.end(JSON.stringify(answer));
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    // A page in the owner's browser can reach this address, but it sends an origin or another host name.
    if (request.headers.origin !== undefined || request.headers.host !== host) return send(response, 403);
    if (!timingSafeEqual(hash(request.headers.authorization ?? ""), expected)) {
      response.setHeader("www-authenticate", "Bearer");
      return send(response, 401);
    }
    if (request.url !== "/mcp") return send(response, 404);
    if (request.method !== "POST") return send(response, 405);
    const body = await readBody(request);
    if (!body) {
      response.setHeader("connection", "close");
      return send(response, 413, failure(null, -32600, `the request is larger than ${maxBodyBytes} bytes`));
    }
    const message = parse(body);
    if (!message) return send(response, 400, failure(null, -32600, "expected one JSON-RPC request"));
    const { id, method, params } = message;
    if (id === undefined) {
      if (method === "notifications/cancelled" && isId(params.requestId)) running.get(params.requestId)?.abort();
      return send(response, 202);
    }
    const reply = (result: unknown) => send(response, 200, { jsonrpc: "2.0", id, result });
    switch (method) {
      case "initialize":
        return reply({
          protocolVersion:
            protocolVersions.find((version) => version === params.protocolVersion) ?? protocolVersions[0],
          capabilities: { tools: {} },
          serverInfo: { name: "factory-workspace", version: "1" },
        });
      case "ping":
        return reply({});
      case "tools/list":
        return reply({ tools: tools.definitions });
      case "tools/call":
        return callTool(id, params, response);
      default:
        return send(response, 200, failure(id, -32601, "unknown method"));
    }
  }

  const server = createServer((request, response) => {
    const done = handle(request, response)
      .catch(() => void response.destroy())
      .finally(() => requests.delete(done));
    requests.add(done);
  });
  async function endCalls() {
    while (requests.size > 0) {
      for (const controller of running.values()) controller.abort();
      server.closeAllConnections();
      await Promise.all(requests);
    }
  }
  const port = await new Promise<number | undefined>((resolve) => {
    server.once("error", () => resolve(undefined));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : undefined);
    });
  });
  if (port === undefined) return err({ kind: "listen_failed" });
  host = `127.0.0.1:${port}`;

  return ok({
    names: tools.definitions.map(({ name }) => name),
    url: `http://${host}/mcp`,
    identicalFailures: () => failures,
    reviewIncomplete: tools.reviewIncomplete,
    endCalls,
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      await endCalls();
      server.closeAllConnections();
      const ended = await tools.idle();
      await closed;
      return ended ? ok(undefined) : err({ kind: "container_not_stopped" });
    },
  });
}
