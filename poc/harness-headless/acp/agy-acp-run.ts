// PoC: drive `agy acp` (Agent Client Protocol over stdio) for one prompt, with a session-scoped MCP server.
// agy's --settings rejects "mcpServers", and its MCP config is otherwise global (~/.gemini/config/mcp_config.json)
// or per installed plugin. ACP's session/new carries mcpServers per session, so nothing global changes.
// Permission policy: approve a tool call once only when it targets the allow-listed MCP server; reject all else.
//
// Usage: node agy-acp-run.ts <cwd> <prompt>   (env: CHANNEL_DB, MCP_CMD, MCP_ARGS (JSON array), AGY_MODEL)
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };
interface Msg {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: Obj;
  result?: Json;
  error?: Obj;
}

const [cwd, prompt] = process.argv.slice(2);
if (cwd === undefined || prompt === undefined) throw new Error("usage: agy-acp-run.ts <cwd> <prompt>");
const mcpCmd = process.env.MCP_CMD;
const mcpArgs = JSON.parse(process.env.MCP_ARGS ?? "[]") as string[];
const allowServer = "channel";

const child = spawn("agy", ["acp", "--sandbox"], { stdio: ["pipe", "pipe", "inherit"] });
let nextId = 1;
const pending = new Map<number, (m: Msg) => void>();
const log = (tag: string, v: Json): void => {
  process.stdout.write(`${JSON.stringify({ tag, v })}\n`);
};

function send(m: Msg): void {
  child.stdin.write(`${JSON.stringify(m)}\n`);
}
function request(method: string, params: Obj): Promise<Msg> {
  const id = nextId++;
  send({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

function onAgentRequest(m: Msg): void {
  if (m.id === undefined) return;
  if (m.method === "session/request_permission") {
    const p = m.params ?? {};
    const tc = (p.toolCall ?? {}) as Obj;
    const raw = (tc.rawInput ?? {}) as Obj;
    const options = Array.isArray(p.options) ? (p.options as Obj[]) : [];
    const ok = tc.name === "call_mcp_tool" && raw.ServerName === allowServer;
    const pick = options.find((o) => o.kind === (ok ? "allow_once" : "reject_once"));
    log("permission", { toolCall: p.toolCall ?? null, decision: ok ? "allow_once" : "reject_once" });
    send({
      jsonrpc: "2.0",
      id: m.id,
      result: pick
        ? { outcome: { outcome: "selected", optionId: pick.optionId ?? "" } }
        : { outcome: { outcome: "cancelled" } },
    });
    return;
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `client does not support ${m.method}` } });
}

createInterface({ input: child.stdout }).on("line", (line) => {
  if (line.trim() === "") return;
  const m = JSON.parse(line) as Msg;
  if (m.method !== undefined && m.id !== undefined) return onAgentRequest(m);
  if (m.method === "session/update") {
    const u = (m.params?.update ?? {}) as Obj;
    const kind = u.sessionUpdate;
    if (kind === "agent_message_chunk" || kind === "agent_thought_chunk") return; // assembled below
    log("update", u);
    return;
  }
  if (m.id !== undefined && typeof m.id === "number") pending.get(m.id)?.(m);
});

// Collect the agent's reply text.
let reply = "";
createInterface({ input: child.stdout }).on("line", (line) => {
  try {
    const m = JSON.parse(line) as Msg;
    const u = (m.params?.update ?? {}) as Obj;
    if (m.method === "session/update" && u.sessionUpdate === "agent_message_chunk") {
      const c = u.content as Obj | undefined;
      if (typeof c?.text === "string") reply += c.text;
    }
  } catch {
    /* ignore */
  }
});

const init = await request("initialize", {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
});
log("initialize", init.result ?? init.error ?? null);

const mcpServers: Json = mcpCmd
  ? [
      {
        name: allowServer,
        command: mcpCmd,
        args: mcpArgs,
        env: [
          { name: "CHANNEL_DB", value: process.env.CHANNEL_DB ?? "" },
          { name: "CHANNEL_AGENT", value: "agy" },
        ],
      },
    ]
  : [];
const sess = await request("session/new", { cwd, mcpServers });
const sr = (sess.result ?? {}) as Obj;
log(
  "session/new",
  sess.error ?? { sessionId: sr.sessionId ?? null, models: sr.models ?? null, modes: sr.modes ?? null },
);
const sessionId = sr.sessionId;
if (typeof sessionId !== "string") {
  child.kill();
  process.exit(1);
}
const model = process.env.AGY_MODEL;
if (model) {
  const r = await request("session/set_model", { sessionId, modelId: model });
  log("session/set_model", r.result ?? r.error ?? null);
}
const res = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] });
log("session/prompt", res.result ?? res.error ?? null);
log("reply", reply);
child.stdin.end();
child.kill();
