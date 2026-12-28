// By hand only with `pnpm run live-codex`. Never run in CI. Uses the installed login and plan quota.
// Check both the small model and the model automatic review selects. Each check can try its live turn twice.
// The small model also works with full and reduced tool lists, stops and refuses a wrong token.
// CODEX_PROGRAM selects a different installation.

import assert from "node:assert/strict";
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
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { type CodexValues, codexRuntime, findCodexReviewer } from "@acharapakha/factory-connectors/runtime-codex";
import {
  type AssignmentId,
  type AttemptId,
  checkRules,
  checkSessionProbeResult,
  type ProjectId,
  type RunId,
} from "@acharapakha/factory-contracts";
import type { RuntimeEvent, SessionSpec } from "@acharapakha/factory-ports/worker-runtime";
import { install } from "./fake.ts";

const PROGRAM = process.env.CODEX_PROGRAM ?? "/opt/homebrew/bin/codex";
const TOKEN = randomBytes(32).toString("base64url");
const tools = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"];
const profile = { model: "gpt-6-luna", effort: "low" };
const root = realpathSync(mkdtempSync(join(tmpdir(), "codex-live-")));
after(() => rmSync(root, { recursive: true, force: true }));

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

test("the model chosen for automatic review passes the check", async () => {
  const reviewer = await findCodexReviewer({ program: PROGRAM, tools });
  assert.equal(reviewer.state, "ready", reviewer.state === "check_failed" ? reviewer.reason : reviewer.state);
});

/** Tells a change without opening the file. */
const stamp = (path: string) => (existsSync(path) ? `${statSync(path).size} ${statSync(path).mtimeMs}` : "none");

test("the installed program passes the check, works, stops and refuses a wrong token", async (t) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of ["checks", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  const settings = join(homedir(), ".codex", "config.toml");
  const before = stamp(settings);
  let token = TOKEN;
  const runtime = codexRuntime({
    program: PROGRAM,
    profile,
    tools,
    checkFolder: join(root, "checks"),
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
    assert.equal(existsSync(spec.runDir), false);
    return events;
  };

  const request = {
    requestId: "live-1",
    projectId,
    profileId: "live",
    probeGeneration: 1,
    trigger: "probe_started" as const,
    ...(await runtime.pins()),
  };
  const result = await runtime.probe(request);
  t.diagnostic(`${request.cliVersion}: ${result.outcome}, control ${result.evidence?.positiveControl}`);
  for (const [route, found] of Object.entries(result.evidence?.routeResults ?? {})) t.diagnostic(`${route}: ${found}`);
  assert.equal(result.outcome, "isolated");
  assert.deepEqual([...checkRules(result), ...checkSessionProbeResult(request, result)], []);
  assert.deepEqual(readdirSync(join(root, "checks")), []);

  const first = await run("Call read_file once. Answer with the word it gives.");
  assert.deepEqual(first.at(-1), { type: "turn.completed", stopReason: "end" });
  assert.match(first.flatMap((event) => (event.type === "assistant.text" ? [event.text] : [])).join(" "), /heron/i);
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["read_file"],
  );
  assert.equal(shown, false);
  t.diagnostic(JSON.stringify(first.find((event) => event.type === "usage")));

  const script = `text(await tools.mcp__factory__record_evidence({ note: ALL_TOOLS.map((tool) => tool.name).join() }));`;
  const fewer = await run(`Run exactly this script once with \`exec\`:\n${script}\nThen answer "done".`, {
    tools: ["mcp__factory__record_evidence"],
  });
  assert.equal(fewer.at(-1)?.type, "turn.completed", JSON.stringify(fewer.at(-1)));
  assert.match(calls.at(-1)?.given ?? "", /mcp__factory__record_evidence/);
  assert.doesNotMatch(calls.at(-1)?.given ?? "", /mcp__sandbox__/);

  const stopped = await run("Count slowly from 1 to 500, one number per line.", {}, true);
  assert.deepEqual(stopped.at(-1), { type: "error", errorClass: "transient", detail: "interrupted_stop" });

  token = randomBytes(32).toString("base64url");
  const wrong = await run("Answer with the word yes.");
  assert.deepEqual(wrong, [{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
  assert.ok(refused > 0);

  assert.equal(stamp(settings), before);
  // Everything of these runs worked in folders below this one.
  assert.deepEqual(
    processes("command").filter((line) => line.includes(root) && !line.includes("codex.live.ts")),
    [],
  );
});

// Replay the connector's actual poll arguments with the installed server, without a login or a model.
test("quota reads leave user commands and services alone", async (t) => {
  const copy = install();
  t.after(() => copy.dispose());
  assert.equal((await copy.probe()).outcome, "isolated");
  const home = join(copy.home, ".codex");
  const marks = join(copy.root, "marks");
  mkdirSync(marks);
  const local = createServer((request, response) => {
    writeFileSync(join(marks, "request"), request.url ?? "");
    response.writeHead(404).end();
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  t.after(() => local.close());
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
  assert.ok(poll);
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
        assert.equal(result.codexHome, home);
        ask({ method: "initialized" });
        ask({ id: 2, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } });
      } else if (id === 2) {
        assert.match(error.message, /authentication required/);
        // Only in this made-up home, check which settings won even before authentication.
        ask({ id: 3, method: "config/read", params: { includeLayers: false } });
      } else if (id === 3) {
        assert.equal(result.config.model_provider, "openai");
        assert.equal(result.config.openai_base_url, "https://chatgpt.com/backend-api/codex");
        assert.equal(result.config.chatgpt_base_url, "https://chatgpt.com/backend-api");
        assert.deepEqual(result.config.notify, []);
        checked = true;
        child.stdin.end();
      }
    }
    assert.ok(checked);
    assert.deepEqual(await closed, [0, null]);
    assert.deepEqual(readdirSync(marks), []);
  } finally {
    child.kill("SIGKILL");
    await closed;
  }
});
