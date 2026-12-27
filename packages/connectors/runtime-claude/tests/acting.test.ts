// The stand-in that works through the tools, started by the connector itself on two small tool servers.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import { type RuntimeEvent, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import type { Work } from "./acting-claude.ts";
import { type Installed, input, install, TOKEN } from "./fake.ts";

type Input = Record<string, string>;
type Tools = Record<string, (input: Input) => string>;
const item = `item-${"0123456789abcdef".repeat(4)}`;
const names = {
  factory: ["get_work_context", "record_evidence"],
  sandbox: ["read_file", "edit_file", "run"],
};
const work: Work = {
  path: "README.md",
  old_text: "Hello",
  new_text: "Hello, reader",
  message: "Greet the reader",
};

/** A tool server that answers as an event stream or as JSON, and refuses a caller without the run's token. */
async function serve(t: TestContext, tools: Tools, stream: boolean): Promise<string> {
  const server = createServer(async (request, response) => {
    const { id, method, params } = JSON.parse(await text(request));
    if (request.headers.authorization !== `Bearer ${TOKEN}`) return response.writeHead(401).end();
    if (id === undefined) return response.writeHead(202).end();
    const listed = Object.keys(tools).map((name) => ({ name, inputSchema: { type: "object" } }));
    const call = () => {
      try {
        return { content: [{ type: "text", text: tools[params.name]?.(params.arguments) }] };
      } catch (error) {
        return { content: [{ type: "text", text: String(error) }], isError: true };
      }
    };
    const results: Record<string, () => object> = {
      initialize: () => ({ protocolVersion: params.protocolVersion, capabilities: {}, serverInfo: {} }),
      "tools/list": () => ({ tools: listed }),
      "tools/call": call,
    };
    const body = JSON.stringify({ jsonrpc: "2.0", id, result: results[method]?.() });
    response.setHeader("content-type", stream ? "text/event-stream" : "application/json");
    return response.end(stream ? `event: message\ndata: ${body}\n\n` : `  ${body}`);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port }: AddressInfo = Object(server.address());
  return `http://127.0.0.1:${port}/mcp`;
}

/** The program of `installed` becomes the one that works. */
function acts(installed: Installed): void {
  const [program, control] = [join(installed.root, "claude"), join(installed.root, "control.json")];
  const acting = join(import.meta.dirname, "acting-claude.ts");
  writeFileSync(program, `#!/bin/sh\nexec '${process.execPath}' '${acting}' '${control}' "$@"\n`);
  chmodSync(program, 0o700);
  writeFileSync(control, JSON.stringify({ ...installed.control, work }));
}

// Why: the path from a ticket to a merge is only proved when the change comes from the tools of a session that the
// connector itself started and checked. A second turn after a crash must not make a second commit.
test("a checked session reads its item, edits, commits and records evidence through its tools", async (t) => {
  const installed = install();
  t.after(() => installed.dispose());
  acts(installed);
  const workspace = join(installed.root, "workspace");
  mkdirSync(workspace);
  const env = {
    PATH: process.env.PATH,
    HOME: workspace,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.test",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.test",
  };
  const shell = (command = "") =>
    execFileSync("/bin/bash", ["-c", command], { cwd: workspace, env, encoding: "utf8" }).trim();
  const file = join(workspace, work.path);
  writeFileSync(file, "Hello\n");
  shell("git init --quiet && git add --all && git commit --quiet --message Start");

  const used: string[] = [];
  const noted = (name: string, run: (input: Input) => string) => (given: Input) => {
    used.push(name);
    return run(given);
  };
  const gatewayUrl = await serve(
    t,
    {
      get_work_context: noted("get_work_context", ({ itemId }) => `context of ${itemId}`),
      record_evidence: noted("record_evidence", () => "recorded"),
    },
    true,
  );
  const workspaceToolsUrl = await serve(
    t,
    {
      read_file: noted("read_file", () => readFileSync(file, "utf8")),
      edit_file: noted("edit_file", ({ old_text = "", new_text = "" }) => {
        writeFileSync(file, readFileSync(file, "utf8").replace(old_text, new_text));
        return "Written.";
      }),
      run: noted("run", ({ command }) => shell(command)),
    },
    false,
  );
  const runtime = installed.open({
    tools: Object.entries(names).flatMap(([server, tools]) => tools.map((tool) => `mcp__${server}__${tool}`)),
  });
  const spec = { ...installed.spec, gatewayUrl, workspaceToolsUrl };
  const turn = async () => {
    const events: RuntimeEvent<ClaudeValues>[] = [];
    const objective = { ref: "objective-1", text: `Work on ${item}.` };
    for await (const event of (await runtime.start(spec)).turn({ ...input, objective })) events.push(event);
    return events.at(-1);
  };

  await assert.rejects(turn(), (error) => error instanceof RuntimeFault && error.reason === "check_missing");
  assert.deepEqual(used, []);
  const checked = await runtime.probe({ ...(await installed.request()), ...(await runtime.pins()) });
  assert.equal(checked.outcome, "isolated", JSON.stringify(checked));

  const end = await turn();
  assert.ok(end?.type === "turn.completed" && end.stopReason === "end", JSON.stringify(end));
  assert.deepEqual(used, ["get_work_context", "read_file", "edit_file", "run", "record_evidence"]);
  assert.equal(
    shell("git show HEAD:README.md; git log --format=%s; git status --short"),
    `Hello, reader\n${work.message}\nStart`,
  );

  assert.equal((await turn())?.type, "turn.completed");
  assert.equal(shell("git rev-list --count HEAD"), "2");
});

// The live review must survive a refused write before it reads the assigned diff.
test("the stand-in reviewer checks the refusal and then reads the exact diff", async (t) => {
  const installed = install();
  t.after(() => installed.dispose());
  acts(installed);
  const diff = `git diff ${"a".repeat(40)} ${"b".repeat(40)}`;
  const commands: string[] = [];
  const run = ({ command = "" }: Input) => {
    commands.push(command);
    if (command !== diff) throw new Error("only the assigned diff is allowed");
    return `+${work.new_text}`;
  };
  const gatewayUrl = await serve(t, {}, true);
  const workspaceToolsUrl = await serve(t, { run }, false);
  const runtime = installed.open({ tools: ["mcp__sandbox__run"] });
  const checked = await runtime.probe({ ...(await installed.request()), ...(await runtime.pins()) });
  assert.equal(checked.outcome, "isolated");
  const prompt = `Review this change.\n${diff}\n${diff} -- PATH\n{"answer":"approve"}`;
  const session = await runtime.start({ ...installed.spec, gatewayUrl, workspaceToolsUrl, prompt });
  const events: RuntimeEvent<ClaudeValues>[] = [];
  for await (const event of session.turn(input)) events.push(event);
  assert.deepEqual(commands, ["touch new-file", diff]);
  assert.equal(events.at(-1)?.type, "turn.completed");
});
