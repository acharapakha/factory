import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

const source = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const OWNERS = "owner-login-canary";

/** An agent started from the owner's terminal: the owner's login is in its environment, its own is in a file. */
async function agent(t: TestContext, scenario: string) {
  const server = await terminalServer(t, scenario);
  const { FACTORY_TOKEN: own, ...rest } = await factoryEnvironment(t, server.baseUrl);
  const file = join(rest.FACTORY_STATE_DIR, "login");
  await writeFile(file, `${own}\n`, { mode: 0o600 });
  const env = { ...rest, FACTORY_TOKEN: OWNERS, FACTORY_TOKEN_FILE: file };
  const run = (...args: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, [source("main.ts"), ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
        resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
    });
  return { ...server, own, file, env, run };
}

async function connect(t: TestContext, env: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [source("mcp.ts")], env }));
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
  assert.match(client.getInstructions() ?? "", /can't start a ticket yet/);
  assert.match(tools.find(({ name }) => name === "factory_start")?.description ?? "", /can't do this yet/);

  assert.deepEqual((await json("projects")).projects, [{ projectId: "proj-1", name: "one" }]);
  const { ready, waiting } = await json("queue");
  assert.deepEqual([ready.length, ready[0].key, waiting[0].waitsFor.length], [1, "EX-1", 3]);
  const digest = (await call("ticket", { ticket: "EX-1" })).text.match(/^Digest: (\S+)$/m)?.[1];
  assert.equal((await call("start", { ticket: "EX-1" })).isError, true, "a start needs the digest of what was read");
  assert.equal((await json("start", { ticket: "EX-1", digest })).result.id, "item-1");
  const status = await json("status", { item: "item-1" });
  assert.match(status.next, /approved or rejected/);
  assert.equal((await json("status")).items[1].itemId, "item-2");

  // The question holds a sign that turns text around.
  assert.doesNotMatch((await call("waiting")).text, /\p{Cf}/u);
  const { approvals, questions, unknown } = await json("waiting");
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
  const { call } = await connect(t, env);
  const first = (await call("change", { approval: "appr-1" })).text;
  const [, next, length] = first.match(/\[Not the end: (\d+) of (\d+) characters\. Go on with from: \1\]$/) ?? [];
  assert.equal(next, "16000");
  const last = (await call("change", { approval: "appr-1", from: Number(length) - 500 })).text;
  assert.match(last, /End of the change: \d+ bytes/);
  assert.doesNotMatch(last, /Not the end/);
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
  assert.match((await run("guide")).stdout, /can't start a ticket yet/);
});
