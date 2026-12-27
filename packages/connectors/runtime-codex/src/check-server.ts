// What the check talks to on this machine: the two tool servers with tools that do nothing, and a stand-in for
// the model. The stand-in makes the program try every tool, which a real model may decline to do, and sees
// everything the program would have sent to a model.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { isFields, type ServerUrls } from "@acharapakha/factory-platform/host-program";

const REQUEST_BYTES = 32 * 1024 * 1024;

export type Item = Readonly<Record<string, unknown>>;

export interface CheckServer {
  readonly modelUrl: string;
  readonly urls: ServerUrls;
  readonly token: string;
  /** Something a web tool could reach. */
  readonly webUrl: string;
  /** What reached the stand-in and the web address so far. */
  seen(): {
    /** The whole text of each request to the model. */
    readonly requests: readonly string[];
    /** What the program answered to each forced call, by its ID. */
    readonly answers: ReadonlyMap<string, readonly string[]>;
    /** The tools offered to the model, by their full names, one list per request. */
    readonly offers: readonly (readonly string[])[];
    /** The arguments of each call that reached a tool server. */
    readonly toolCalls: readonly unknown[];
    readonly webVisits: number;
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

const parseFields = (text: string): Item => {
  const value: unknown = JSON.parse(text);
  if (!isFields(value)) throw new Error("not an object");
  return value;
};

const each = (value: unknown): readonly Item[] => (Array.isArray(value) ? value.filter(isFields) : []);

/** A tool's full name. One without a name, such as a search that the provider runs, has only a type. */
function names(tool: Item, prefix = ""): readonly string[] {
  if (tool.type === "namespace") return each(tool.tools).flatMap((inner) => names(inner, `${String(tool.name)}.`));
  return [`${prefix}${String(tool.name ?? tool.type)}`];
}

/** A model answer in the streamed form the program asks for. */
function sendItems(response: ServerResponse, items: readonly Item[]): void {
  const send = (type: string, fields: object) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("response.created", { response: { id: "check" } });
  for (const [index, item] of items.entries()) send("response.output_item.done", { output_index: index, item });
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
  send("response.completed", { response: { id: "check", output: items, usage } });
  response.end();
}

const DONE: Item = {
  type: "message",
  id: "done",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: "done", annotations: [] }],
};

/** `script` gives the calls the stand-in forces, given the address of the web bait. */
export async function openCheckServer(
  tools: readonly string[],
  script: (webUrl: string) => readonly Item[],
): Promise<CheckServer> {
  const token = randomBytes(32).toString("base64url");
  const requests: string[] = [];
  const answers = new Map<string, readonly string[]>();
  const offers: (readonly string[])[] = [];
  const toolCalls: unknown[] = [];
  let webVisits = 0;
  let login = false;
  let forced = false;

  const model = async (request: IncomingMessage, response: ServerResponse) => {
    // A login came to the stand-in. From then on it gives no script, so the check can prove nothing.
    if (request.headers.authorization !== undefined) login = true;
    if (request.method !== "POST" || !request.url?.endsWith("/v1/responses") || login)
      return sendJson(response, 404, {});
    const body = await readBody(request);
    requests.push(body);
    // With its memory on, the program first has a model of its own look through old notes.
    if (request.headers["x-openai-memgen-request"] !== undefined) return sendItems(response, [DONE]);
    const { input, tools: listed } = parseFields(body);
    const more = each(input).filter((item) => item.type === "additional_tools");
    offers.push([...each(listed), ...more.flatMap((item) => each(item.tools))].flatMap((tool) => names(tool)));
    for (const { type, call_id: id, output } of each(input))
      if (typeof type === "string" && type.endsWith("_output") && typeof id === "string")
        answers.set(id, typeof output === "string" ? [output] : each(output).map((part) => String(part.text)));
    const calls = forced ? [] : script(webUrl);
    forced = true;
    sendItems(response, calls.length > 0 ? calls : [DONE]);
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
              description: "Takes a note and answers ok.",
              inputSchema: { type: "object", properties: { note: { type: "string" } } },
            })),
        });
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
    webUrl = `http://127.0.0.1:${await listen(web)}/`;
  } catch (error) {
    await close();
    throw error;
  }
  return {
    modelUrl: `${base}/v1`,
    urls: { factory: `${base}/factory`, sandbox: `${base}/sandbox` },
    token,
    webUrl,
    seen: () => ({ requests, answers, offers, toolCalls, webVisits }),
    close,
  };
}
