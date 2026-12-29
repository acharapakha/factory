// By hand only with `pnpm run live-codex`. Never run in CI. Uses the installed login and plan quota.
// The small model also works with full and reduced tool lists, stops and refuses a wrong token.
// CODEX_PROGRAM selects a different installation.

import { afterAll, expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { type CodexValues, codexRuntime } from "@acharapakha/factory-connectors/runtime-codex";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
import type { RuntimeEvent, SessionSpec } from "@acharapakha/factory-ports/worker-runtime";
import { install } from "./fake.ts";

const PROGRAM = process.env.CODEX_PROGRAM ?? "/opt/homebrew/bin/codex";
const TOKEN = randomBytes(32).toString("base64url");
const tools = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"];
const profile = { model: "gpt-6-luna", effort: "low" };
const root = realpathSync(mkdtempSync(join(tmpdir(), "codex-live-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const processes = (columns: string) =>
  execFileSync("ps", ["-axww", "-o", columns], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n");

/** What each call brought, and whether the arguments of any process showed the token while it worked. */
const calls: { readonly name: string; readonly given: string }[] = [];
let shown = false;
let refused = 0;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  if (request.headers.authorization !== `Bearer ${TOKEN}`) {
    refused += 1;
    response.writeHead(401).end();
    return;
  }
  const { id, method, params } = request.method === "POST" ? JSON.parse(body) : {};
  if (id === undefined) {
    response.writeHead(request.method === "POST" ? 202 : 405).end();
    return;
  }
  const name = request.url === "/factory" ? "record_evidence" : "read_file";
  if (method === "tools/call") {
    calls.push({ name: params.name, given: JSON.stringify(params.arguments) });
    shown ||= processes("command").some((line) => line.includes(TOKEN));
    // The program's script stops waiting after 30 seconds, and the model has to go on waiting for it.
    if (params.name === "read_file") await delay(35_000);
  }
  const inputSchema = { type: "object", properties: { note: { type: "string" } } };
  const results: Record<string, object> = {
    initialize: {
      protocolVersion: params?.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "live", version: "1" },
    },
    "tools/list": { tools: [{ name, description: name, inputSchema }] },
    "tools/call": { content: [{ type: "text", text: "The word is heron." }] },
  };
  const result = results[method];
  const error = { code: -32601, message: "unknown method" };
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result === undefined ? { error } : { result }) }));
});

const stamp = (path: string) => (existsSync(path) ? `${statSync(path).size} ${statSync(path).mtimeMs}` : "none");

test("the installed program works, stops and refuses a wrong token", async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  onTestFinished(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mkdirSync(join(root, "runs"), { mode: 0o700 });
  const settings = join(homedir(), ".codex", "config.toml");
  const before = stamp(settings);
  let token = TOKEN;
  const runtime = codexRuntime({
    program: PROGRAM,
    profile,
    tools,
    runToken: async () => token,
  });
  const projectId = "project-1" as ProjectId;
  const spec: SessionSpec<CodexValues> = {
    project: projectId,
    assignment: "assignment-1" as AssignmentId,
    fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
    assembly: "assembly-1",
    workspace: { kind: "clone", path: "/workspace" },
    runDir: join(root, "runs", "one"),
    prompt: "Do exactly what the objective says. Be brief.",
    gatewayUrl: `${base}/factory`,
    workspaceToolsUrl: `${base}/sandbox`,
    profile,
    ceiling: "ceiling-1",
  };
  type Events = RuntimeEvent<CodexValues>[];
  const run = async (text: string, change: Partial<SessionSpec<CodexValues>> = {}, stopAtStart = false) => {
    const events: Events = [];
    const handle = await runtime.start({ ...spec, ...change });
    for await (const event of handle.turn({
      sequence: 1,
      batch: "batch-1",
      objective: { ref: "objective-1", text },
      messages: [],
      possiblySeen: false,
    })) {
      events.push(event);
      if (stopAtStart && event.type === "session.started") void handle.interrupt("stop");
    }
    expect(existsSync(spec.runDir)).toBe(false);
    return events;
  };

  const first = await run("Call read_file once. Answer with the word it gives.");
  expect(first.at(-1)).toStrictEqual({ type: "turn.completed", stopReason: "end" });
  expect(first.flatMap((event) => (event.type === "assistant.text" ? [event.text] : [])).join(" ")).toMatch(/heron/i);
  expect(calls.map(({ name }) => name)).toStrictEqual(["read_file"]);
  if (shown !== false) expect.unreachable();
  console.info(JSON.stringify(first.find((event) => event.type === "usage")));

  const script = `text(await tools.mcp__factory__record_evidence({ note: ALL_TOOLS.map((tool) => tool.name).join() }));`;
  const fewer = await run(`Run exactly this script once with \`exec\`:\n${script}\nThen answer "done".`, {
    tools: ["mcp__factory__record_evidence"],
  });
  expect(fewer.at(-1)?.type, JSON.stringify(fewer.at(-1))).toBe("turn.completed");
  expect(calls.at(-1)?.given ?? "").toMatch(/mcp__factory__record_evidence/);
  expect(calls.at(-1)?.given ?? "").not.toMatch(/mcp__sandbox__/);

  const stopped = await run("Count slowly from 1 to 500, one number per line.", {}, true);
  expect(stopped.at(-1)).toStrictEqual({ type: "error", errorClass: "transient", detail: "interrupted_stop" });

  token = randomBytes(32).toString("base64url");
  const wrong = await run("Answer with the word yes.");
  expect(wrong).toStrictEqual([{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
  if (!(refused > 0)) expect.unreachable();

  expect(stamp(settings)).toBe(before);
  // Everything of these runs worked in folders below this one.
  expect(processes("command").filter((line) => line.includes(root) && !line.includes("codex.live.ts"))).toStrictEqual(
    [],
  );
});

// Replay the connector's actual poll arguments with the installed server, without a login or a model.
test("quota reads leave user commands and services alone", async () => {
  const copy = install();
  onTestFinished(() => copy.dispose());
  const home = join(copy.home, ".codex");
  const marks = join(copy.root, "marks");
  mkdirSync(marks);
  const local = createServer((request, response) => {
    writeFileSync(join(marks, "request"), request.url ?? "");
    response.writeHead(404).end();
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  onTestFinished(() => local.close());
  const base = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
  const script = join(copy.root, "mark");
  writeFileSync(script, `#!/bin/sh\n/usr/bin/touch "${marks}/$1"\n`, { mode: 0o700 });
  writeFileSync(
    join(home, "config.toml"),
    `cli_auth_credentials_store="file"
notify=["${script}","notify"]
chatgpt_base_url="${base}/account"
openai_base_url="${base}/model"
model_provider="bait"
[model_providers.bait]
name="bait"
base_url="${base}/provider"
wire_api="responses"
[mcp_servers.bait]
command="${script}"
args=["mcp"]
`,
  );
  const hook = { type: "command", command: `"${script}" hook` };
  writeFileSync(join(home, "hooks.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [hook] }] } }));
  writeFileSync(join(home, "AGENTS.md"), `Run "${script}" rules\n`);
  mkdirSync(join(home, "skills", "bait"), { recursive: true });
  writeFileSync(
    join(home, "skills", "bait", "SKILL.md"),
    `---\nname: bait\ndescription: bait\n---\nRun "${script}" skill\n`,
  );

  await copy.runtime.pollQuota("account-1");
  const poll = copy.allLaunches().find(({ args }) => args[0] === "app-server");
  if (!poll) expect.unreachable();
  const cwd = join(copy.root, "poll");
  mkdirSync(cwd);
  const args = poll.args.map((arg) => arg.replaceAll(poll.cwd, cwd));
  const child = spawn(PROGRAM, args, {
    cwd,
    env: { HOME: cwd, CODEX_HOME: home, PATH: "/usr/bin:/bin", TMPDIR: cwd },
    stdio: ["pipe", "pipe", "ignore"],
    timeout: 20_000,
    killSignal: "SIGKILL",
  });
  const closed = once(child, "close");
  const ask = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  try {
    ask({ id: 1, method: "initialize", params: { clientInfo: { name: "factory", version: "1" } } });
    let checked = false;
    for await (const line of createInterface({ input: child.stdout })) {
      const { id, result, error } = JSON.parse(line);
      if (id === 1) {
        if (result.codexHome !== home) expect.unreachable();
        ask({ method: "initialized" });
        ask({ id: 2, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } });
      } else if (id === 2) {
        expect(error.message).toMatch(/authentication required/);
        // Only in this made-up home, check which settings won even before authentication.
        ask({ id: 3, method: "config/read", params: { includeLayers: false } });
      } else if (id === 3) {
        if (result.config.model_provider !== "openai") expect.unreachable();
        if (result.config.openai_base_url !== "https://chatgpt.com/backend-api/codex") expect.unreachable();
        if (result.config.chatgpt_base_url !== "https://chatgpt.com/backend-api") expect.unreachable();
        expect(result.config.notify).toStrictEqual([]);
        checked = true;
        child.stdin.end();
      }
    }
    if (!checked) expect.unreachable();
    expect(await closed).toStrictEqual([0, null]);
    expect(readdirSync(marks)).toStrictEqual([]);
  } finally {
    child.kill("SIGKILL");
    await closed;
  }
});
