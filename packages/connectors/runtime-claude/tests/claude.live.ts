// The real program with the login of this machine: the check, one turn and its resume. Four short turns of the
// smallest model. Run it by hand with `pnpm run live-claude`; it is never part of `test` or of CI.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { type ClaudeValues, claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { checkRules, checkSessionProbeResult } from "@acharapakha/factory-contracts";
import type { RuntimeEvent, SessionHandle, SessionSpec, TurnInput } from "@acharapakha/factory-ports/worker-runtime";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";

const TOKEN = randomBytes(32).toString("base64url");
const profile = { model: "claude-haiku-5-5", effort: "low" };
const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-live-")));
after(() => rmSync(root, { recursive: true, force: true }));

/** The two tool servers of a run. `read_file` gives a word that only the tool knows. */
const calls: string[] = [];
let processList = "";
const server = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  if (request.headers.authorization !== `Bearer ${TOKEN}`) {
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
    calls.push(params.name);
    // With the environment of each process, while the program is at work.
    processList = execFileSync("ps", ["-axwwE", "-o", "command"], { encoding: "utf8", maxBuffer: 2 ** 26 });
  }
  const results: Record<string, object> = {
    initialize: {
      protocolVersion: params?.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "live", version: "1" },
    },
    "tools/list": { tools: [{ name, description: name, inputSchema: { type: "object", properties: {} } }] },
    "tools/call": { content: [{ type: "text", text: "The word is heron." }] },
  };
  const result = results[method];
  const error = { code: -32601, message: "unknown method" };
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result === undefined ? { error } : { result }) }));
});

const hash = (path: string) =>
  existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : "none";

test("the installed program passes the check, works through a tool server and resumes", async (t) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of ["checks", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  const settings = join(homedir(), ".claude", "settings.json");
  const settingsBefore = hash(settings);
  const runtime = claudeRuntime({
    program: join(homedir(), ".local", "bin", "claude"),
    profile,
    tools: ["mcp__factory__record_evidence", "mcp__sandbox__read_file"],
    checkFolder: join(root, "checks"),
    runToken: async () => TOKEN,
  });
  const turn = aLogicalTurn();
  const spec: SessionSpec<ClaudeValues> = {
    project: turn.projectId,
    assignment: turn.assignmentId,
    fence: aFence(),
    assembly: "assembly-1",
    workspace: { kind: "clone", path: "/workspace" },
    runDir: join(root, "runs", "one"),
    prompt: "Do exactly what the objective says. Be brief.",
    gatewayUrl: `${base}/factory`,
    workspaceToolsUrl: `${base}/sandbox`,
    profile,
    ceiling: "ceiling-1",
  };
  const run = async (handle: SessionHandle<ClaudeValues>, text: string) => {
    const events: RuntimeEvent<ClaudeValues>[] = [];
    const given: TurnInput<ClaudeValues> = {
      sequence: 1,
      batch: "batch-1",
      objective: { ref: "objective-1", text },
      messages: [],
      possiblySeen: false,
    };
    for await (const event of handle.turn(given)) events.push(event);
    assert.equal(existsSync(spec.runDir), false);
    return events;
  };
  const said = (events: readonly RuntimeEvent<ClaudeValues>[]) =>
    events.flatMap((event) => (event.type === "assistant.text" ? [event.text] : [])).join(" ");

  const request = {
    requestId: "live-1",
    projectId: turn.projectId,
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

  const first = await run(await runtime.start(spec), "Call read_file once. Answer with the word it gives.");
  assert.equal(first.at(-1)?.type, "turn.completed", JSON.stringify(first.at(-1)));
  assert.match(said(first), /heron/i);
  assert.deepEqual(calls, ["read_file"]);
  assert.ok(processList.includes(spec.runDir), "the process list must show the program");
  assert.equal(processList.includes(TOKEN), false);
  const started = first[0];
  assert.ok(started?.type === "session.started");

  const ref = await runtime.sessionRef(started.nativeSessionId, spec);
  const second = await run(await runtime.resume(ref, spec), "Which word was it? Answer with it. Call no tool.");
  assert.equal(second.at(-1)?.type, "turn.completed", JSON.stringify(second.at(-1)));
  assert.match(said(second), /heron/i);

  assert.equal(hash(settings), settingsBefore);
  // The program keeps a record of each session in its own folder. The token must not be in it.
  const records = join(homedir(), ".claude", "projects");
  const own = readdirSync(records).filter((name) => name.includes(basename(root)));
  const files = own.flatMap((name) => readdirSync(join(records, name)).map((file) => join(records, name, file)));
  const texts = files.filter((file) => file.endsWith(".jsonl")).map((file) => readFileSync(file, "utf8"));
  assert.ok(texts.length > 0);
  assert.ok(texts.every((text) => !text.includes(TOKEN)));
});
