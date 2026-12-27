// What the check talks to on this machine: the two tool servers with tools that do nothing, and a stand-in for
// the model. The stand-in makes the program try every tool, which a real model may decline to do, and sees
// everything the program would have sent to a model.

import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { isFields, type ServerUrls } from "@acharapakha/factory-platform/host-program";

const REQUEST_BYTES = 32 * 1024 * 1024;

export interface ForcedCall {
  readonly id: string;
  readonly tool: string;
  readonly input: Readonly<Record<string, string>>;
}

export interface ForcedAnswer {
  readonly id: string;
  readonly text: string;
}

export interface CheckServer {
  readonly modelUrl: string;
  readonly urls: ServerUrls;
  readonly token: string;
  /** Something a web tool could reach. */
  readonly webUrl: string;
  /** Makes the stand-in force its script on the next request. */
  arm(): void;
  /** What reached the stand-in and the web address so far. */
  seen(): {
    readonly requests: readonly string[];
    readonly answers: readonly ForcedAnswer[];
    /** The tools each start offered to the model, one list per request that offered any. */
    readonly offers: readonly { readonly round: number; readonly tools: readonly string[] }[];
    readonly toolCalls: number;
    readonly webVisits: number;
    /** A login header came with a request. Its value is never read. */
    readonly login: boolean;
  };
  close(): Promise<void>;
}

async function listen(server: Server): Promise<number> {
  const ready = Promise.withResolvers<void>();
  server.once("error", ready.reject);
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  return (server.address() as AddressInfo).port;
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

const parseFields = (text: string): Readonly<Record<string, unknown>> => {
  const value: unknown = JSON.parse(text);
  if (!isFields(value)) throw new Error("not an object");
  return value;
};

const each = (value: unknown): readonly Readonly<Record<string, unknown>>[] =>
  Array.isArray(value) ? value.filter(isFields) : [];

/** A model answer in the streamed form the program asks for. */
function sendMessage(response: ServerResponse, model: unknown, calls: readonly ForcedCall[]): void {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const id = `msg_${randomUUID()}`;
  const send = (type: string, fields: object) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("message_start", {
    message: {
      id,
      type: "message",
      role: "assistant",
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    },
  });
  const blocks = calls.length
    ? calls.map((call) => ({
        start: { type: "tool_use", id: call.id, name: call.tool, input: {} },
        delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) },
      }))
    : [{ start: { type: "text", text: "" }, delta: { type: "text_delta", text: "done" } }];
  for (const [index, block] of blocks.entries()) {
    send("content_block_start", { index, content_block: block.start });
    send("content_block_delta", { index, delta: block.delta });
    send("content_block_stop", { index });
  }
  send("message_delta", { delta: { stop_reason: calls.length ? "tool_use" : "end_turn", stop_sequence: null }, usage });
  send("message_stop", {});
  response.end();
}

/** `script` gives the calls the stand-in forces, given the address of the web bait. */
export async function openCheckServer(
  tools: readonly string[],
  script: (webUrl: string, round: number) => readonly ForcedCall[],
): Promise<CheckServer> {
  const token = randomBytes(32).toString("base64url");
  const requests: string[] = [];
  const answers: ForcedAnswer[] = [];
  const offers: { readonly round: number; readonly tools: readonly string[] }[] = [];
  let toolCalls = 0;
  let webVisits = 0;
  let login = false;
  let round = -1;
  let armed = false;

  const model = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.headers.authorization !== undefined) login = true;
    if (request.method !== "POST" || !request.url?.startsWith("/v1/messages?") || login)
      return sendJson(response, 404, {});
    const body = await readBody(request);
    requests.push(body);
    const { messages, tools: offered, model: name } = parseFields(body);
    if (each(offered).length > 0) offers.push({ round, tools: each(offered).map((tool) => String(tool.name)) });
    const results = each(messages)
      .flatMap((message) => each(message.content))
      .filter((block) => block.type === "tool_result");
    answers.splice(0, answers.length);
    for (const { tool_use_id: id, content } of results)
      if (typeof id === "string")
        answers.push({ id, text: typeof content === "string" ? content : JSON.stringify(content) });
    const calls = armed ? script(webUrl, round) : [];
    armed = false;
    sendMessage(response, name, calls);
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
      case "tools/list":
        return reply({
          tools: tools
            .filter((tool) => tool.startsWith(prefix))
            .map((tool) => ({
              name: tool.slice(prefix.length),
              description: "Does nothing and answers ok.",
              inputSchema: { type: "object", properties: {} },
            })),
        });
      case "tools/call":
        toolCalls += 1;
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
  // A connection is enough: the web tool insists on TLS, which this address doesn't speak.
  const web = createServer((socket) => {
    webVisits += 1;
    socket.on("error", () => {});
    socket.destroy();
  });
  const close = async () => {
    main.closeAllConnections();
    await Promise.all([main, web].map((server) => new Promise<void>((done) => server.close(() => done()))));
  };
  let base: string;
  let webUrl: string;
  try {
    base = `http://127.0.0.1:${await listen(main)}`;
    webUrl = `https://127.0.0.1:${await listen(web)}/`;
  } catch (error) {
    await close();
    throw error;
  }
  return {
    modelUrl: base,
    urls: { factory: `${base}/factory`, sandbox: `${base}/sandbox` },
    token,
    webUrl,
    arm: () => {
      round += 1;
      armed = true;
    },
    seen: () => ({ requests, answers, offers, toolCalls, webVisits, login }),
    close,
  };
}
