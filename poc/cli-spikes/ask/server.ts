// PoC (PC-1..PC-4): stdio MCP server with one tool, ask_owner(question), that stands in for a staged
// human question. Every call is appended to ASK_LOG (one JSON line per call), so a run can count asks.
// While the file ASK_HOLD exists, the call blocks (a pending human); otherwise it answers at once.
// No dependencies: newline-delimited JSON-RPC 2.0 on stdin/stdout. Exits when stdin closes.
import { appendFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Request {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: { [k: string]: Json };
}

const logPath = process.env.ASK_LOG ?? "ask.log";
const holdPath = process.env.ASK_HOLD ?? "ask.hold";
const answer = process.env.ASK_ANSWER ?? "42";
const agent = process.env.ASK_AGENT ?? "unknown";

const tools = [
  {
    name: "ask_owner",
    description: "Ask the project owner a question and wait for the answer. Returns the owner's answer.",
    inputSchema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
  },
];

function send(m: Json): void {
  process.stdout.write(`${JSON.stringify(m)}\n`);
}

async function waitWhileHeld(): Promise<void> {
  while (existsSync(holdPath)) await new Promise((r) => setTimeout(r, 250));
}

async function handle(req: Request): Promise<void> {
  if (req.id === undefined) return;
  const id = req.id;
  switch (req.method) {
    case "initialize": {
      const v = req.params?.protocolVersion;
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: typeof v === "string" ? v : "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "ask", version: "0.0.0-poc" },
        },
      });
      return;
    }
    case "ping":
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    case "tools/list":
      send({ jsonrpc: "2.0", id, result: { tools } });
      return;
    case "tools/call": {
      const args = req.params?.arguments;
      const q = args !== null && typeof args === "object" && !Array.isArray(args) ? args.question : null;
      const held = existsSync(holdPath);
      appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), agent, question: q, held })}\n`);
      await waitWhileHeld();
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `Owner answer: ${answer}` }] } });
      return;
    }
    default:
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${req.method}` } });
  }
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (line.trim() === "") return;
  void handle(JSON.parse(line) as Request);
});
rl.on("close", () => process.exit(0));
