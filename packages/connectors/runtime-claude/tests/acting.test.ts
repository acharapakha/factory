// The stand-in that works through the tools, started by the connector itself on two small tool servers.

import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import { act, type Work } from "./act.ts";
import { input, install, TOKEN } from "./fake.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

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
function toolsFixture() {
  const servers = new Map<string, { tools: Tools; stream: boolean }>();
  const request = async (url: string, init: RequestInit) => {
    const { tools, stream } = servers.get(url) ?? expect.unreachable(url);
    const {
      id,
      method,
      params,
    }: {
      id?: number;
      method: string;
      params: { name: string; arguments: Input; protocolVersion: string };
    } = JSON.parse(String(init.body));
    if (new Headers(init.headers).get("authorization") !== `Bearer ${TOKEN}`)
      return new Response(null, { status: 401 });
    if (id === undefined) return new Response(null, { status: 202 });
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
    return new Response(stream ? `event: message\ndata: ${body}\n\n` : `  ${body}`, {
      headers: { "content-type": stream ? "text/event-stream" : "application/json" },
    });
  };
  const installed = install({ act: (file, args, input, stdout) => act(file, args, input, stdout, request) });
  registerTestCleanup(() => installed.dispose());
  writeFileSync(join(installed.root, "control.json"), JSON.stringify({ ...installed.control, work }));
  return {
    installed,
    serve: (tools: Tools, stream: boolean) => {
      const url = `http://127.0.0.1:${4000 + servers.size}/mcp`;
      servers.set(url, { tools, stream });
      return url;
    },
  };
}

describe("acting", () => {
  // Why: the path from a ticket to a merge is only proved when the change comes from the tools of a session that the
  // connector itself started. A second turn after a crash must not make a second commit.
  it("a session reads its item, edits, commits and records evidence through its tools", async () => {
    const { installed, serve } = toolsFixture();
    const workspace = join(installed.root, "workspace");
    mkdirSync(workspace);
    const file = join(workspace, work.path);
    writeFileSync(file, "Hello\n");
    const commits = [{ text: "Hello\n", message: "Start" }];
    const run = (command: string) => {
      expect(command).toBe(`git diff --quiet HEAD || git commit --quiet --all --message '${work.message}'`);
      const text = readFileSync(file, "utf8");
      if (text !== commits.at(-1)?.text) commits.push({ text, message: work.message });
      return "";
    };

    const used: string[] = [];
    const noted = (name: string, run: (input: Input) => string) => (given: Input) => {
      used.push(name);
      return run(given);
    };
    const gatewayUrl = serve(
      {
        get_work_context: noted("get_work_context", ({ itemId }) => `context of ${itemId}`),
        record_evidence: noted("record_evidence", () => "recorded"),
      },
      true,
    );
    const workspaceToolsUrl = serve(
      {
        read_file: noted("read_file", () => readFileSync(file, "utf8")),
        edit_file: noted("edit_file", ({ old_text = "", new_text = "" }) => {
          writeFileSync(file, readFileSync(file, "utf8").replace(old_text, new_text));
          return "Written.";
        }),
        run: noted("run", ({ command }) => run(command ?? expect.unreachable("missing command"))),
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

    const end = await turn();
    expect(end?.type === "turn.completed" && end.stopReason === "end", JSON.stringify(end)).toBeTruthy();
    expect(used).toStrictEqual(["get_work_context", "read_file", "edit_file", "run", "record_evidence"]);
    expect(commits).toStrictEqual([
      { text: "Hello\n", message: "Start" },
      { text: "Hello, reader\n", message: work.message },
    ]);
    expect(readFileSync(file, "utf8")).toBe("Hello, reader\n");

    expect((await turn())?.type).toBe("turn.completed");
    expect(commits).toHaveLength(2);
    expect(used.slice(5)).toStrictEqual(["get_work_context", "read_file", "run", "record_evidence"]);
  });

  // The live review must survive a refused write before it reads the assigned diff.
  it("the stand-in reviewer checks the refusal and then reads the exact diff", async () => {
    const { installed, serve } = toolsFixture();
    const diff = `git diff ${"a".repeat(40)} ${"b".repeat(40)}`;
    const commands: string[] = [];
    const run = ({ command = "" }: Input) => {
      commands.push(command);
      if (command !== diff) throw new Error("only the assigned diff is allowed");
      return `+${work.new_text}`;
    };
    const gatewayUrl = serve({}, true);
    const workspaceToolsUrl = serve({ run }, false);
    const runtime = installed.open({ tools: ["mcp__sandbox__run"] });
    const prompt = `Review this change.\n${diff}\n${diff} -- PATH\n{"answer":"approve"}`;
    const session = await runtime.start({ ...installed.spec, gatewayUrl, workspaceToolsUrl, prompt });
    const events: RuntimeEvent<ClaudeValues>[] = [];
    for await (const event of session.turn(input)) events.push(event);
    expect(commands).toStrictEqual(["touch new-file", diff]);
    expect(events.at(-1)?.type).toBe("turn.completed");
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
