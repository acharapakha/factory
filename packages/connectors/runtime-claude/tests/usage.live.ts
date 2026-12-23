// What the tokens in the installed program's result count. A stand-in for the model on this machine says how many each
// call used, so this needs no login and costs nothing. Run it by hand with `pnpm run live-claude-usage` for every new
// version of the program; it is never part of `test` or of CI, where the program is not installed.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";

type CallUsage = Readonly<Record<string, number>>;
const FIELDS = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"] as const;

/** Each call counts twice as much as the one before, so a sum tells which calls are in it. */
const doubling = (call: number): CallUsage =>
  Object.fromEntries(FIELDS.map((field, index) => [field, (index + 1) * 2 ** call]));

/** The model and one tool server, both on this machine. After `ask` the model calls the tool once, then it is done. */
async function openStandIn(t: TestContext, used: (call: number) => CallUsage) {
  const seen = { calls: 0, toolCalls: 0, login: false };
  let asked = false;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    if (request.method !== "POST") return void response.writeHead(405).end();
    if (request.url === "/tools") {
      const { id, method, params } = JSON.parse(body);
      if (id === undefined) return void response.writeHead(202).end();
      if (method === "tools/call") seen.toolCalls += 1;
      const results: Record<string, object> = {
        initialize: {
          protocolVersion: params?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "work", version: "1" },
        },
        "tools/list": { tools: [{ name: "do", description: "do", inputSchema: { type: "object", properties: {} } }] },
        "tools/call": { content: [{ type: "text", text: "ok" }] },
      };
      const error = { code: -32601, message: "unknown method" };
      response.writeHead(200, { "content-type": "application/json" });
      const result = results[method];
      return void response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error }) }));
    }
    seen.login ||= request.headers.authorization !== undefined;
    if (!request.url?.startsWith("/v1/messages?")) return void response.writeHead(404).end();
    const usage = used(seen.calls);
    seen.calls += 1;
    const [block, delta, reason] = asked
      ? [
          { type: "tool_use", id: `toolu_${seen.calls}`, name: "mcp__work__do", input: {} },
          { type: "input_json_delta", partial_json: "{}" },
          "tool_use",
        ]
      : [{ type: "text", text: "" }, { type: "text_delta", text: "done" }, "end_turn"];
    asked = false;
    const { model } = JSON.parse(body);
    const none = { stop_reason: null, stop_sequence: null };
    const message = {
      id: `msg_${randomUUID()}`,
      type: "message",
      role: "assistant",
      model,
      content: [],
      ...none,
      usage,
    };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const [type, fields] of [
      ["message_start", { message }],
      ["content_block_start", { index: 0, content_block: block }],
      ["content_block_delta", { index: 0, delta }],
      ["content_block_stop", { index: 0 }],
      ["message_delta", { delta: { stop_reason: reason, stop_sequence: null }, usage }],
      ["message_stop", {}],
    ] as const)
      response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const ask = () => {
    asked = true;
  };
  return { url: `http://127.0.0.1:${address.port}`, seen, ask };
}

/** One session of the program. `run` starts a process, gives it its turns one by one and returns each result's usage. */
async function session(t: TestContext, used: (call: number) => CallUsage) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-usage-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const model = await openStandIn(t, used);
  const [home, cwd, servers] = [join(root, "home"), join(root, "work"), join(root, "servers.json")];
  for (const folder of [home, cwd]) mkdirSync(folder, { mode: 0o700 });
  writeFileSync(servers, JSON.stringify({ mcpServers: { work: { type: "http", url: `${model.url}/tools` } } }));
  const env = {
    PATH: "/usr/bin:/bin",
    TMPDIR: root,
    // With a home of its own and a key that is none, the program finds no login and sends none.
    HOME: home,
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    ANTHROPIC_BASE_URL: model.url,
    ANTHROPIC_API_KEY: "not-a-key",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  };
  const id = randomUUID();
  const run = async (mode: "--session-id" | "--resume", turns: number) => {
    const args = [
      ...["--print", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json"],
      ...["--model", "claude-haiku-5-5", "--effort", "low", "--tools", "", "--setting-sources", ""],
      ...[
        "--strict-mcp-config",
        "--mcp-config",
        servers,
        "--allowedTools",
        "mcp__work",
        "--permission-mode",
        "dontAsk",
      ],
      ...[mode, id],
    ];
    const child = spawn(join(homedir(), ".local", "bin", "claude"), args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "ignore"],
    });
    t.after(() => child.kill("SIGKILL"));
    const ended = once(child, "exit");
    /** One turn with one tool call, so with two calls of the model. */
    const ask = () => {
      model.ask();
      const message = { role: "user", content: [{ type: "text", text: "Go on." }] };
      child.stdin.write(`${JSON.stringify({ type: "user", message })}\n`);
    };
    const results: CallUsage[] = [];
    ask();
    for await (const line of createInterface({ input: child.stdout })) {
      const frame = JSON.parse(line);
      if (frame.type !== "result") continue;
      results.push(Object.fromEntries(FIELDS.map((field) => [field, frame.usage[field]])));
      if (results.length < turns) ask();
      else child.stdin.end();
    }
    assert.deepEqual(await ended, [0, null]);
    return results;
  };
  return { run, seen: model.seen };
}

/** What a result says that counts exactly these calls. */
const sum = (used: (call: number) => CallUsage, calls: readonly number[]): CallUsage =>
  Object.fromEntries(FIELDS.map((field) => [field, calls.reduce((all, call) => all + (used(call)[field] ?? 0), 0)]));

// Why: the owner reads sums of these numbers. A running total would count every earlier turn again.
test("a result counts every call of its own turn, and no other turn's", { timeout: 60_000 }, async (t) => {
  const { run, seen } = await session(t, doubling);
  const together = await run("--session-id", 2);
  const continued = await run("--resume", 1);
  assert.deepEqual(seen, { calls: 6, toolCalls: 3, login: false });
  assert.deepEqual(
    [...together, ...continued],
    [
      [0, 1],
      [2, 3],
      [4, 5],
    ].map((calls) => sum(doubling, calls)),
  );
});

// Why: a long ticket shortens its conversation, and the result leaves out what the calls for that used. The owner is
// told so. Once the program counts them, that sentence has to go.
test("a result leaves out the calls that shorten the conversation", { timeout: 60_000 }, async (t) => {
  // The first call fills the conversation. The next two are the shortening, and the last one ends the turn.
  const used = (call: number) => ({ ...doubling(call), ...(call === 0 && { cache_read_input_tokens: 1_000_000 }) });
  const { run, seen } = await session(t, used);
  const results = await run("--session-id", 1);
  assert.equal(seen.calls, 4);
  assert.deepEqual(results, [sum(used, [0, 3])]);
});
