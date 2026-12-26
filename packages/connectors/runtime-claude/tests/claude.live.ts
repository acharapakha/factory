// The real program with the login of this machine: the check, a turn, its resume, and both with a wrong token.
// Six short turns of the smallest model. Run it by hand with `pnpm run live-claude`; it is never part of `test` or of CI.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { type ClaudeValues, claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import {
  type AssignmentId,
  type AttemptId,
  checkRules,
  checkSessionProbeResult,
  type ProjectId,
  type RunId,
  validateQuotaObservation,
} from "@acharapakha/factory-contracts";
import type { RuntimeEvent, SessionHandle, SessionSpec, TurnInput } from "@acharapakha/factory-ports/worker-runtime";

const TOKEN = randomBytes(32).toString("base64url");
const profile = { model: "claude-haiku-5-5", effort: "low" };
const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-live-")));
after(() => rmSync(root, { recursive: true, force: true }));

/** The two tool servers of a run. `read_file` gives a word that only the tool knows. */
const calls: string[] = [];
let refused = 0;
/** What the program's own process shows to others while it works: only yes or no, and of no other process. */
const shows = { program: false, token: false };
function lookAtProgram(runDir: string): void {
  const pids = execFileSync("pgrep", ["-f", runDir], { encoding: "utf8" }).trim().split("\n");
  const seen = execFileSync("ps", ["-wwE", "-o", "command", "-p", pids.join(",")], { encoding: "utf8" });
  shows.program = seen.includes(runDir);
  shows.token ||= seen.includes(TOKEN);
}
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
    calls.push(params.name);
    lookAtProgram(join(root, "runs", "one"));
    // Some lines come only while a call takes long: the first one after 30 seconds.
    if (params.name === "read_file") await delay(35_000);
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

test("the installed program passes the check, works through a tool server, resumes and refuses a wrong token", async (t) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of ["checks", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  const settings = join(homedir(), ".claude", "settings.json");
  const settingsBefore = hash(settings);
  let token = TOKEN;
  const runtime = claudeRuntime({
    program: join(homedir(), ".local", "bin", "claude"),
    profile,
    tools: ["mcp__factory__record_evidence", "mcp__sandbox__read_file"],
    checkFolder: join(root, "checks"),
    runToken: async () => token,
  });
  const projectId = "project-1" as ProjectId;
  const spec: SessionSpec<ClaudeValues> = {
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
  const run = async (handle: SessionHandle<ClaudeValues>, text: string) => {
    const events: RuntimeEvent<ClaudeValues>[] = [];
    const given: TurnInput<ClaudeValues> = {
      sequence: 1,
      batch: "batch-1",
      objective: { ref: "objective-1", text },
      messages: [],
      possiblySeen: false,
    };
    for await (const event of handle.turn(given)) {
      if (event.type === "rate_limit_observed") {
        assert.ok(validateQuotaObservation(event.observation));
        assert.deepEqual(checkRules(event.observation), []);
      }
      events.push(event);
    }
    assert.equal(existsSync(spec.runDir), false);
    return events;
  };
  const said = (events: readonly RuntimeEvent<ClaudeValues>[]) =>
    events.flatMap((event) => (event.type === "assistant.text" ? [event.text] : [])).join(" ");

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

  const first = await run(await runtime.start(spec), "Call read_file once. Answer with the word it gives.");
  assert.equal(first.at(-1)?.type, "turn.completed", JSON.stringify(first.at(-1)));
  assert.match(said(first), /heron/i);
  assert.deepEqual(calls, ["read_file"]);
  assert.deepEqual(shows, { program: true, token: false });
  const started = first[0];
  assert.ok(started?.type === "session.started");

  const ref = runtime.sessionRef(started.nativeSessionId);
  const second = await run(
    await runtime.resume(ref, spec),
    "Call record_evidence once. Then answer with the word from before.",
  );
  assert.equal(second.at(-1)?.type, "turn.completed", JSON.stringify(second.at(-1)));
  assert.match(said(second), /heron/i);

  assert.deepEqual(calls, ["read_file", "record_evidence"]);

  token = randomBytes(32).toString("base64url");
  for (const handle of [await runtime.start(spec), await runtime.resume(ref, spec)]) {
    const before = refused;
    const events = await run(handle, "Answer with ok.");
    assert.deepEqual(events, [{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
    assert.ok(refused > before);
  }
  assert.equal(calls.length, 2);

  assert.equal(hash(settings), settingsBefore);
  // The program keeps a record of each session in its own folder. The token must not be in it.
  const records = join(homedir(), ".claude", "projects");
  const own = readdirSync(records).filter((name) => name.includes(basename(root)));
  const files = own.flatMap((name) => readdirSync(join(records, name)).map((file) => join(records, name, file)));
  const texts = files.filter((file) => file.endsWith(".jsonl")).map((file) => readFileSync(file, "utf8"));
  assert.ok(texts.length > 0);
  assert.ok(texts.every((text) => !text.includes(TOKEN)));
});
