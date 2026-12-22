// PoC: minimal ACP client for `agy acp`, for the continuation, home and credential spikes.
// Usage: node agy-acp.ts <cwd> <prompt>
// Env:
//   AGY_ARGS        JSON array of extra `agy acp` flags (e.g. ["--sandbox","--gemini-dir","/tmp/h/.gemini"])
//   AGY_LOAD        session id to resume with session/load instead of session/new
//   AGY_MODEL       model id for session/set_model
//   MCP_CMD, MCP_ARGS (JSON array), MCP_ENV (JSON object): one session-scoped MCP server named "ask"
//   ALLOW_CMD       substring: a run_command permission whose command contains it is allowed once
// Permission policy: allow_once only for the "ask" MCP server or a command containing ALLOW_CMD;
// reject every other request. Prints one JSON line per event; the last line is {"tag":"reply"}.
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
if (cwd === undefined || prompt === undefined) throw new Error("usage: agy-acp.ts <cwd> <prompt>");
const extra = JSON.parse(process.env.AGY_ARGS ?? "[]") as string[];
const allowCmd = process.env.ALLOW_CMD ?? "";

const child = spawn("agy", ["acp", ...extra], { stdio: ["pipe", "pipe", "inherit"] });
let nextId = 1;
const pending = new Map<number, (m: Msg) => void>();
const log = (tag: string, v: Json): void => {
  process.stdout.write(`${JSON.stringify({ tag, v })}\n`);
};
const send = (m: Msg): void => {
  child.stdin.write(`${JSON.stringify(m)}\n`);
};
function request(method: string, params: Obj): Promise<Msg> {
  const id = nextId++;
  send({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

function allowed(tc: Obj): boolean {
  const raw = (tc.rawInput ?? {}) as Obj;
  if (tc.name === "call_mcp_tool" && raw.ServerName === "ask") return true;
  if (allowCmd === "") return false;
  return JSON.stringify(raw).includes(allowCmd);
}

let reply = "";
createInterface({ input: child.stdout }).on("line", (line) => {
  if (line.trim() === "") return;
  const m = JSON.parse(line) as Msg;
  if (m.method !== undefined && m.id !== undefined) {
    if (m.method === "session/request_permission") {
      const p = m.params ?? {};
      const tc = (p.toolCall ?? {}) as Obj;
      const ok = allowed(tc);
      const options = Array.isArray(p.options) ? (p.options as Obj[]) : [];
      const pick = options.find((o) => o.kind === (ok ? "allow_once" : "reject_once"));
      log("permission", { toolCall: tc, decision: ok ? "allow_once" : "reject_once" });
      send({
        jsonrpc: "2.0",
        id: m.id,
        result: pick
          ? { outcome: { outcome: "selected", optionId: pick.optionId ?? "" } }
          : { outcome: { outcome: "cancelled" } },
      });
    } else {
      send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `unsupported ${m.method}` } });
    }
    return;
  }
  if (m.method === "session/update") {
    const u = (m.params?.update ?? {}) as Obj;
    if (u.sessionUpdate === "agent_message_chunk") {
      const c = u.content as Obj | undefined;
      if (typeof c?.text === "string") reply += c.text;
      return;
    }
    if (u.sessionUpdate === "agent_thought_chunk") return;
    log("update", u);
    return;
  }
  if (typeof m.id === "number") pending.get(m.id)?.(m);
});
child.on("exit", (code, sig) => {
  log("agy-exit", { code, sig });
  process.exit(1);
});

const init = await request("initialize", {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
});
const ir = (init.result ?? {}) as Obj;
log(
  "initialize",
  init.error ?? { agentCapabilities: ir.agentCapabilities ?? null, authMethods: ir.authMethods ?? null },
);

const mcpCmd = process.env.MCP_CMD;
const mcpEnv = JSON.parse(process.env.MCP_ENV ?? "{}") as Record<string, string>;
const mcpServers: Json = mcpCmd
  ? [
      {
        name: "ask",
        command: mcpCmd,
        args: JSON.parse(process.env.MCP_ARGS ?? "[]") as string[],
        env: Object.entries(mcpEnv).map(([name, value]) => ({ name, value })),
      },
    ]
  : [];

const load = process.env.AGY_LOAD;
let sessionId: Json = null;
if (load) {
  const r = await request("session/load", { sessionId: load, cwd, mcpServers });
  log("session/load", r.error ?? "ok");
  sessionId = r.error ? null : load;
} else {
  const r = await request("session/new", { cwd, mcpServers });
  const sr = (r.result ?? {}) as Obj;
  log("session/new", r.error ?? { sessionId: sr.sessionId ?? null });
  sessionId = sr.sessionId ?? null;
}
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
child.removeAllListeners("exit");
child.stdin.end();
child.kill();
