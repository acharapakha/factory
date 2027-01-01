// The runtime as a worker gets it: what it starts, and the port's own rules.

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { AgyRuntime, AgyValues } from "@acharapakha/factory-connectors/runtime-agy";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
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
const SCENARIOS: Readonly<Record<RuntimeScenario, Partial<Control>>> = {
  wrong_session: {
    lines: [JSON.stringify({ event: "init", conversation_id: "5f1c0000-0000-4000-8000-00000000000b" }), ...last],
  },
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

const servers = createServer((_, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }));
});
let fake: Installed;
let shared: AgyRuntime;
let spec: SessionSpec<AgyValues>;

async function read(turn: AsyncIterable<RuntimeEvent<AgyValues>>) {
  const events: RuntimeEvent<AgyValues>[] = [];
  for await (const event of turn) events.push(event);
  return events;
}

describe("runtime", () => {
  beforeAll(async () => {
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
    shared = fake.runtime();
    fake.set({ ...clear, lines: complete });
    const events = await read((await shared.start(spec)).turn(input));
    if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
  });

  afterAll(() => {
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
      answersLast: true,
      ref: shared.sessionRef(ID),
      input,
      play: (scenario) => {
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

  it("a second turn continues the first conversation with its own tools and token", async () => {
    const count = fake.turns().length;
    const secondFence = { ...spec.fence, generation: 2 };
    const secondToken = `${TOKEN}-second`;
    const runtime = fake.runtime({ runToken: async (fence) => (fence.generation === 2 ? secondToken : TOKEN) });
    const authorizations: (string | undefined)[] = [];
    const capture = ({ headers }: IncomingMessage) => authorizations.push(headers.authorization);
    servers.on("request", capture);
    try {
      fake.set({ ...clear, lines: complete });
      const first = await read((await runtime.start(spec)).turn(input));
      const started = first.find((event) => event.type === "session.started");
      if (!started) expect.unreachable();
      if (first.at(-1)?.type !== "turn.completed") expect.unreachable();

      const next = {
        ...spec,
        fence: secondFence,
        runDir: join(fake.root, "runs", "two"),
        tools: [TOOLS[1]],
      };
      const ref = runtime.sessionRef(started.nativeSessionId);
      await expect(runtime.resume(ref, { ...next, assignment: "assignment-2" as AssignmentId })).rejects.toMatchObject(
        refusal("session_changed"),
      );
      const second = await read((await runtime.resume(ref, next)).turn({ ...input, sequence: 2 }));
      expect(second[0]).toMatchObject({ type: "session.started", nativeSessionId: started.nativeSessionId });
      if (second.at(-1)?.type !== "turn.completed") expect.unreachable();
      const [opening, resumed] = fake.turns().slice(count);
      if (!(opening && resumed)) expect.unreachable();
      expect(opening.cwd).not.toBe(resumed.cwd);
      expect(opening.args.includes("--conversation")).toBe(false);
      const option = resumed.args.indexOf("--conversation");
      if (!(option >= 0)) expect.unreachable();
      expect(resumed.args[option + 1]).toBe(started.nativeSessionId);
      const settings = JSON.parse(resumed.args[resumed.args.indexOf("--settings") + 1] ?? "");
      expect(settings.permissions.allow).toStrictEqual(["mcp(sandbox/read_file)"]);
      expect(authorizations).toStrictEqual([TOKEN, TOKEN, secondToken, secondToken].map((token) => `Bearer ${token}`));

      fake.set({ ...clear, ...SCENARIOS.wrong_session });
      const wrong = await read((await runtime.resume(ref, next)).turn({ ...input, sequence: 3 }));
      expect(wrong).toMatchObject([{ type: "error", detail: "session_changed" }]);
    } finally {
      servers.off("request", capture);
    }
  });

  it("restores a runner checkpoint across connector instances", async () => {
    fake.set({ ...clear, lines: complete });
    const runtime = fake.runtime();
    if (!runtime.restore) expect.unreachable();
    const ref = structuredClone(shared.sessionRef(ID));
    const next = await read((await runtime.restore(ref, spec)).turn(input));
    expect(next[0]).toMatchObject({ type: "session.started", nativeSessionId: ID });
    expect(next.at(-1)).toMatchObject({ type: "turn.completed" });
    const updated = { ...spec, prompt: "New rules" };
    await expect(runtime.restore(ref, updated)).rejects.toMatchObject(refusal("session_changed"));
    expect((await read((await runtime.restore(ref, updated, true)).turn(input)))[0]).toMatchObject({
      type: "session.started",
      nativeSessionId: ref.nativeSessionId,
    });
    await expect(runtime.restore({ ...ref, cliVersion: "1.0.0" }, updated, true)).rejects.toMatchObject(
      refusal("session_changed"),
    );
  });

  it("another profile, other tools or no rules start nothing", async () => {
    for (const [change, reason] of [
      [{ profile: { ...PROFILE, effort: "high" } }, "profile_mismatch"],
      [{ tools: [...TOOLS, "mcp__sandbox__write_file"] }, "tools_mismatch"],
      [{ tools: [] }, "tools_mismatch"],
      [{ prompt: " " }, "prompt_missing"],
    ] as const)
      await expect(shared.start({ ...spec, ...change })).rejects.toMatchObject(refusal(reason));
  });

  // Why: the program runs the hook in every session. A profile that is offered all the same would fail each ticket.
  it("a user with a hook isn't offered the profile", async () => {
    const config = join(fake.home, ".gemini", "config");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "hooks.json"), "{}");
    try {
      await expect(shared.pins()).rejects.toMatchObject(refusal("user_hooks_present"));
    } finally {
      rmSync(config, { recursive: true });
    }
    if ((await shared.pins()).provider !== "agy") expect.unreachable();
  });

  it("a program that changes during the wait for the token isn't started", async () => {
    const turns = fake.turns().length;
    const runtime = fake.runtime({
      runToken: async () => {
        fake.update("second");
        return TOKEN;
      },
    });
    fake.set({ ...clear, lines: complete });
    const events = await read((await runtime.start(spec)).turn(input));
    fake.update("first");
    expect(events).toMatchObject([{ type: "error", detail: "program_changed" }]);
    if (fake.turns().length !== turns) expect.unreachable();
  });

  // Why: this check of the host starts the program. The turn would else end while that one still runs.
  it("a stop waits for the host's own check before it releases the token", async () => {
    const begun = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let released = false;
    let checks = 0;
    const runtime = fake.runtime({
      runToken: async () => async () => {
        begun.resolve();
        await finish.promise;
        checks += 1;
        return TOKEN;
      },
    });
    fake.set({ ...clear, lines: complete });
    const handle = await runtime.start(spec);
    const events = read(handle.turn(input));
    await begun.promise;
    const stopping = handle.interrupt("stop").then(() => {
      released = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(released).toBe(false);
    finish.resolve();
    await stopping;
    await events;
    if (checks !== 1) expect.unreachable();
  });

  it("the installed program tells what is left of the plan", async () => {
    const bucket = { remaining_fraction: 0.5 };
    const buckets = [
      { ...bucket, window: "5h" },
      { ...bucket, window: "weekly" },
    ];
    const data = { groups: [{ name: "Gemini Models", buckets }] };
    fake.set({ ...clear, usage: { status: "SUCCESS", command: { name: "usage", data } } });
    expect(await shared.pollQuota("account-1")).toMatchObject({
      provider: "agy",
      providerAccountRef: "account-1",
      variant: "observed",
      windows: [{ remaining: 50 }, { remaining: 50 }],
    });
  });
});
