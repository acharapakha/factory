import { PassThrough } from "node:stream";
import { startedServiceTests } from "../apps/api/tests/started-service.ts";
import { createRegistry, environmentBinding } from "../apps/cli/src/index.ts";

function clock() {
  let time = 0;
  return {
    now: () => time,
    async pause(ms: number) {
      time += ms;
    },
  };
}

async function terminal(env: NodeJS.ProcessEnv, dispositionMs: number, args: readonly string[]) {
  const registry = createRegistry(env, { binding: () => environmentBinding(env), clock: clock(), dispositionMs });
  const input = new PassThrough();
  const out = new PassThrough();
  const err = new PassThrough();
  let stdout = "";
  let stderr = "";
  out.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  err.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  try {
    const status = await registry.run(args, { input, out, err });
    return { status, stdout, stderr };
  } finally {
    input.destroy();
    out.destroy();
    err.destroy();
  }
}

async function tools(env: NodeJS.ProcessEnv) {
  const registry = createRegistry(env, { clock: clock() });
  type Transport = Parameters<typeof registry.connect>[0];
  type Message = Parameters<Transport["send"]>[0];
  const pending = new Map<number, (message: Message) => void>();
  const transport: Transport = {
    async start() {},
    async close() {
      transport.onclose?.();
    },
    async send(message) {
      if ("id" in message && typeof message.id === "number") pending.get(message.id)?.(message);
    },
  };
  await registry.connect(transport);
  async function request(message: Message & { id: number }) {
    const response = Promise.withResolvers<Message>();
    pending.set(message.id, response.resolve);
    try {
      if (!transport.onmessage) throw new Error("Missing MCP receiver");
      transport.onmessage(message);
      const result = await response.promise;
      if (!("result" in result)) throw new Error(JSON.stringify(result));
      return result.result;
    } finally {
      pending.delete(message.id);
    }
  }

  await request({
    jsonrpc: "2.0",
    id: 0,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } },
  });
  transport.onmessage?.({ jsonrpc: "2.0", method: "notifications/initialized" });
  let id = 0;
  return {
    close: () => transport.close(),
    async call(name: string, input: Record<string, unknown> = {}) {
      const result = await request({
        jsonrpc: "2.0",
        id: ++id,
        method: "tools/call",
        params: { name: `factory_${name}`, arguments: input },
      });
      const content: unknown = result.content;
      const part: unknown = Array.isArray(content) ? content[0] : undefined;
      if (
        !part ||
        typeof part !== "object" ||
        !("type" in part) ||
        part.type !== "text" ||
        !("text" in part) ||
        typeof part.text !== "string"
      ) {
        throw new Error("The tool gave no text");
      }
      const json: unknown = JSON.parse(part.text);
      return { isError: result.isError === true, json };
    },
  };
}

startedServiceTests({ terminal, tools });
