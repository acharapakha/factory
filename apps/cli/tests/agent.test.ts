import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

const source = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const OWNERS = "owner-login-canary";
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };

/** An agent started from the owner's terminal: the owner's login is in its environment, its own is in a file. */
async function agentEnvironment(t: TestContext, baseUrl: string, login = "synthetic-chat", owner = OWNERS) {
  const { FACTORY_TOKEN: _, ...rest } = await factoryEnvironment(t, baseUrl);
  const file = join(rest.FACTORY_STATE_DIR, "login");
  await writeFile(file, `${login}\n`, { mode: 0o600 });
  return { ...rest, FACTORY_TOKEN: owner, FACTORY_TOKEN_FILE: file };
}

async function agent(t: TestContext, scenario: string) {
  const server = await terminalServer(t, scenario);
  const env = await agentEnvironment(t, server.baseUrl);
  const run = (...args: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, [source("main.ts"), ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
        resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
    });
  return { ...server, env, run };
}

async function connect(t: TestContext, env: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: source("mcp.ts"), env }));
  t.after(() => client.close());
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name: `factory_${name}`, arguments: input });
    const [part] = content;
    assert.ok(part?.type === "text");
    return { text: part.text, isError: isError === true };
  };
  return { client, call, json: async (...args: Parameters<typeof call>) => JSON.parse((await call(...args)).text) };
}

// Why: a chat without a shell has only these tools. They must carry a ticket from the queue to the owner's decision, and
// none of them may take that decision.
test("an agent goes from the queue to what waits for the owner over MCP", async (t) => {
  const loginRoot = await realpath(await mkdtemp(join(tmpdir(), "factory-chat-logins-")));
  t.after(() => rm(loginRoot, { recursive: true, force: true }));
  const makeLogin = (device: string, owner?: string) =>
    execFileSync(process.execPath, ["src/main.ts", "login", "create", device, ...(owner ? ["--chats"] : [])], {
      cwd: new URL("../../api/", import.meta.url),
      env: { FACTORY_LOGIN_ROOT: loginRoot, ...(owner && { FACTORY_TOKEN: owner }) },
      encoding: "utf8",
      timeout: 10_000,
    }).trim();
  const owner = makeLogin("owner");
  const chat = makeLogin("chat", owner);
  const { baseUrl, observed } = await terminalServer(t, "asks", undefined, loginRoot);
  const env = await agentEnvironment(t, baseUrl, owner, owner);
  const { client, call, json } = await connect(t, env);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map(({ name }) => name.replace("factory_", "")),
    [
      "projects",
      "project_add",
      "queue",
      "ticket",
      "start",
      "status",
      "waiting",
      "change",
      "result",
      "connector_guide",
      "connector_check",
      "own_list",
      "own_add",
      "own_undo",
    ],
  );
  assert.match(client.getInstructions() ?? "", /login create <device> --chats/);
  for (const { name, inputSchema } of tools) {
    if (name.startsWith("factory_own_")) assert.equal(Object.hasOwn(inputSchema.properties ?? {}, "project"), false);
  }
  assert.match(tools.find(({ name }) => name === "factory_start")?.description ?? "", /chat login/);

  const capabilities = ["/v1/capabilities", "/v1/projects/proj-1/capabilities"];
  const badLogin = await call("start", { ticket: "EX-1", digest: `sha256:${"b".repeat(64)}` });
  assert.equal(badLogin.isError, true);
  assert.equal(JSON.parse(badLogin.text).code, "agent_login_required");
  assert.match(badLogin.text, /login create <device> --chats/);
  assert.ok(!badLogin.text.includes(owner));
  assert.deepEqual((await observed()).requests, capabilities);

  await writeFile(env.FACTORY_TOKEN_FILE, chat);
  for (const commandId of ["unsent-1", "unsent-2"]) {
    assert.equal((await json("status", { commandId })).status, "unknown");
  }
  assert.deepEqual((await observed()).requests, [...capabilities, ...capabilities]);

  assert.deepEqual((await json("projects")).projects, [{ projectId: "proj-1", name: "one" }]);
  const { ready, waiting } = await json("queue");
  assert.deepEqual([ready.length, ready[0].key, waiting[0].waitsFor.length], [1, "EX-1", 3]);
  const { digest } = await json("ticket", { ticket: "EX-1" });
  assert.equal((await call("start", { ticket: "EX-1" })).isError, true, "a start needs the digest of what was read");
  assert.equal((await json("start", { ticket: "EX-1", digest })).result.id, "item-1");
  const status = await json("status", { item: "item-1" });
  assert.match(status.next, /approved or rejected/);
  const { after } = await json("status");
  const [active] = (await json("status", { after })).items;
  assert.equal(active.itemId, "item-2");
  assert.doesNotMatch(active.next, /Nobody has to/);
  assert.match(active.next, /Writer questions were not checked/);

  // The question holds a sign that turns text around.
  assert.doesNotMatch((await call("waiting")).text, /\p{Cf}/u);
  const { approvals, questions, unknown, more } = await json("waiting");
  assert.equal(more, false);
  assert.deepEqual(approvals[0].ownerDecides[0], "node apps/cli/src/main.ts approve appr-1");
  assert.deepEqual([questions[0].itemId, questions[0].options, unknown], ["item-2", ["Old", "New"], []]);
  for (const path of [
    "approvals/appr-1/responses",
    "work/item-1/commands/cancel",
    "work/item-2/commands/steer",
    "pipelines/item-2/answers",
  ]) {
    // The production HTTP binding refuses owner decisions before reading their inputs.
    for (const [login, code] of [
      [chat, "access_denied"],
      [owner, "invalid_request"],
    ]) {
      const response = await fetch(`${baseUrl}/v1/projects/proj-1/${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${login}`, "content-type": "application/json" },
        body: "{}",
      });
      assert.equal((await response.json()).code, code, path);
    }
  }
  assert.deepEqual(
    (await observed()).writes.map(({ operationName, expectedRevision }) => [operationName, expectedRevision]),
    [["SubmitIntake", digest]],
  );

  await writeFile(env.FACTORY_TOKEN_FILE, owner);
  const before = (await observed()).requests.length;
  assert.equal(JSON.parse((await call("projects")).text).code, "agent_login_required");
  assert.deepEqual((await observed()).requests.slice(before), capabilities);
});

interface CapabilityLists {
  readonly instance: readonly string[];
  readonly projects: Readonly<Record<string, readonly string[]>>;
}

async function capabilityServer(t: TestContext, lists: () => CapabilityLists) {
  const requests: (string | undefined)[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    const { instance, projects } = lists();
    const projectId = /^\/v1\/projects\/([^/]+)\/capabilities$/.exec(request.url ?? "")?.[1];
    const answer =
      request.url === "/versions"
        ? versions
        : request.url === "/v1/capabilities"
          ? { versions, authorizedChoices: Object.keys(projects), operations: instance }
          : projectId && {
              projectId,
              versions,
              name: "fixture",
              operations: projects[projectId],
              channels: [],
            };
    response.writeHead(answer ? 200 : 500, { "content-type": "application/json" }).end(JSON.stringify(answer));
  }).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { requests, ...(await connect(t, await agentEnvironment(t, `http://127.0.0.1:${address.port}`))) };
}

for (const { instance, projects, refused } of [
  { instance: ["UpdateMachineSettings"], projects: {}, refused: true },
  { instance: [], projects: { "proj-1": [], "proj-2": ["UploadEnrollmentSecret"] }, refused: true },
  { instance: ["FutureOperation"], projects: {}, refused: true },
  { instance: ["RequestProject"], projects: { "proj-1": [] }, refused: false },
] as const) {
  const projectOperations: Readonly<Record<string, readonly string[]>> = projects;
  const authorizedChoices = Object.keys(projectOperations);
  const operation = [...instance, ...Object.values(projectOperations).flat()][0];
  test(`the login check ${refused ? "refuses" : "accepts"} ${operation}`, async (t) => {
    const { call, requests } = await capabilityServer(t, () => ({ instance, projects: projectOperations }));
    const result = await call("status", {
      commandId: "unsent",
      ...(authorizedChoices.length && { project: "proj-1" }),
    });
    assert.equal(result.isError, refused);
    assert.equal(
      refused ? JSON.parse(result.text).code : JSON.parse(result.text).status,
      refused ? "agent_login_required" : "unknown",
    );
    assert.equal(requests[0], "/v1/capabilities");
    assert.deepEqual(
      requests.slice(1).sort(),
      authorizedChoices.map((id) => `/v1/projects/${id}/capabilities`),
    );
  });
}

// Why: without a project an owner's login looks like a chat's. The tool would ask for projects as the owner.
test("a login that opens no project is refused, and checked again when it opens one", async (t) => {
  let projects: CapabilityLists["projects"] = {};
  const { call, json } = await capabilityServer(t, () => ({ instance: ["GetCapabilities", "GetVersions"], projects }));
  assert.equal((await json("projects")).code, "agent_login_unproven");
  // A repeat of an earlier request keeps its ID, because that request may be stored all the same.
  const requestId = "00000000-0000-4000-8000-00000000000a";
  const repeated = await json("project_add", { repository: "octo/docs", team: "Docs", requestId });
  assert.deepEqual([repeated.status, repeated.requestId], ["unknown", requestId]);
  projects = { "proj-1": ["SubmitApprovalDecision"] };
  // An unsent receipt has no discovery of its own.
  const result = await call("status", { commandId: "unsent" });
  assert.equal(result.isError, true);
  assert.equal(JSON.parse(result.text).code, "agent_login_required");
});

test("changed capabilities are checked after a login has been accepted", async (t) => {
  let instance: readonly string[] = ["GetCapabilities", "GetVersions"];
  let projects: CapabilityLists["projects"] = { "proj-1": ["GetTicket", "SubmitIntake"] };
  const { call, json, requests } = await capabilityServer(t, () => ({ instance, projects }));
  assert.equal((await json("status", { commandId: "unsent" })).status, "unknown");
  const before = requests.length;
  projects = { "proj-1": ["GetTicket", "SubmitIntake", "SubmitApprovalDecision"] };
  assert.equal((await json("ticket", { ticket: "EX-1" })).code, "agent_login_required");
  assert.equal((await json("projects")).code, "agent_login_required");
  projects = { "proj-1": ["GetTicket", "SubmitIntake"] };
  instance = ["GetCapabilities", "GetVersions", "FutureOperation"];
  const result = await call("projects");
  assert.equal(result.isError, true);
  assert.equal(JSON.parse(result.text).code, "agent_login_required");
  const discovery = ["/versions", "/v1/capabilities"];
  const project = "/v1/projects/proj-1/capabilities";
  assert.deepEqual(requests.slice(before), [...discovery, project, ...discovery, project, ...discovery]);
});

// Why: a change that is cut without a word would be taken for the whole one.
test("a long change comes in pages that say where the next one starts", async (t) => {
  const { env } = await agent(t, "diff-large");
  const { json } = await connect(t, env);
  const first = await json("change", { approval: "appr-1" });
  assert.equal(first.next, 16_000);
  assert.equal(first.untrustedText.length, first.next);
  const last = await json("change", { approval: "appr-1", from: first.length - 500 });
  assert.equal(last.untrustedText.length, 500);
  assert.equal(last.next, undefined);
  assert.doesNotMatch(JSON.stringify(last), /Decide with:/);
});

// Why: a new ending and digest must never be attached to a different beginning.
test("every ticket continuation requires the original revision", async (t) => {
  const { env } = await agent(t, "paged-ticket");
  const { call, json } = await connect(t, env);
  const ticket = "EX-1";
  const first = await json("ticket", { ticket });
  assert.ok(first.untrustedText.includes("Title"));
  assert.equal(first.digest, undefined);
  const from = first.next;
  assert.equal(from, 16_000);
  const last = await json("ticket", { ticket, from, revision: first.revision });
  assert.match(last.untrustedText, /original/);
  assert.equal(last.digest, first.revision);
  for (const args of [
    { ticket, from, revision: first.revision },
    { ticket, from },
  ]) {
    const result = await call("ticket", args);
    assert.equal(result.isError, true);
    assert.equal(JSON.parse(result.text).code, "stale_revision");
    assert.doesNotMatch(result.text, /untrustedText|sha256:/);
  }
});

test("a transient ticket refusal stays a refusal", async (t) => {
  const { env } = await agent(t, "transient-ticket");
  const result = await (await connect(t, env)).call("ticket", { ticket: "EX-1" });
  assert.equal(result.isError, true);
  assert.equal(JSON.parse(result.text).code, "timeout");
});

test("a login expiring during the mark read stops waiting", async (t) => {
  const { run } = await agent(t, "mark-expired");
  const result = await run("waiting", "--json");
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stderr).code, "unauthenticated");
});

test("status JSON skips the terminal's steps and summary", async (t) => {
  const { run, observed, env } = await agent(t, "received");
  const data = JSON.parse((await run("status", "item-1", "--json")).stdout);
  assert.equal(data.status, "received");
  assert.equal((await observed()).stepReads, 0);
  assert.ok(!("now" in data || "next" in data));
  const status = await (await connect(t, env)).json("status", { item: "item-1" });
  assert.match(status.next, /Steps for the owner were not checked/);
  assert.doesNotMatch(status.next, /Nobody has to/);
});

// Why: a chat passes "nobody has to act" on to the owner, whose answer the writer may be waiting for.
test("the tool says that a question is unknown when the conversation can't be read", async (t) => {
  const { env } = await agent(t, "talk-denied");
  const status = await (await connect(t, env)).json("status", { item: "item-1" });
  assert.equal(status.openQuestion, null);
  assert.doesNotMatch(status.next, /Nobody has to/);
  const { env: readable } = await agent(t, "agent-at-work");
  const checked = await (await connect(t, readable)).json("status", { item: "item-1" });
  assert.equal(checked.openQuestion, false);
  assert.match(checked.next, /Nobody has to/);
});

// Why: discovery can still dispatch a start after its caller gives up.
test("cancelling a start closes only its own discovery request", { timeout: 10000 }, async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const env = await agentEnvironment(t, `http://127.0.0.1:${address.port}`);
  const { client, json } = await connect(t, env);
  const controller = new AbortController();
  const request = once(server, "request");
  const args = { ticket: "EX-1", digest: `sha256:${"b".repeat(64)}` };
  const failed = assert.rejects(
    client.callTool({ name: "factory_start", arguments: args }, { signal: controller.signal }),
  );
  const [, response] = await request;
  const next = once(server, "request", { signal: AbortSignal.timeout(3000) });
  const other = json("status", { commandId: "unsent" });
  // Observe the second request while the first is still outstanding.
  const [, nextResponse] = await next;
  const closed = once(response, "close", { signal: AbortSignal.timeout(3000) });
  controller.abort();
  await failed;
  await closed;
  nextResponse
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify({ versions, authorizedChoices: [], operations: ["GetCapabilities", "GetVersions"] }));
  assert.equal((await other).code, "agent_login_unproven", "the second call got its own answer");
});

// Why: the server inherits the owner's environment. With the owner's login a chat could do everything the owner can.
test("the tools never use FACTORY_TOKEN, and no answer holds a login", async (t) => {
  const { FACTORY_TOKEN_FILE: file, ...env } = (await agent(t, "pending")).env;
  const missing = await (await connect(t, { ...env, FACTORY_TOKEN: "synthetic-alice" })).call("projects");
  assert.equal(missing.isError, true);
  assert.equal(JSON.parse(missing.text).code, "agent_login_missing");
  await chmod(file, 0o644);
  const open = await (await connect(t, { ...env, FACTORY_TOKEN_FILE: file })).call("projects");
  assert.equal(JSON.parse(open.text).code, "unauthenticated");
  assert.doesNotMatch(missing.text + open.text, /synthetic-alice|synthetic-chat|owner-login-canary|login create/);
});

// Why: an agent in the owner's terminal must act under its own name, and silence must never look like "nothing waits".
test("the command uses the login file first and says what it can't read", async (t) => {
  const { run } = await agent(t, "pending");
  const { status, stdout, stderr } = await run("waiting");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Approval appr-1 of item-1: .* Critical: unknown$/m);
  assert.match(stdout, /^Unknown, because it can't be read: steps\.$/m);
  const denied = JSON.parse((await run("--project", "unopened", "queue", "--json")).stderr);
  assert.equal(denied.code, "access_denied");
  assert.match(denied.message, /A chat login can read and start tickets/);
  for (const { now, next } of JSON.parse((await run("list", "--json")).stdout).items) assert.ok(now && next);
  const guide = (await run("guide")).stdout;
  assert.ok(!guide.includes(source("../../../")));
  assert.match(guide, /login create <device> --chats/);
  assert.equal(JSON.parse((await run("guide", "--json")).stdout).guide, guide.trimEnd());
});

// Why: a chat that is asked for a report must not start a change instead.
test("a chat starts the kind of work that the user asked for", async (t) => {
  const { env, observed } = await agent(t, "asks");
  const { json } = await connect(t, env);
  const { digest } = await json("ticket", { ticket: "EX-1" });
  await json("start", { ticket: "EX-1", digest, workType: "research" });
  assert.deepEqual(
    (await observed()).writes.map(({ operationName, expectedRevision, payload }) => ({
      operationName,
      expectedRevision,
      payload,
    })),
    [{ operationName: "SubmitIntake", expectedRevision: digest, payload: { ticketRef: "EX-1", workType: "research" } }],
  );
});
