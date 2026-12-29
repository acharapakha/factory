// Turns on a stand-in for the program. The files in `recordings` are what version 1.6.1 printed, with other IDs and
// paths: its model was a local stand-in, and nothing was sent to a provider. Lines written here say where they are from.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { openSession, type SessionPlan } from "@acharapakha/factory-connectors/runtime-agy";
import type { RuntimeEvent, RuntimeValues, TurnInput } from "@acharapakha/factory-ports/worker-runtime";
import { orderProblem } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { alive, type Control, type Installed, install, PROFILE, TOKEN, TOOLS } from "./fake.ts";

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
/** Both tool servers. The stand-in for the program never calls them; the connector asks them before it starts it. */
let urls: SessionPlan["urls"];
const OPENED = { jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } };
const ANSWERS: Readonly<Record<string, string>> = {
  "/empty": "",
  "/refused": JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "no" } }),
  "/other": JSON.stringify({ ...OPENED, id: 2 }),
  "/toolless": JSON.stringify({ ...OPENED, result: { capabilities: {} } }),
};
const servers = createServer(({ url = "", headers }, response) => {
  const known = headers.authorization === `Bearer ${TOKEN}`;
  // One of the two answers as a stream. The protocol allows both.
  const type = url === "/factory" ? "text/event-stream" : "application/json";
  const opened = JSON.stringify(OPENED);
  response.writeHead(url === "/moved" ? 307 : known ? 200 : 401, { location: "/sandbox", "content-type": type });
  response.end(ANSWERS[url] ?? (url === "/factory" ? `event: message\ndata: ${opened}\n\n` : opened));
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
  fake.set({ lines: undefined, complaint: undefined, exit: undefined, ...control });
  const events: Events = [];
  const plan = fake.plan({ urls, ...change });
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
const working = { type: "working" };
const completed = { type: "turn.completed", stopReason: "end" };
const error = (errorClass: string, detail: string) => ({ type: "error", errorClass, detail });

const line = (event: string, value: object) =>
  JSON.stringify({ event, conversation_id: ID, [event]: { conversation_id: ID, ...value } });
const init = line("init", {});
const step = (step_index: number, step_type: string, state: string, more: object = {}) =>
  line("step_update", { step_index, step_type, state, ...more });
const tool = (at: number, name: string, state: string, more: object = {}) =>
  step(at, "tool", state, { tool_name: name, tool_info: { name, parameters: {}, ...more } });
const answer = step(9, "agent_response", "DONE", { text_delta: "Done.\n" });
const NOTHING = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0 };
const end = (more: object = {}) => line("result", { status: "SUCCESS", response: "Done.\n", usage: NOTHING, ...more });

describe("recordings of the real program", () => {
  // Why: the pieces of one answer are one text, and the model's input is the cached and the other part together.
  test("a turn calls a tool of each server and completes", async (t) => {
    t.mock.method(performance, "now", () => 1);
    assert.deepEqual(await play({ scenario: "called" }), [
      { type: "session.started", nativeSessionId: ID, cliVersion: "1.6.1" },
      working,
      working,
      { type: "assistant.text", text: "I look first." },
      { type: "tool.requested", tool: SANDBOX, callId: `${ID}/2` },
      { type: "tool.completed", tool: SANDBOX, callId: `${ID}/2`, status: "ok" },
      { type: "tool.requested", tool: FACTORY, callId: `${ID}/3` },
      { type: "tool.completed", tool: FACTORY, callId: `${ID}/3`, status: "ok" },
      working,
      working,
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
    });

  test("the program's own readers are no tool calls", async () => {
    const events = await play({ scenario: "readers" });
    assert.deepEqual(events.slice(1), [
      working,
      working,
      { type: "assistant.text", text: "Nothing." },
      usage(2),
      completed,
    ]);
  });

  // Why: the host waits, asks for a login or starts again by these. One taken for another wastes a run or a day.
  for (const [scenario, last, used] of [
    ["rate-limit", { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" }],
    ["login-refused", error("auth", "login_refused"), usage(0)],
    // These two end before a session. The host takes such a refusal only when it is the whole turn.
    ["no-login", error("auth", "login_refused")],
    ["wrong-model", error("adapter_incompatible", "start_settings_refused")],
    // The program would let the model go on without its tools and call that a success.
    ["no-server", error("transient", "tool_server_unavailable"), usage(2)],
    // The program would ask again without end. This recording stops before its sum, so what it used is unknown.
    ["empty-answers", error("transient", "empty_answers")],
  ] as const)
    test(`${scenario} ends with its own cause`, async () => {
      const events = await play({ scenario });
      assert.equal(orderProblem(events), undefined);
      if (scenario === "rate-limit") assert.ok(!events.some(({ type }) => type === "working"));
      assert.deepEqual(events.at(-1), last);
      assert.deepEqual(
        events.filter(({ type }) => type === "usage"),
        used === undefined ? [] : [used],
      );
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

// Why: the host can wait for the reset instead of losing the turn. The words are from a real account, in text mode and
// after a part of the answer. That such lines come on standard error was observed with a stand-in model.
describe("a complaint about a used-up plan", () => {
  const short_error =
    "RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2m20s.";
  const said = { short_error, status: "RESOURCE_EXHAUSTED", error_code: 429, code_kind: "http", retryable: true };
  const structured = `AGY_ERROR: ${JSON.stringify(said)}\n`;
  const complaint = `error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2m20s. (response may be truncated)\n${structured}`;
  const unknown = end({ status: "ERROR", error: "something else", finished_reason: "error" });
  const words = step(1, "agent_response", "DONE", { text_delta: complaint });

  for (const [name, lines] of [
    ["without a result", [init, step(1, "agent_response", "ACTIVE", { text_delta: "Partly" })]],
    ["after a result that doesn't say it", [init, unknown]],
  ] as const)
    test(`is a limit with its reset, ${name}`, async () => {
      const from = Date.now();
      const last = (await play({ lines, complaint })).at(-1);
      assert.ok(last?.type === "turn.limit" && last.resetsAt !== null, JSON.stringify(last));
      assert.equal(last.kind, "quota");
      const wait = Date.parse(last.resetsAt) - from - 140_000;
      assert.ok(wait >= 0 && wait < 30_000, String(wait));
    });

  test("counts only on the program's own channel and in its structured form", async () => {
    for (const given of ["", complaint.replace(structured, ""), structured.replace(":429", ":418")])
      assert.deepEqual(
        (await play({ lines: [init, words, unknown], complaint: given })).at(-1),
        error("transient", "turn_failed"),
        given,
      );
  });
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

  // Why: the program's summary of the turn also holds what was said before the last call.
  const name = "mcp_factory_record_evidence";
  for (const [what, lines] of [
    ["words before a call and none after it", [answer, tool(10, name, "ACTIVE"), tool(10, name, "DONE")]],
    ["words before a call without a name", [answer, step(10, "unknown", "DONE")]],
    ["words before the model had to be asked again", [answer, step(10, "error_message", "DONE")]],
    // The words before the call would else be told as the answer.
    ["an answer that isn't finished", [answer, step(10, "agent_response", "ACTIVE", { text_delta: "And" })]],
  ] as const)
    test(what, async () => {
      assert.deepEqual((await play({ lines: [init, ...lines, end()] })).at(-1), error("transient", "answer_missing"));
    });

  // Why: the host takes the last words for the result of the ticket.
  for (const [what, between] of [
    ["a call", [tool(10, name, "ACTIVE"), tool(10, name, "DONE")]],
    ["a call without a name", [step(10, "unknown", "DONE")]],
    ["another answer", [step(10, "agent_response", "DONE")]],
  ] as const)
    test(`an answer that ${what} interrupts is none`, async () => {
      const begun = step(9, "agent_response", "ACTIVE", { text_delta: "I will look." });
      const events = await play({ lines: [init, begun, ...between, step(9, "agent_response", "DONE"), end()] });
      assert.deepEqual(events.at(-1), error("transient", "answer_unfinished"));
    });

  test("an answer that broke off is asked for again", async () => {
    const begun = step(1, "agent_response", "ACTIVE", { text_delta: "I wi" });
    const events = await play({ lines: [init, begun, step(2, "error_message", "DONE"), answer, end()] });
    assert.deepEqual(events.slice(1, 4), [working, working, { type: "assistant.text", text: "Done." }]);
    assert.deepEqual(events.at(-1), completed);
  });

  test("a broken answer is dropped and the next answer completes the turn", async () => {
    const name = "mcp_factory_record_evidence";
    const begun = step(10, "agent_response", "ACTIVE", { text_delta: "Partly" });
    const broken = step(10, "agent_response", "INTERRUPTED", {
      text_delta: " discarded.",
      usage: { input_tokens: 40, output_tokens: 15, cache_read_tokens: 60 },
    });
    const next = step(11, "agent_response", "DONE", { text_delta: "Recovered." });
    const heard: string[] = [];
    const events = await play(
      { lines: [init, answer, tool(1, name, "ACTIVE"), tool(1, name, "DONE"), begun, broken, next, end()] },
      {
        heard: (from, text) => {
          if (from === "model") heard.push(text);
        },
      },
    );
    assert.deepEqual(
      events.filter(({ type }) => type === "assistant.text"),
      [
        { type: "assistant.text", text: "Done." },
        { type: "assistant.text", text: "Recovered." },
      ],
    );
    assert.deepEqual(events.slice(-2), [usage(1), completed]);
    assert.deepEqual(heard, ["Done.\n", "Partly", " discarded.", "Recovered."]);
  });

  test("a failed result decides how a turn with a broken answer ends", async () => {
    const broken = step(10, "agent_response", "CANCELLED", { text_delta: "Discarded." });
    const events = await play({
      lines: [init, answer, broken, end({ status: "ERROR", error: "Error 503, Message: said" })],
    });
    assert.deepEqual(events.at(-1), error("transient", "provider_unavailable"));
    assert.deepEqual(
      events.filter(({ type }) => type === "assistant.text"),
      [],
    );
  });

  // Why: the host joins all words since the last call it was told of. A review with older words before it can't be read.
  for (const [what, between] of [
    ["the model was asked again", [step(10, "error_message", "DONE")]],
    [
      "it was asked again after an empty answer",
      [step(10, "agent_response", "DONE"), step(11, "error_message", "DONE")],
    ],
    ["a call that the host isn't told of", [step(10, "unknown", "DONE")]],
    [
      "it was asked again after two answers",
      [step(10, "agent_response", "DONE", { text_delta: "More." }), step(11, "error_message", "DONE")],
    ],
  ] as const)
    test(`only the last answer is told when ${what}`, async () => {
      const second = step(12, "agent_response", "DONE", { text_delta: '{"verdict":"yes"}' });
      const events = await play({ lines: [init, answer, ...between, second, end()] });
      assert.deepEqual(
        events.flatMap((event) => (event.type === "assistant.text" ? [event.text] : [])),
        ['{"verdict":"yes"}'],
      );
      assert.deepEqual(events.at(-1), completed);
    });

  // Why: the words are held back until the answer is sure. A turn that fails must still show them.
  test("an answer before a failure is told", async () => {
    const events = await play({ lines: [init, answer, end({ status: "ERROR", error: "x" })] });
    assert.deepEqual(events[2], { type: "assistant.text", text: "Done." });
    assert.deepEqual(events.at(-1), error("transient", "turn_failed"));
  });

  // Why: the counts decide how much of the plan is left. Not seen in version 1.6.1, which tells them once for an answer.
  test("counts that come again for the same answer are counted once", async () => {
    const counts = { usage: { input_tokens: 40, output_tokens: 15, cache_read_tokens: 60 } };
    const lines = [
      init,
      step(9, "agent_response", "ACTIVE", counts),
      step(9, "agent_response", "DONE", { ...counts, text_delta: "Done." }),
    ];
    assert.deepEqual((await play({ lines: [...lines, end()] })).at(-2), usage(1));
  });

  // Why: a spending limit takes a report as the whole. The answer that was cut off may have used the rest of it.
  test("a program that ends without its sum reports no counts", async () => {
    const counts = { usage: { input_tokens: 40, output_tokens: 15, cache_read_tokens: 60 } };
    const told = step(9, "agent_response", "DONE", { ...counts, text_delta: "Done." });
    const used = async (...lines: string[]) =>
      (await play({ lines: [init, told, ...lines], exit: 0 })).filter(({ type }) => type === "usage");
    assert.deepEqual(await used(), []);
    assert.deepEqual(await used(end({ status: "ERROR", error: "said" })), [usage(1)]);
  });

  // Why: an answer that breaks off can leave zeros behind. They count only when nothing was begun.
  test("a sum of zero after a failure counts only if the provider refused at once", async () => {
    const answering = step(9, "agent_response", "ACTIVE", { text_delta: "Do" });
    const call = [tool(1, "mcp_factory_record_evidence", "ACTIVE"), tool(1, "mcp_factory_record_evidence", "DONE")];
    const reader = step(1, "unknown", "DONE");
    const used = async (error: string, ...lines: string[]) => {
      const events = await play({ lines: [init, ...lines, end({ status: "ERROR", error })], exit: 0 });
      return events.filter(({ type }) => type === "usage");
    };
    assert.deepEqual(await used("said: Error 429, Message: said"), [usage(0)]);
    const retry = step(1, "error_message", "DONE");
    assert.deepEqual(await used("said: Error 429, Message: said", retry), [usage(0)]);
    const broken = step(1, "agent_response", "CANCELED");
    const shortened = step(1, "checkpoint", "DONE");
    const unread = step(1, "something_new", "DONE");
    for (const begun of [[answering], [broken], call, [reader], [shortened], [unread], [retry, retry]])
      assert.deepEqual(await used("said: Error 429, Message: said", ...begun), []);
    assert.deepEqual(await used("said: Error 503, Message: said"), []);
    assert.deepEqual(await used("interrupted"), []);
  });

  test("a call without an answer", async () => {
    const lines = [init, tool(1, "mcp_factory_record_evidence", "ACTIVE"), end()];
    assert.deepEqual((await play({ lines })).at(-1), error("transient", "call_left_open"));
  });
});

// Why: a tool of the host may have run, so nothing of this turn can be trusted.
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
    ["a host tool in an unknown state", [tool(1, "run_command", "RUNNING")]],
    // Only documented: it could not be made to appear in a closed start.
    ["another agent", [step(1, "agent_response", "DONE", { subagent_info: { name: "x" } })]],
  ] as const)
    test(`${name}: the turn fails`, async () => {
      const last = (await play({ lines: [init, ...lines] })).at(-1);
      assert.deepEqual(last, error("adapter_incompatible", "host_tool_answered"));
    });

  // Why: the owner has to hear of it. So the lines are read to the end for this, whatever came first.
  const ran = [tool(1, "run_command", "ACTIVE"), tool(1, "run_command", "DONE")];
  for (const [what, lines] of [
    ["another tool", ran],
    ["a call that nobody refused", ran.slice(0, 1)],
    ["an answer without its call", ran.slice(1)],
    ["another agent", [step(1, "agent_response", "DONE", { subagent_info: { name: "x" } })]],
  ] as const) {
    test(`${what} after another problem is what the turn ends with`, async () => {
      const last = (await play({ lines: [init, line("mystery", {}), ...lines] })).at(-1);
      assert.deepEqual(last, error("adapter_incompatible", "host_tool_answered"));
    });

    test(`${what} after a stop is still told`, async () => {
      fake.set({ lines: undefined, scenario: "hold", late: lines });
      const handle = openSession(fake.plan({ urls }));
      const events: Events = [];
      for await (const event of handle.turn(input)) {
        events.push(event);
        if (event.type === "session.started") void handle.interrupt("stop");
      }
      fake.set({ late: undefined });
      assert.deepEqual(events.at(-1), error("adapter_incompatible", "host_tool_answered"));
    });
  }

  test("a made-up tool that the program refused is no tool of the host, also after another problem", async () => {
    const refused = tool(1, "run_command", "ERROR", { error: { message: 'unknown tool: "run_command"' } });
    const events = await play({ lines: [init, line("mystery", {}), tool(1, "run_command", "ACTIVE"), refused] });
    assert.partialDeepStrictEqual(events.at(-1), { type: "error", detail: "unknown_frame" });
  });

  // Why: the name shows which line ended the ticket. It is stored, so only names that are known here may be in it.
  for (const [given, detail] of [
    [
      step(1, "agent_response", "ERROR", { text_delta: { text: "secret" } }),
      "unknown_frame_step_update_agent_response_error",
    ],
    [step(1, "new_thing", "DONE", { text: "secret" }), "unknown_frame_step_update_other_done"],
    [step(1, "agent_response", "private_state", { text_delta: 1 }), "unknown_frame_step_update_agent_response_other"],
    [tool(1, "mcp_factory_record_evidence", "PENDING"), "unknown_frame_step_update_tool_pending"],
    [line("someone_private", {}), "unknown_frame"],
    [line("a secret/../path", {}), "unknown_frame"],
    [tool(1, "mcp_factory_record_evidence", "DONE"), "answer_without_call"],
    [init, "second_start"],
  ] as const)
    test(`a line that doesn't fit ends the turn: ${detail}`, async () => {
      assert.deepEqual((await play({ lines: [init, given] })).at(-1), error("adapter_incompatible", detail));
    });
});

// Why: silence is neither an answer nor a limit. The host may start again, and nothing is counted as used.
test("a program that prints nothing fails the turn", async () => {
  for (const exit of [0, 1])
    assert.deepEqual(await play({ scenario: "mute", exit }), [error("transient", "output_ended_early")]);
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
    answer,
    end(),
  ];
  const types = (await play({ lines })).map(({ type }) => type);
  assert.deepEqual(types, [
    "session.started",
    "tool.requested",
    "tool.completed",
    "working",
    "assistant.text",
    "usage",
    "turn.completed",
  ]);
});

test("a stop ends the program and is told as a stop", async () => {
  fake.set({ lines: undefined, scenario: "hold" });
  const handle = openSession(fake.plan({ urls }));
  const events: Events = [];
  for await (const event of handle.turn(input)) {
    events.push(event);
    if (event.type === "session.started") void handle.interrupt("stop");
  }
  // The program tells what the turn used only after the stop.
  const used = { type: "usage", inputTokens: 10, outputTokens: 1, cachedTokens: 6, quality: "exact" };
  assert.deepEqual(events.slice(1), [used, error("transient", "interrupted_stop")]);
});

// Why: the host's lookup may never answer. The run then could neither be stopped nor cleaned up.
test("a stop ends the wait for the token", { timeout: 10_000 }, async () => {
  const asked = Promise.withResolvers<void>();
  const token = () => {
    asked.resolve();
    return new Promise<string>(() => {});
  };
  const handle = openSession(fake.plan({ urls, token }));
  const events: Events = [];
  const read = (async () => {
    for await (const event of handle.turn(input)) events.push(event);
  })();
  await asked.promise;
  await handle.interrupt("stop");
  await read;
  assert.deepEqual(events, [error("transient", "interrupted_stop")]);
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
      ...["moved", "empty", "refused", "other", "toolless"].map((path) => ({
        urls: { ...urls, factory: urls.factory.replace("factory", path) },
      })),
    ])
      assert.deepEqual(await play({ scenario: "called" }, change), [error("transient", "tool_server_unavailable")]);
    assert.equal(starts(), before);
  });

  test("offers fewer tools when the session names fewer", async () => {
    const events = await play({ scenario: "called" }, { tools: TOOLS.slice(0, 1) });
    // The recording calls the other one, which this session doesn't have.
    assert.deepEqual(events.at(-1), error("adapter_incompatible", "host_tool_answered"));
    const { args } = fake.launches().at(-1) ?? assert.fail("nothing was launched");
    assert.equal(args.join(" ").includes("sandbox/"), false);
  });
});
