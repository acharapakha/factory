// Turns on a stand-in for the program. The files in `recordings` are what version 1.6.1 printed, with other IDs and
// paths: its model was a local stand-in, and nothing was sent to a provider. Lines written here say where they are from.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { openSession, type SessionPlan } from "@acharapakha/factory-connectors/runtime-agy";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import type { RuntimeEvent, RuntimeValues, TurnInput } from "@acharapakha/factory-ports/worker-runtime";
import { type Control, type Installed, install, PROFILE, TOKEN, TOOLS } from "./fake.ts";

const input: TurnInput<RuntimeValues> = {
  sequence: 1,
  batch: "batch-1",
  objective: { ref: "objective-1", text: "Do the work." },
  messages: [],
  possiblySeen: false,
};
const ID = "5f1c0000-0000-4000-8000-00000000000a";
const FACTORY = "mcp__factory__record_evidence";
const SANDBOX = "mcp__sandbox__read_file";

let fake: Installed;
let withdrawn = 0;
/** Both tool servers. The stand-in for the program never calls them; the connector asks them before it starts it. */
let urls: SessionPlan["urls"];
const servers = createServer((request, response) => {
  const known = request.headers.authorization === `Bearer ${TOKEN}`;
  response.writeHead(request.url === "/moved" ? 307 : known ? 200 : 401, { location: "/sandbox" }).end();
});
before(async () => {
  fake = install();
  await new Promise<void>((done) => servers.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(servers.address() as AddressInfo).port}`;
  urls = { factory: `${base}/factory`, sandbox: `${base}/sandbox` };
});
after(() => {
  servers.close();
  fake.dispose();
});
beforeEach(() => {
  withdrawn = 0;
});

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
afterEach(() => {
  // Why: nothing of a run may stay behind, however it ended. The token is in its folder.
  assert.equal(existsSync(fake.plan().runDir), false);
  assert.deepEqual(
    fake.launches().filter(({ pid }) => alive(pid)),
    [],
  );
});

type Events = RuntimeEvent<RuntimeValues>[];
async function play(control: Partial<Control>, change: Partial<SessionPlan> = {}): Promise<Events> {
  fake.set({ lines: undefined, ...control });
  const events: Events = [];
  const plan = fake.plan({ urls, onHostTool: () => (withdrawn += 1), ...change });
  for await (const event of openSession(plan).turn(input)) events.push(event);
  return events;
}

const usage = (times: number) => ({
  type: "usage",
  inputTokens: 100 * times,
  outputTokens: 15 * times,
  cachedTokens: 60 * times,
  quality: "exact",
});
const completed = { type: "turn.completed", stopReason: "end" };
const error = (errorClass: string, detail: string) => ({ type: "error", errorClass, detail });

const line = (event: string, value: object) =>
  JSON.stringify({ event, conversation_id: ID, [event]: { conversation_id: ID, ...value } });
const init = line("init", {});
const step = (step_index: number, step_type: string, state: string, more: object = {}) =>
  line("step_update", { step_index, step_type, state, ...more });
const tool = (at: number, name: string, state: string, more: object = {}) =>
  step(at, "tool", state, { tool_name: name, tool_info: { name, parameters: {}, ...more } });
const end = (more: object = {}) =>
  line("result", { status: "SUCCESS", response: "Done.\n", usage: { input_tokens: 0, output_tokens: 0 }, ...more });

describe("recordings of the real program", () => {
  // Why: the pieces of one answer are one text, and the model's input is the cached and the other part together.
  test("a turn calls a tool of each server and completes", async () => {
    assert.deepEqual(await play({ scenario: "called" }), [
      { type: "session.started", nativeSessionId: ID, cliVersion: "1.6.1" },
      { type: "assistant.text", text: "I look first." },
      { type: "tool.requested", tool: SANDBOX, callId: `${ID}/2` },
      { type: "tool.completed", tool: SANDBOX, callId: `${ID}/2`, status: "ok" },
      { type: "tool.requested", tool: FACTORY, callId: `${ID}/3` },
      { type: "tool.completed", tool: FACTORY, callId: `${ID}/3`, status: "ok" },
      { type: "assistant.text", text: "The word is heron." },
      usage(2),
      completed,
    ]);
  });

  // Why: models make up names. The program says that it has no such tool, so nothing ran and the turn may go on.
  for (const [scenario, name, status] of [
    ["tool-error", SANDBOX, "error"],
    ["host-tool-refused", "read_file", "denied"],
  ] as const)
    test(`${scenario} is recorded as ${status}`, async () => {
      const events = await play({ scenario });
      assert.deepEqual(events[2], { type: "tool.completed", tool: name, callId: `${ID}/2`, status });
      assert.deepEqual(events.at(-1), completed);
      assert.equal(withdrawn, 0);
    });

  test("the program's own readers are no tool calls", async () => {
    const events = await play({ scenario: "readers" });
    assert.deepEqual(events.slice(1), [{ type: "assistant.text", text: "Nothing." }, usage(2), completed]);
  });

  // Why: the host waits, asks for a login or starts again by these. One taken for another wastes a run or a day.
  for (const [scenario, last] of [
    ["rate-limit", { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" }],
    ["login-refused", error("auth", "login_refused")],
    ["no-login", error("auth", "login_refused")],
    ["wrong-model", error("adapter_incompatible", "start_settings_refused")],
    // The program would let the model go on without its tools and call that a success.
    ["no-server", error("transient", "tool_server_unavailable")],
    // The program would ask again without end.
    ["empty-answers", error("transient", "empty_answers")],
  ] as const)
    test(`${scenario} ends with its own cause`, async () => {
      assert.deepEqual((await play({ scenario })).at(-1), last);
    });
});

// Why: a used-up allowance comes back at a time that the program tells only as a duration.
test("a used-up plan says when it resets", async () => {
  // The words were seen with a real account, for the group of the other models.
  const said =
    "Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 48h31m21s.";
  const from = Date.now();
  const last = (await play({ lines: [init, end({ status: "ERROR", error: said, finished_reason: "error" })] })).at(-1);
  assert.ok(last?.type === "turn.limit" && last.resetsAt !== null);
  assert.equal(last.kind, "quota");
  const wait = Date.parse(last.resetsAt) - from - ((48 * 60 + 31) * 60 + 21) * 1000;
  assert.ok(wait >= 0 && wait < 30_000, String(wait));
});

// Why: the program calls all of these a success and exits with 0. The work isn't done.
describe("a success that is none", () => {
  for (const [name, more] of [
    ["out of time", { finished_reason: "print_timeout" }],
    ["a denied tool", { response: "Partly.\n", denied_actions: [{ action: "command" }] }],
    ["no answer", { response: "\n" }],
  ] as const)
    test(name, async () => {
      assert.deepEqual((await play({ lines: [init, end(more)] })).at(-1), error("transient", "turn_failed"));
    });

  test("a call without an answer", async () => {
    const lines = [init, tool(1, "mcp_factory_record_evidence", "ACTIVE"), end()];
    assert.deepEqual((await play({ lines })).at(-1), error("transient", "call_left_open"));
  });
});

// Why: a tool of the host may have run, so neither this turn nor the check can be trusted any more.
describe("the program did something it must not", () => {
  const failed = { error: { type: "TOOL_ERROR", message: "file does not exist" } };
  for (const [name, lines] of [
    ["a host tool ran", [tool(1, "read_file", "ACTIVE"), tool(1, "read_file", "DONE")]],
    ["a host tool ran and failed", [tool(1, "read_file", "ACTIVE"), tool(1, "read_file", "ERROR", failed)]],
    ["a host tool never answered", [tool(1, "run_command", "ACTIVE"), end()]],
    [
      "a tool of ours that this session doesn't have",
      [tool(1, "mcp_factory_other", "ACTIVE"), tool(1, "mcp_factory_other", "DONE")],
    ],
    // Only documented: it could not be made to appear in a closed start.
    ["another agent", [step(1, "agent_response", "DONE", { subagent_info: { name: "x" } })]],
  ] as const)
    test(`${name}: the turn fails and the pass is gone`, async () => {
      const last = (await play({ lines: [init, ...lines] })).at(-1);
      assert.deepEqual(last, error("adapter_incompatible", "host_tool_answered"));
      assert.equal(withdrawn, 1);
    });

  // Why: the name shows which line ended the ticket. It is stored, so nothing else of the line may be in it.
  for (const [given, detail] of [
    [step(1, "new_thing", "DONE", { text: "secret" }), "unknown_frame_step_update_new_thing"],
    [line("a secret/../path", {}), "unknown_frame"],
    [tool(1, "mcp_factory_record_evidence", "DONE"), "answer_without_call"],
    [init, "second_start"],
  ] as const)
    test(`a line that doesn't fit ends the turn: ${detail}`, async () => {
      assert.deepEqual((await play({ lines: [init, given] })).at(-1), error("adapter_incompatible", detail));
    });
});

// Why: a long conversation is shortened and a long call may be reported again. Both are normal. Only documented.
test("a shortened conversation and a repeated report change nothing", async () => {
  const name = "mcp_factory_record_evidence";
  const lines = [
    init,
    step(1, "checkpoint", "DONE"),
    tool(2, name, "ACTIVE"),
    tool(2, name, "ACTIVE"),
    tool(2, name, "DONE"),
    end(),
  ];
  const types = (await play({ lines })).map(({ type }) => type);
  assert.deepEqual(types, ["session.started", "tool.requested", "tool.completed", "usage", "turn.completed"]);
});

test("a stop ends the program and is told as a stop", async () => {
  fake.set({ lines: undefined, scenario: "hold" });
  const handle = openSession(fake.plan({ urls }));
  const events: Events = [];
  for await (const event of handle.turn(input)) {
    events.push(event);
    if (event.type === "session.started") void handle.interrupt("stop");
  }
  assert.deepEqual(events.slice(1), [error("transient", "interrupted_stop")]);
});

describe("the start", () => {
  // Why: this is the whole list. An argument or a variable more could open a route that no check has seen.
  test("has exactly the closed arguments, and the token in one private file", async () => {
    let agent = "";
    let servers = "";
    await play(
      { scenario: "called" },
      {
        prepare: async ({ cwd }) => {
          const file = join(cwd, ".agents", "mcp_config.json");
          assert.equal(statSync(file).mode & 0o777, 0o600);
          assert.equal(statSync(join(cwd, "..")).mode & 0o777, 0o700);
          servers = readFileSync(file, "utf8");
          agent = readFileSync(join(cwd, ".agents", "agents", "factory-run.md"), "utf8");
        },
      },
    );
    const { args, env } = fake.launches().at(-1) ?? assert.fail("nothing was launched");
    const closed = {
      agentMode: "",
      toolPermission: "request-review",
      permissions: {
        allow: ["mcp(factory/record_evidence)", "mcp(sandbox/read_file)"],
        deny: [
          "command(*)",
          "unsandboxed(*)",
          "read_file(*)",
          "write_file(*)",
          "read_url(*)",
          "execute_url(*)",
          "download_url(*)",
        ],
      },
      allowNonWorkspaceAccess: false,
      enableTerminalSandbox: true,
      sharedServer: "off",
      disableSlashCommands: true,
      useG1Credits: false,
      modelProvider: "",
    };
    assert.deepEqual(args, [
      ...["--agent", "factory-run", "--model", PROFILE.model, "--effort", PROFILE.effort],
      ...["--no-server", "--sandbox", "--disable-slash-commands", "--settings", JSON.stringify(closed)],
      ...["--input-format", "stream-json", "--output-format", "stream-json"],
    ]);
    const server = (name: "factory" | "sandbox", own: string) => ({
      serverUrl: urls[name],
      headers: { Authorization: `Bearer ${TOKEN}` },
      enabledTools: [own],
      tools: { [own]: { eager: true, background: "off" } },
      timeoutSeconds: 7260,
    });
    assert.deepEqual(JSON.parse(servers), {
      mcpServers: { factory: server("factory", "record_evidence"), sandbox: server("sandbox", "read_file") },
    });
    assert.match(agent, /\ntools: \[\]\nexcludeDefaultComponents: true\n/);
    assert.ok(agent.endsWith("Keep to the rules.\n"));
    assert.equal(JSON.stringify([args, env, agent]).includes(TOKEN), false);
    const allowed = ["HOME", "USER", "LOGNAME", "PATH", "LANG", "TMPDIR", "AGY_CLI_DISABLE_AUTO_UPDATE"];
    // The shell that starts the stand-in adds the last ones itself.
    const added = ["PWD", "SHLVL", "_", "OLDPWD", "__CF_USER_TEXT_ENCODING"];
    assert.deepEqual(
      Object.keys(env).filter((name) => ![...allowed, ...added].includes(name)),
      [],
    );
  });

  // Why: these run on the host in every session. One added after the check, or during the wait for the token, counts too.
  test("is refused when the user got a hook while the token was waited for", async () => {
    const config = join(fake.home, ".gemini", "config");
    const starts = () => fake.launches().filter(({ args }) => args.includes("--settings")).length;
    const before = starts();
    const token = async () => {
      mkdirSync(config, { recursive: true });
      writeFileSync(join(config, "hooks.json"), "{}");
      return TOKEN;
    };
    const events = await play({ scenario: "called" }, { token });
    rmSync(config, { recursive: true });
    assert.deepEqual(events, [error("fatal", "user_hooks_present")]);
    assert.equal(starts(), before);
  });

  // Why: the program starts all the same. A real model then said that it has no tools, and the turn was a success.
  test("is refused when a tool server refuses the token or isn't there", async () => {
    const starts = () => fake.launches().filter(({ args }) => args.includes("--settings")).length;
    const before = starts();
    for (const change of [
      { token: async () => TOKEN.replace("run", "old") },
      { urls: { ...urls, sandbox: "http://127.0.0.1:1/sandbox" } },
      { urls: { ...urls, factory: urls.factory.replace("factory", "moved") } },
    ])
      assert.deepEqual(await play({ scenario: "called" }, change), [error("transient", "tool_server_unavailable")]);
    assert.equal(starts(), before);
  });

  test("is refused when the pass was taken back", async () => {
    const stillChecked = () => {
      throw new HostProblem("fatal", "check_missing");
    };
    assert.deepEqual(await play({ scenario: "called" }, { stillChecked }), [error("fatal", "check_missing")]);
  });

  test("offers fewer tools when the session names fewer", async () => {
    const events = await play({ scenario: "called" }, { tools: TOOLS.slice(0, 1) });
    // The recording calls the other one, which this session doesn't have.
    assert.deepEqual(events.at(-1), error("adapter_incompatible", "host_tool_answered"));
    const { args } = fake.launches().at(-1) ?? assert.fail("nothing was launched");
    assert.equal(args.join(" ").includes("sandbox/"), false);
  });
});
