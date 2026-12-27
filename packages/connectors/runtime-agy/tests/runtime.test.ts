// The runtime as a worker gets it: what a pass is bound to, and the port's own rules.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { AgyRuntime, AgyRuntimeOptions, AgyValues } from "@acharapakha/factory-connectors/runtime-agy";
import type { AssignmentId, AttemptId, ProjectId, RunId, SessionProbeRequest } from "@acharapakha/factory-contracts";
import {
  type RuntimeEvent,
  RuntimeFault,
  type SessionSpec,
  type TurnInput,
} from "@acharapakha/factory-ports/worker-runtime";
import {
  DECEPTIVE_TEXT,
  type RuntimeScenario,
  workerRuntimeConformance,
} from "@acharapakha/factory-ports/worker-runtime/conformance";
import { alive, type Control, type Installed, install, PROFILE, TOKEN, TOOLS, until } from "./fake.ts";

const input: TurnInput<AgyValues> = {
  sequence: 1,
  batch: "batch-1",
  objective: { ref: "objective-1", text: "Do the work." },
  messages: [],
  possiblySeen: false,
};
const refusal = (reason: string) => (error: unknown) => error instanceof RuntimeFault && error.reason === reason;

// The lines are in the form of the recordings of version 1.6.1.
const ID = "5f1c0000-0000-4000-8000-00000000000a";
const line = (event: string, value: object) =>
  JSON.stringify({ event, conversation_id: ID, [event]: { conversation_id: ID, ...value } });
const step = (step_index: number, step_type: string, state: string, more: object = {}) =>
  line("step_update", { step_index, step_type, state, ...more });
const said = (at: number, text: string) => step(at, "agent_response", "DONE", { text_delta: text });
const tool = (at: number, state: string, name = "mcp_sandbox_read_file", more: object = {}) =>
  step(at, "tool", state, { tool_name: name, tool_info: { name, ...more } });
const missing = { error: { message: 'unknown tool: "read_file"' } };
const init = line("init", {});
const last = [
  said(20, "Done."),
  line("result", { status: "SUCCESS", response: "Done.", usage: { input_tokens: 4, output_tokens: 1 } }),
];
const call = [tool(2, "ACTIVE"), tool(2, "DONE")];
const complete = [init, said(1, "héllo \u{1f642}"), ...call, ...last];
const clear: Partial<Control> = { lines: undefined, split: false, latin: false, exit: undefined, scenario: "check" };
const SCENARIOS: Readonly<Record<Exclude<RuntimeScenario, "wrong_session">, Partial<Control>>> = {
  completed: { lines: complete },
  completed_split: { lines: complete, split: true },
  limit: { scenario: "rate-limit" },
  duplicate_result: { lines: [...complete, ...last.slice(1)] },
  unpaired_tool: { lines: [init, tool(2, "DONE"), ...last] },
  deceptive_text: { lines: [init, said(1, DECEPTIVE_TEXT), ...call, ...last] },
  unknown_frame: { lines: [init, line("mystery", {}), ...last] },
  truncated: { lines: [init, said(1, "x")] },
  hold: { scenario: "hold" },
  launch_blocked: { scenario: "silent" },
  mixed_tools: {
    lines: [
      init,
      ...call,
      tool(3, "ACTIVE", "read_file"),
      tool(3, "ERROR", "read_file", missing),
      tool(4, "ACTIVE"),
      tool(4, "ERROR"),
      ...last,
    ],
  },
  bad_utf8: { lines: [init, said(1, "ÿ"), ...last], latin: true },
  failed_exit: { lines: complete, exit: 1 },
};

/** Runs before a tool server answers. */
let asked = async () => {};
const servers = createServer(async (_, response) => {
  await asked();
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }));
});
let fake: Installed;
let shared: AgyRuntime;
let spec: SessionSpec<AgyValues>;
let withdrawals = 0;

const requestFor = async (runtime: AgyRuntime, change: Partial<SessionProbeRequest> = {}) => ({
  requestId: "request-1",
  projectId: "project-1" as ProjectId,
  profileId: "profile-1",
  probeGeneration: 1,
  trigger: "probe_started" as const,
  ...(await runtime.pins()),
  ...change,
});
async function checked(options: Partial<AgyRuntimeOptions> = {}): Promise<AgyRuntime> {
  fake.set(clear);
  const runtime = fake.runtime(options);
  assert.equal((await runtime.probe(await requestFor(runtime))).outcome, "isolated");
  return runtime;
}
async function run(runtime: AgyRuntime, lines: readonly string[] = complete) {
  fake.set({ ...clear, lines });
  return read((await runtime.start(spec)).turn(input));
}
async function read(turn: AsyncIterable<RuntimeEvent<AgyValues>>) {
  const events: RuntimeEvent<AgyValues>[] = [];
  for await (const event of turn) events.push(event);
  return events;
}

// Why: a check that wasn't finished proves nothing, even if all that it saw until then was good.
test("a check that reaches its time limit is never a pass", async (t) => {
  const own = install();
  t.after(() => own.dispose());
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms: number) => (ms === 123_456 ? deadline.signal : timeout(ms)));
  own.set({ leaks: ["stalls"] });
  const runtime = own.runtime({ checkTimeoutMs: 123_456 });
  const result = runtime.probe(await requestFor(runtime));
  await until(() => existsSync(join(own.root, "control.json.stalls")) || undefined);
  deadline.abort(new DOMException("late", "TimeoutError"));
  assert.equal((await result).outcome, "timeout");
  assert.equal((await runtime.health()).status, "unavailable");

  // Also in the last look at the program's files, which no signal stops.
  own.set({ leaks: [] });
  const last = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms: number) => (ms === 123_456 ? last.signal : timeout(ms)));
  const asked = () => own.launches().filter(({ args }) => args[0] === "--version").length;
  const again = await requestFor(runtime);
  const { stat } = fs;
  // The check asks for the version once at its start and once at its end.
  const first = asked() + 1;
  t.mock.method(fs, "stat", (...given: Parameters<typeof stat>) => {
    if (asked() > first) last.abort(new DOMException("late", "TimeoutError"));
    return stat(...given);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.equal((await runtime.probe(again)).outcome, "timeout");
  assert.ok(last.signal.aborted);
  assert.equal((await runtime.health()).status, "unavailable");
});

before(async () => {
  fake = install();
  await new Promise<void>((done) => servers.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(servers.address() as AddressInfo).port}`;
  spec = {
    project: "project-1" as ProjectId,
    assignment: "assignment-1" as AssignmentId,
    fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
    assembly: "assembly-1",
    workspace: { kind: "clone", path: "/workspace" },
    runDir: join(fake.root, "runs", "one"),
    prompt: "Keep to the rules.",
    gatewayUrl: `${base}/factory`,
    workspaceToolsUrl: `${base}/sandbox`,
    profile: PROFILE,
    ceiling: "ceiling-1",
  };
  // One check for every case that doesn't change the pass: each takes seconds.
  shared = await checked();
});
after(() => {
  servers.close();
  fake.dispose();
});

// Why: the port's own rules for every connector, over real processes and pipes.
workerRuntimeConformance("agy", async () => {
  const count = () => fake.turns().length;
  const opened = count();
  let armed = opened;
  return {
    runtime: shared,
    spec,
    resumes: false,
    answersLast: true,
    ref: undefined,
    input,
    play: (scenario) => {
      assert.ok(scenario !== "wrong_session");
      armed = count();
      fake.set({ ...clear, ...SCENARIOS[scenario] });
    },
    launches: () => count() - opened,
    running: () => fake.turns().filter(({ pid }) => alive(pid)).length,
    launchEntered: async () => {
      await until(() => (count() > armed ? true : undefined));
    },
    dispose: async () => {},
  };
});

describe("nothing starts without a pass for exactly this", () => {
  test("a program that was never checked or doesn't pass", async () => {
    const runtime = fake.runtime();
    assert.deepEqual(await runtime.health(), { status: "unavailable", checkId: "agy.check_missing" });
    await assert.rejects(runtime.start(spec), refusal("check_missing"));
    fake.set({ ...clear, leaks: ["shell"] });
    const result = await runtime.probe(await requestFor(runtime));
    fake.set({ leaks: [] });
    assert.equal(result.outcome, "failed");
    await assert.rejects(runtime.start(spec), refusal("check_missing"));
    // Its question for the plan starts the program with the login, too.
    await assert.rejects(runtime.pollQuota("account-1"), refusal("check_missing"));
  });

  test("another profile, other tools or no rules", async () => {
    for (const [change, reason] of [
      [{ profile: { ...PROFILE, effort: "high" } }, "profile_not_checked"],
      [{ tools: [...TOOLS, "mcp__sandbox__write_file"] }, "tools_not_checked"],
      [{ tools: [] }, "tools_not_checked"],
      [{ prompt: " " }, "prompt_missing"],
    ] as const)
      await assert.rejects(shared.start({ ...spec, ...change }), refusal(reason));
  });

  // Why: the installation names what is pinned. A request for something else must not pass in its place.
  test("a request that names another program", async () => {
    const runtime = fake.runtime();
    for (const change of [{ cliVersion: "1.6.0" }, { expectedTools: TOOLS.slice(1) }, { provider: "codex" }])
      await assert.rejects(runtime.probe(await requestFor(runtime, change)), refusal("check_request_mismatch"));
  });

  // Why: the owner can remove it at once, and hears of it before the long part of the check.
  test("a user with a hook", async () => {
    const config = join(fake.home, ".gemini", "config");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "hooks.json"), "{}");
    const starts = () => fake.launches().filter(({ args }) => args.includes("--settings")).length;
    const before = starts();
    const runtime = fake.runtime();
    try {
      await assert.rejects(runtime.probe(await requestFor(runtime)), refusal("user_hooks_present"));
    } finally {
      rmSync(config, { recursive: true });
    }
    assert.equal(starts(), before);
  });
});

describe("a pass is taken back", () => {
  test("by a tool of the host that answered in a turn", async () => {
    const runtime = await checked({ onHostTool: () => (withdrawals += 1) });
    const events = await run(runtime, [init, tool(2, "ACTIVE", "run_command"), tool(2, "DONE", "run_command")]);
    assert.partialDeepStrictEqual(events.at(-1), { type: "error", detail: "host_tool_answered" });
    assert.equal(withdrawals, 1);
    await assert.rejects(runtime.start(spec), refusal("check_missing"));
  });

  // Why: both take a while. The newer check may find what the older one didn't.
  for (const wait of ["the token", "the tool servers"])
    test(`by a newer check during the wait for ${wait}`, async () => {
      let newer: Promise<unknown> | undefined;
      const ask = async () => {
        newer ??= runtime.probe(await requestFor(runtime, { cliVersion: "0.0.0" })).catch(() => {});
      };
      const runtime: AgyRuntime = await checked({
        runToken: async () => {
          if (wait === "the token") await ask();
          return TOKEN;
        },
      });
      if (wait === "the tool servers") asked = ask;
      const turns = fake.turns().length;
      const events = await run(runtime);
      asked = async () => {};
      assert.partialDeepStrictEqual(events.at(-1), { type: "error", detail: "check_missing" });
      await newer;
      assert.equal(fake.turns().length, turns);
    });

  // Why: a token that is handed out for nothing is still a live token.
  test("before the turn begins, so that no token is asked for", async () => {
    let tokens = 0;
    const runtime = await checked({
      runToken: async () => {
        tokens += 1;
        return TOKEN;
      },
    });
    const turn = (await runtime.start(spec)).turn(input);
    await runtime.probe(await requestFor(runtime, { cliVersion: "0.0.0" })).catch(() => {});
    const events = await read(turn);
    assert.partialDeepStrictEqual(events, [{ type: "error", detail: "check_missing" }]);
    assert.equal(tokens, 0);
  });

  // Why: this check of the host starts the program. The turn would else end while that one still runs.
  test("a stop waits for the host's own check before it releases the token", async () => {
    const begun = Promise.withResolvers<void>();
    let checks = 0;
    const runtime = await checked({
      runToken: async () => async () => {
        begun.resolve();
        await delay(700);
        checks += 1;
        return TOKEN;
      },
    });
    const handle = await runtime.start(spec);
    const events = read(handle.turn(input));
    await begun.promise;
    await handle.interrupt("stop");
    await events;
    assert.equal(checks, 1);
  });

  test("by another program, also when it comes during the check", async () => {
    const runtime = await checked();
    fake.update("second");
    await assert.rejects(runtime.start(spec), refusal("check_missing"));
    const starts = () => fake.launches().filter(({ args }) => args.includes("--agent")).length;
    const before = starts();
    const check = runtime.probe(await requestFor(runtime));
    const refused = assert.rejects(check, refusal("program_changed"));
    await until(() => (starts() > before ? true : undefined));
    fake.update("third");
    await refused;
    await assert.rejects(runtime.start(spec), refusal("check_missing"));
    fake.update("first");
  });
});

test("the checked program tells what is left of the plan", async () => {
  const bucket = { remaining_fraction: 0.5 };
  const buckets = [
    { ...bucket, window: "5h" },
    { ...bucket, window: "weekly" },
  ];
  const data = { groups: [{ name: "Gemini Models", buckets }] };
  fake.set({ ...clear, usage: { status: "SUCCESS", command: { name: "usage", data } } });
  assert.partialDeepStrictEqual(await shared.pollQuota("account-1"), {
    provider: "agy",
    providerAccountRef: "account-1",
    variant: "observed",
    windows: [{ remaining: 50 }, { remaining: 50 }],
  });
});
