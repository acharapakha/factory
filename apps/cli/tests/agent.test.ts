import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { chmod, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

const source = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const OWNERS = "owner-login-canary";

/** An agent started from the owner's terminal: the owner's login is in its environment, its own is in a file. */
async function agentEnvironment(t: TestContext, baseUrl: string) {
  const { FACTORY_TOKEN: own, ...rest } = await factoryEnvironment(t, baseUrl);
  const file = join(rest.FACTORY_STATE_DIR, "login");
  await writeFile(file, `${own}\n`, { mode: 0o600 });
  return { ...rest, FACTORY_TOKEN: OWNERS, FACTORY_TOKEN_FILE: file };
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
  const { env, observed } = await agent(t, "asks");
  const { client, call, json } = await connect(t, env);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map(({ name }) => name.replace("factory_", "")),
    ["projects", "queue", "ticket", "start", "status", "waiting", "change", "remark"],
  );
  assert.match(client.getInstructions() ?? "", /requires a separate chat login/i);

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
  // Words that look like an option stay words.
  assert.equal((await json("remark", { item: "item-2", text: "--command-id=x" })).status, "applied");
  assert.deepEqual(
    (await observed()).writes.map(({ operationName, payload, expectedRevision }) => [
      operationName,
      "text" in (payload as object) ? (payload as { text: string }).text : expectedRevision,
    ]),
    [
      ["SubmitIntake", digest],
      ["SubmitSteer", "--command-id=x"],
    ],
  );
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

// Why: discovery can still dispatch a start after its caller gives up.
test("cancelling a start closes its outstanding discovery request", { timeout: 10000 }, async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const env = await agentEnvironment(t, `http://127.0.0.1:${address.port}`);
  const { client } = await connect(t, env);
  const controller = new AbortController();
  const request = once(server, "request");
  const args = { ticket: "EX-1", digest: `sha256:${"b".repeat(64)}` };
  const failed = assert.rejects(
    client.callTool({ name: "factory_start", arguments: args }, { signal: controller.signal }),
  );
  const [, response] = await request;
  const closed = once(response, "close", { signal: AbortSignal.timeout(3000) });
  controller.abort();
  await failed;
  await closed;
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
  assert.doesNotMatch(missing.text + open.text, /synthetic-alice|owner-login-canary|login create/);
});

// Why: an agent in the owner's terminal must act under its own name, and silence must never look like "nothing waits".
test("the command uses the login file first and says what it can't read", async (t) => {
  const { run } = await agent(t, "pending");
  const { status, stdout, stderr } = await run("waiting");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Approval appr-1 of item-1: .* Critical: unknown$/m);
  assert.match(stdout, /^Unknown, because it can't be read: questions, steps\.$/m);
  for (const { now, next } of JSON.parse((await run("list", "--json")).stdout).items) assert.ok(now && next);
  const guide = (await run("guide")).stdout;
  assert.ok(!guide.includes(source("../../../")));
  assert.match(guide, /requires a separate chat login/i);
  assert.equal(JSON.parse((await run("guide", "--json")).stdout).guide, guide.trimEnd());
});
