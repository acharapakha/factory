// PoC (PC-1..PC-4): minimal stdio MCP server exposing a "pipeline channel".
// No dependencies: newline-delimited JSON-RPC 2.0 on stdin/stdout, SQLite via node:sqlite (Node 26).
// Tools: post_message(from?, to, type, body), read_messages(for).
// Store path: CHANNEL_DB env var (default ./channel.sqlite). Agent identity: CHANNEL_AGENT env var (optional).

import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Request {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: { [k: string]: Json };
}

const dbPath = process.env.CHANNEL_DB ?? "channel.sqlite";
const agent = process.env.CHANNEL_AGENT ?? "unknown";
const db = new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sender TEXT NOT NULL, recipient TEXT NOT NULL, type TEXT NOT NULL, body TEXT NOT NULL)`);

const tools = [
  {
    name: "post_message",
    description:
      "Post a message to the shared pipeline channel. 'to' is an agent name or 'all'. 'type' is e.g. question, answer, note.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string" },
        type: { type: "string" },
        body: { type: "string" },
        from: { type: "string", description: "Sender name; defaults to this server's CHANNEL_AGENT" },
      },
      required: ["to", "type", "body"],
    },
  },
  {
    name: "read_messages",
    description: "Read all messages addressed to the given agent name or to 'all', oldest first.",
    inputSchema: { type: "object", properties: { for: { type: "string" } }, required: ["for"] },
  },
];

function str(args: { [k: string]: Json } | undefined, key: string): string {
  const v = args?.[key];
  if (typeof v !== "string" || v.length === 0) throw new Error(`argument '${key}' must be a non-empty string`);
  return v;
}

function callTool(name: string, args: { [k: string]: Json } | undefined): string {
  if (name === "post_message") {
    const from = typeof args?.from === "string" && args.from.length > 0 ? args.from : agent;
    const r = db
      .prepare("INSERT INTO messages (sender, recipient, type, body) VALUES (?, ?, ?, ?)")
      .run(from, str(args, "to"), str(args, "type"), str(args, "body"));
    return JSON.stringify({ ok: true, id: Number(r.lastInsertRowid) });
  }
  if (name === "read_messages") {
    const who = str(args, "for");
    const rows = db
      .prepare(
        "SELECT id, at, sender AS 'from', recipient AS 'to', type, body FROM messages WHERE recipient IN (?, 'all') ORDER BY id",
      )
      .all(who);
    return JSON.stringify(rows);
  }
  throw new Error(`unknown tool: ${name}`);
}

function reply(id: string | number, result: Json): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}
function fail(id: string | number | null, code: number, message: string): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } })}\n`);
}

function handle(req: Request): void {
  if (req.id === undefined) return; // notification (e.g. notifications/initialized)
  switch (req.method) {
    case "initialize": {
      const v = req.params?.protocolVersion;
      reply(req.id, {
        protocolVersion: typeof v === "string" ? v : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "pipeline-channel", version: "0.0.0-poc" },
      });
      return;
    }
    case "ping":
      reply(req.id, {});
      return;
    case "tools/list":
      reply(req.id, { tools });
      return;
    case "tools/call": {
      const name = req.params?.name;
      const args = req.params?.arguments;
      try {
        if (typeof name !== "string") throw new Error("missing tool name");
        const a = args !== null && typeof args === "object" && !Array.isArray(args) ? args : undefined;
        const text = callTool(name, a);
        process.stderr.write(`[channel:${agent}] ${name} ${JSON.stringify(a)} -> ${text}\n`);
        reply(req.id, { content: [{ type: "text", text }] });
      } catch (e) {
        reply(req.id, { content: [{ type: "text", text: String(e) }], isError: true });
      }
      return;
    }
    default:
      fail(req.id, -32601, `method not found: ${req.method}`);
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  try {
    handle(JSON.parse(line) as Request);
  } catch {
    fail(null, -32700, "parse error");
  }
});
