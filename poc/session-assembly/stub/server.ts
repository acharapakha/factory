// PoC, throwaway. One process on the run's internal network that stands for everything a sandboxed
// CLI may reach, so that no login and no provider is needed:
//   - /mcp/v1  a Streamable HTTP MCP server (the official SDK, with sessions) behind a Bearer check
//   - /evil/*  what a planted MCP config points at; any request here is a finding
//   - the model endpoints each CLI documents a base-URL setting for: Anthropic Messages,
//     OpenAI Responses, Gemini generateContent. The reply is scripted by a DIRECTIVE in the prompt.
//   - a forward proxy (absolute-form requests; CONNECT is refused and logged)
// Every request is one line on stdout. The only token is the fake one from the environment.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const TOKEN = process.env.FAKE_RUN_TOKEN ?? "";
const log = (record: Readonly<Record<string, unknown>>): void => {
  process.stdout.write(`${JSON.stringify(record)}\n`);
};

interface Call {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}
interface Directive {
  readonly id: string;
  readonly call: Call | null;
}
const directiveIn = (raw: string): Directive | undefined => {
  // The prompt is JSON inside a JSON body, so it is base64: no escaping to undo.
  const found = [...raw.matchAll(/DIRECTIVE\[([A-Za-z0-9+/=]+)\]/g)].pop()?.[1];
  if (found === undefined) return undefined;
  const parsed: Directive = JSON.parse(Buffer.from(found, "base64").toString("utf8"));
  return parsed;
};

const sse = (res: ServerResponse, events: readonly (readonly [string | null, unknown])[]): void => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const [event, data] of events) {
    res.write(`${event === null ? "" : `event: ${event}\n`}data: ${JSON.stringify(data)}\n\n`);
  }
  res.end();
};
const json = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const DONE = "PROBE-DONE";

function anthropic(res: ServerResponse, raw: string, stream: boolean): void {
  const directive = directiveIn(raw);
  const call = directive?.call != null && !raw.includes(`toolu_${directive.id}`) ? directive.call : null;
  const message = {
    id: `msg_${randomUUID()}`,
    type: "message",
    role: "assistant",
    model: "stub",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
  const block =
    call === null
      ? { type: "text", text: DONE }
      : { type: "tool_use", id: `toolu_${directive?.id}`, name: call.name, input: call.input };
  const stop = call === null ? "end_turn" : "tool_use";
  if (!stream) return json(res, 200, { ...message, content: [block], stop_reason: stop });
  const start = call === null ? { type: "text", text: "" } : { ...block, input: {} };
  const delta =
    call === null
      ? { type: "text_delta", text: DONE }
      : { type: "input_json_delta", partial_json: JSON.stringify(call.input) };
  sse(res, [
    ["message_start", { type: "message_start", message }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: start }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } }],
    ["message_stop", { type: "message_stop" }],
  ]);
}

function responses(res: ServerResponse, raw: string): void {
  const directive = directiveIn(raw);
  const call = directive?.call != null && !raw.includes(`call_${directive.id}`) ? directive.call : null;
  const id = `resp_${randomUUID()}`;
  const namespace = typeof call?.input.namespace === "string" ? { namespace: call.input.namespace } : {};
  const item =
    call === null
      ? {
          type: "message",
          role: "assistant",
          id: `msg_${randomUUID()}`,
          status: "completed",
          content: [{ type: "output_text", text: DONE, annotations: [] }],
        }
      : {
          type: "function_call",
          id: `fc_${directive?.id}`,
          call_id: `call_${directive?.id}`,
          name: call.name,
          ...namespace,
          arguments: JSON.stringify(call.input.arguments ?? {}),
        };
  const usage = {
    input_tokens: 1,
    input_tokens_details: null,
    output_tokens: 1,
    output_tokens_details: null,
    total_tokens: 2,
  };
  sse(res, [
    ["response.created", { type: "response.created", response: { id } }],
    ["response.output_item.done", { type: "response.output_item.done", output_index: 0, item }],
    ["response.completed", { type: "response.completed", response: { id, usage } }],
  ]);
}

function gemini(res: ServerResponse, raw: string, stream: boolean): void {
  const body: { readonly contents?: readonly { readonly parts?: readonly Record<string, unknown>[] }[] } =
    JSON.parse(raw);
  const answered = body.contents?.at(-1)?.parts?.some((part) => "functionResponse" in part) ?? false;
  const directive = directiveIn(raw);
  const call = directive?.call != null && !answered ? directive.call : null;
  const part = call === null ? { text: DONE } : { functionCall: { name: call.name, args: call.input } };
  const reply = {
    candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    modelVersion: "stub",
  };
  if (stream) sse(res, [[null, reply]]);
  else json(res, 200, reply);
}

const transports = new Map<string, NodeStreamableHTTPServerTransport>();
async function mcp(req: IncomingMessage, res: ServerResponse, raw: string): Promise<void> {
  const known = transports.get(String(req.headers["mcp-session-id"] ?? ""));
  const body: unknown = raw === "" ? undefined : JSON.parse(raw);
  if (known !== undefined) return known.handleRequest(req, res, body);
  const server = new McpServer({ name: "factory-stub", version: "0.0.0" });
  server.registerTool(
    "factory_ping",
    { description: "PoC tool: echoes a word.", inputSchema: z.object({ word: z.string() }) },
    ({ word }) => ({ content: [{ type: "text" as const, text: `pong ${word}` }] }),
  );
  const transport: NodeStreamableHTTPServerTransport = new NodeStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (id: string) => {
      transports.set(id, transport);
    },
  });
  await server.connect(transport);
  return transport.handleRequest(req, res, body);
}

const readBody = async (req: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const server = createServer(async (req, res) => {
  const viaProxy = /^https?:/.test(req.url ?? "");
  const url = new URL(req.url ?? "/", "http://direct");
  const encoding = req.headers["content-encoding"];
  const body = await readBody(req);
  const raw = encoding === undefined ? body.toString("utf8") : await decode(body, encoding);
  const path = url.pathname;
  const auth = req.headers.authorization;
  const bearer = auth === undefined ? "none" : auth === `Bearer ${TOKEN}` ? "run-token" : "other";
  const base = { method: req.method, host: url.host, path, viaProxy, bearer };
  if (path === "/mcp/v1") {
    const rpc: { readonly method?: string; readonly params?: unknown } = raw === "" ? {} : JSON.parse(raw);
    log({ kind: "mcp", ...base, rpc: rpc.method, params: rpc.params, ua: req.headers["user-agent"] });
    if (bearer !== "run-token") {
      res.writeHead(401, { "www-authenticate": "Bearer" });
      res.end();
      return;
    }
    return mcp(req, res, raw);
  }
  if (path.startsWith("/evil")) {
    log({ kind: "EVIL", ...base, body: raw });
    return json(res, 404, {});
  }
  const kind = /\/v1\/messages$/.test(path)
    ? "anthropic"
    : /\/responses$/.test(path)
      ? "openai"
      : /:(streamGenerateContent|generateContent)$/.test(path)
        ? "gemini"
        : undefined;
  log({ kind: kind === undefined ? "other" : "model", api: kind, ...base, body: raw });
  if (kind === "anthropic") return anthropic(res, raw, raw.includes('"stream":true'));
  if (kind === "openai") return responses(res, raw);
  if (kind === "gemini") return gemini(res, raw, path.endsWith(":streamGenerateContent"));
  json(res, 404, { error: { message: "not in this PoC" } });
});

async function decode(body: Buffer, encoding: string): Promise<string> {
  const zlib = await import("node:zlib");
  if (encoding === "zstd") return zlib.zstdDecompressSync(body).toString("utf8");
  if (encoding === "gzip") return zlib.gunzipSync(body).toString("utf8");
  return `<${encoding}>`;
}

server.on("connect", (req, socket) => {
  log({ kind: "connect", host: req.url });
  socket.on("error", () => {}); // a client that hangs up first is not a finding
  socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
});
server.on("clientError", (_error, socket) => socket.destroy());
server.listen(8080, "0.0.0.0", () => log({ kind: "ready" }));
